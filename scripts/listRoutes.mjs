// Imprime, en el ORDEN en que Express las evalúa, todo lo registrado en `app`: rutas (método + ruta) y middlewares (USE + nombre + ruta).
// Es la referencia de B5 (partir server.js): antes y después de cada mudanza hay que comprobar que nada cambió.
//   node scripts/listRoutes.mjs > ref.txt                 lista (no abre puerto: sólo importa `app`)
//   node scripts/listRoutes.mjs --check scripts/routes.reference.txt
//        compara contra la referencia. IDÉNTICA = mismas líneas en el mismo orden. EQUIVALENTE = mismo conjunto de rutas, mismos
//        middlewares en el mismo orden, cada ruta entre los mismos middlewares, y las rutas que podrían atender la misma URL
//        (mismo método y rutas que se solapan) conservan su orden relativo. Es lo único que importa para Express.
import fs from 'node:fs';
import { app } from '../server.js';

const mount = (layer) => {
  const src = layer.regexp?.source ?? '';
  if (layer.regexp?.fast_slash) return '/';
  return src.replace(/^\^\\\//, '/').replace(/\\\/\?\(\?=\\\/\|\$\)$/, '').replace(/\\\//g, '/');
};

export function currentLines() {
  const lines = [];
  for (const layer of app._router.stack) {
    if (layer.route) for (const m of Object.keys(layer.route.methods)) lines.push(`${m.toUpperCase()} ${layer.route.path}`);
    else lines.push(`USE ${layer.name || '<anonymous>'} ${mount(layer)}`);
  }
  return lines;
}

// ¿Dos patrones de ruta pueden atender la misma URL? (conservador: `*` y cualquier :param casan con todo un tramo)
const overlap = (a, b) => {
  if (a.includes('*') || b.includes('*')) return true;
  const A = a.split('/'); const B = b.split('/');
  if (A.length !== B.length) return false;
  return A.every((s, i) => s.startsWith(':') || B[i].startsWith(':') || s === B[i]);
};

export function compare(ref, cur) {
  if (ref.length === cur.length && ref.every((l, i) => l === cur[i])) return { identical: true, equivalent: true, problems: [] };
  const problems = [];
  if ([...ref].sort().join('\n') !== [...cur].sort().join('\n')) problems.push('el conjunto de rutas/middlewares cambió');
  const useRef = ref.filter((l) => l.startsWith('USE ')); const useCur = cur.filter((l) => l.startsWith('USE '));
  if (useRef.join('\n') !== useCur.join('\n')) problems.push('los middlewares cambiaron o se reordenaron');
  const seg = (lines) => { let s = 0; return lines.map((l) => (l.startsWith('USE ') ? { l, s: ++s, use: true } : { l, s })); };
  const R = seg(ref); const C = seg(cur);
  const segOf = new Map(C.filter((x) => !x.use).map((x) => [x.l, x.s]));
  for (const x of R) if (!x.use && segOf.has(x.l) && segOf.get(x.l) !== x.s) problems.push(`cambió de lado de un middleware: ${x.l}`);
  const posCur = new Map(); C.forEach((x, i) => { if (!posCur.has(x.l)) posCur.set(x.l, []); posCur.get(x.l).push(i); });
  const routes = R.filter((x) => !x.use);
  for (let i = 0; i < routes.length; i++) for (let j = i + 1; j < routes.length; j++) {
    const [m1, p1] = routes[i].l.split(' '); const [m2, p2] = routes[j].l.split(' ');
    if (routes[i].s !== routes[j].s || m1 !== m2 || !overlap(p1, p2)) continue;
    const a = posCur.get(routes[i].l)?.[0]; const b = posCur.get(routes[j].l)?.[0];
    if (routes[i].l === routes[j].l) { // misma ruta dos veces (p. ej. los dos /api/deploy): deben seguir siendo dos
      if ((posCur.get(routes[i].l) ?? []).length < 2) problems.push(`falta una repetición de ${routes[i].l}`);
    } else if (a !== undefined && b !== undefined && a > b) problems.push(`orden relativo invertido entre rutas que se solapan: ${routes[i].l}  <->  ${routes[j].l}`);
  }
  return { identical: false, equivalent: problems.length === 0, problems };
}

if (process.argv[1] && process.argv[1].endsWith('listRoutes.mjs')) {
  const cur = currentLines();
  const i = process.argv.indexOf('--check');
  if (i === -1) {
    console.log(cur.join('\n'));
    console.error(`total: ${cur.length} (rutas: ${cur.filter((l) => !l.startsWith('USE ')).length}, middlewares: ${cur.filter((l) => l.startsWith('USE ')).length})`);
    process.exit(0);
  }
  const ref = fs.readFileSync(process.argv[i + 1], 'utf8').split(/\r?\n/).filter(Boolean);
  const r = compare(ref, cur);
  console.log(`referencia: ${ref.length} · ahora: ${cur.length} · ${r.identical ? 'IDÉNTICA' : r.equivalent ? 'EQUIVALENTE (distinto orden, mismo comportamiento)' : 'DIFERENTE'}`);
  for (const p of r.problems) console.log(' - ' + p);
  process.exit(r.equivalent ? 0 : 1);
}
