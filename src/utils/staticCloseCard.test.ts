import { describe, it, expect } from 'vitest';
import { buildCloseCard, failedCloseCard } from './staticCloseCard';
import type { FlowResult } from './staticChecksFlow';

const tr = (k: string, v?: Record<string, string | number>) => `${k}${v ? JSON.stringify(v) : ''}`;
const flow = (over: Partial<FlowResult> & { edits: FlowResult['edits'] }): FlowResult => ({
  firstSummary: 'x', result: over.edits[0], outcome: 'plain', problems: { failed: [], newErrors: [], layout: [] }, changed: ['index.html'], ...over,
});

describe('buildCloseCard', () => {
  it('usa los renglones del editor, y base / IA / cuentas van uno por cada cosa', () => {
    const c = buildCloseCard(flow({ edits: [{ summary: 's', changed: ['index.html'], changes: [{ where: 'Inicio', what: 'El botón ahora dice Pide ya' }], aiChanged: [{ name: 'dudas', action: 'created' }], dbChanged: [{ table: 'pedidos', action: 'created' }], accountsEnabled: true }] }), tr, { layoutLines: [], canProbe: false });
    expect(c.changes).toEqual([{ where: 'Inicio', what: 'El botón ahora dice Pide ya' }]);
    expect(c.extras).toEqual(['chat.close.ai.created{"name":"dudas"}', 'chat.close.db.created{"table":"pedidos"}', 'chat.close.accounts']);
    expect(c.canUndo).toBe(true);
    expect(c.testGoal).toBeUndefined();
  });
  it('sin renglones del editor: las páginas tocadas (sin NOTAS.md); con pruebas y botón Probar encendido: «Probar el flujo»', () => {
    const c = buildCloseCard(flow({ changed: ['index.html', 'sobre.html', 'NOTAS.md'], edits: [{ summary: 's', changed: [], checks: [{ type: 'click', selector: '#a' }] }] }), tr, { layoutLines: [], canProbe: true });
    expect(c.changes.map((x) => x.where)).toEqual(['index.html', 'sobre.html']);
    expect(c.testGoal).toBe('chat.close.probeGoal');
  });
  it('C3a: el arreglo automático sin renglones propios igual aparece con sus archivos', () => {
    const c = buildCloseCard(flow({ outcome: 'failing', changed: ['sitemap.xml', 'app.js'], edits: [{ summary: 'Fechas.', changed: ['sitemap.xml'], changes: [{ where: 'sitemap.xml', what: 'Fechas' }] }, { summary: 'Órbita.', changed: ['app.js'] }] }), tr, { layoutLines: [], canProbe: false });
    expect(c.changes.map((x) => x.where)).toEqual(['sitemap.xml', 'app.js']);
  });
  it('C2: un archivo borrado dice «borrado», no «actualizado»', () => {
    const c = buildCloseCard(flow({ outcome: 'plain', changed: ['a.json', 'index.html'], edits: [{ summary: 's', changed: ['a.json', 'index.html'], deleted: ['a.json'] }] }), tr, { layoutLines: [], canProbe: false });
    expect(c.changes.map((x) => x.what)).toEqual(['chat.close.fileDeleted', 'chat.close.pageChanged']);
  });
  it('el acomodo que quedó mal solo aparece si el retoque terminó fallando; sin cambios de archivo no hay Deshacer', () => {
    const base = { edits: [{ summary: 's', changed: [] as string[] }], changed: [] as string[] };
    expect(buildCloseCard(flow({ ...base, outcome: 'failing' }), tr, { layoutLines: ['En celular el título se sale'], canProbe: false })).toMatchObject({ layout: ['En celular el título se sale'] });
    const ok = buildCloseCard(flow({ ...base, outcome: 'repaired' }), tr, { layoutLines: ['x'], canProbe: false });
    expect(ok.layout).toEqual([]); expect(ok.canUndo).toBeUndefined();
  });
  it('un arreglo suma los renglones del retoque y los del arreglo', () => {
    const c = buildCloseCard(flow({ outcome: 'repaired', edits: [{ summary: 'a', changed: ['index.html'], changes: [{ where: 'Inicio', what: 'A' }] }, { summary: 'b', changed: ['index.html'], changes: [{ where: 'Inicio', what: 'B' }] }] }), tr, { layoutLines: [], canProbe: false });
    expect(c.changes.map((x) => x.what)).toEqual(['A', 'B']);
  });
});

describe('failedCloseCard', () => {
  it('dice qué pasó y que no se guardó nada', () => {
    expect(failedCloseCard('No se pudo aplicar el cambio. Intenta de nuevo.', tr).failed).toBe('No se pudo aplicar el cambio. Intenta de nuevo. chat.close.nothingSaved');
  });
  it('si el mensaje dice que algo SÍ quedó (tablas o cuentas), no afirma que no se guardó nada', () => {
    const m = 'No se pudo guardar el cambio en el sitio, pero las cuentas SÍ se encendieron.';
    expect(failedCloseCard(m, tr).failed).toBe(m);
  });
});
