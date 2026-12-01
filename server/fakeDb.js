// Base falsa mínima, SÓLO para pruebas del servidor: imita lo poco del cliente de Supabase que usan analystData.js, analystRun.js y
// crmCharges.js (select, insert, upsert, update, delete, eq, in, neq, gte, lt, lte, is, not, order, limit, single). Filtra de verdad, para que
// las pruebas midan las consultas. `unique` = { tabla: (filaNueva, filasExistentes) => true si choca } y devuelve el error 23505.
export function fakeDb(tables = {}, { failTables = [], unique = {}, rpc = {} } = {}) {
  const store = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.map((r) => ({ ...r }))]));
  let nextId = 1;
  const from = (table) => {
    const state = { filters: [], insert: null, update: null, del: false, single: false, upsert: null };
    const run = () => {
      if (failTables.includes(table)) return { data: null, error: { message: `fallo simulado en ${table}` } };
      const match = () => (store[table] ?? []).filter((r) => state.filters.every((f) => f(r)));
      if (state.upsert) {   // upsert(fila, { onConflict: 'a,b' }): reemplaza la fila con las mismas columnas o agrega una
        const { row, keys } = state.upsert;
        const hit = (store[table] ?? []).find((r) => keys.every((k) => r[k] === row[k]));
        if (hit) Object.assign(hit, row); else (store[table] ??= []).push({ id: `new-${nextId++}`, ...row });
        return { data: null, error: null };
      }
      if (state.insert) {
        const clash = unique[table];
        if (clash && clash(state.insert, store[table] ?? [])) return { data: null, error: { code: '23505', message: `duplicate key on ${table}` } };
        const rows = [state.insert].flat().map((r) => ({ id: `new-${nextId++}`, created_at: new Date().toISOString(), ...r }));
        (store[table] ??= []).push(...rows);
        return { data: state.single ? rows[0] : rows, error: null };
      }
      if (state.update) {
        const hit = match();
        hit.forEach((r) => Object.assign(r, state.update));
        return { data: state.single ? hit[0] ?? null : hit, error: null };
      }
      if (state.del) {
        const hit = match();
        store[table] = (store[table] ?? []).filter((r) => !hit.includes(r));
        return { data: state.single ? hit[0] ?? null : hit, error: null };
      }
      let rows = match();
      if (state.single) rows = rows.slice(0, 1);
      if (state.range) rows = rows.slice(state.range[0], state.range[1] + 1);
      if (state.count) return { data: rows, count: match().length, error: null };
      return { data: state.single ? rows[0] ?? null : rows, error: null };
    };
    const chain = {
      select: (_cols, o) => { if (o?.count) state.count = true; return chain; },
      range: (a, b) => { state.range = [a, b]; return chain; },
      or: () => chain,   // shortcut: no filtra (lo hace PostgREST); las pruebas que lo necesiten deben filtrar aparte
      insert: (row) => { state.insert = row; return chain; },
      update: (patch) => { state.update = patch; return chain; },
      delete: () => { state.del = true; return chain; },
      upsert: (row, o) => { state.upsert = { row, keys: String(o?.onConflict ?? 'id').split(',') }; return chain; },
      eq: (c, v) => { state.filters.push((r) => r[c] === v); return chain; },
      neq: (c, v) => { state.filters.push((r) => r[c] !== v); return chain; },
      in: (c, vs) => { state.filters.push((r) => vs.includes(r[c])); return chain; },
      gte: (c, v) => { state.filters.push((r) => r[c] >= v); return chain; },
      lt: (c, v) => { state.filters.push((r) => r[c] < v); return chain; },
      lte: (c, v) => { state.filters.push((r) => r[c] <= v); return chain; },
      is: (c, v) => { state.filters.push((r) => (r[c] ?? null) === v); return chain; },
      not: (c, op, v) => { if (op === 'is') state.filters.push((r) => (r[c] ?? null) !== v); return chain; },
      order: () => chain,
      limit: () => chain,
      single: () => { state.single = true; return chain; },
      maybeSingle: () => { state.single = true; return chain; },
      then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
    };
    return chain;
  };
  // rpc(nombre, args): lo que devuelva `rpc[nombre](args, store)`; una función que no está → error, como en Supabase.
  const callRpc = async (name, args) => (rpc[name] ? { data: await rpc[name](args, store), error: null } : { data: null, error: { message: `no existe la función ${name}` } });
  return { from, rpc: callRpc, _store: store };
}
