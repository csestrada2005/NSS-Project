// Base falsa mínima, SÓLO para pruebas del Analista: imita lo poco del cliente de Supabase que usan analystData.js y analystRun.js
// (select, insert, eq, in, neq, gte, lt, is, not, order, limit, single). Filtra de verdad, para que las pruebas midan las consultas.
export function fakeDb(tables = {}, { failTables = [] } = {}) {
  const store = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.map((r) => ({ ...r }))]));
  let nextId = 1;
  const from = (table) => {
    const state = { filters: [], insert: null, single: false };
    const run = () => {
      if (failTables.includes(table)) return { data: null, error: { message: `fallo simulado en ${table}` } };
      if (state.insert) {
        const row = { id: `new-${nextId++}`, created_at: new Date().toISOString(), ...state.insert };
        (store[table] ??= []).push(row);
        return { data: state.single ? row : [row], error: null };
      }
      let rows = (store[table] ?? []).filter((r) => state.filters.every((f) => f(r)));
      if (state.single) rows = rows.slice(0, 1);
      return { data: state.single ? rows[0] ?? null : rows, error: null };
    };
    const chain = {
      select: () => chain,
      insert: (row) => { state.insert = row; return chain; },
      eq: (c, v) => { state.filters.push((r) => r[c] === v); return chain; },
      neq: (c, v) => { state.filters.push((r) => r[c] !== v); return chain; },
      in: (c, vs) => { state.filters.push((r) => vs.includes(r[c])); return chain; },
      gte: (c, v) => { state.filters.push((r) => r[c] >= v); return chain; },
      lt: (c, v) => { state.filters.push((r) => r[c] < v); return chain; },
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
  return { from, _store: store };
}
