import { describe, it, expect, vi } from 'vitest';
import { cleanFindings, newFindings, type LintFinding } from './layoutLint';
import { editWithChecks, repairMessage } from './staticChecksFlow';
import type { PreviewBridge } from './previewBridge';

const F = (type: LintFinding['type'], width: number, text = 'Título'): LintFinding => ({ type, width, tag: 'h1', text, selector: 'h1', measure: '' });

describe('cleanFindings', () => {
  it('descarta tipos y etiquetas raras, recorta y limita a 10', () => {
    const raw = Array.from({ length: 14 }, () => ({ type: 'offscreen', tag: 'h1', text: 'x'.repeat(200), selector: 's', measure: 'm' }));
    const out = cleanFindings([{ type: 'otra', tag: 'h1' }, { type: 'clipped', tag: '<b>' }, ...raw], 390.4);
    expect(out).toHaveLength(8);   // el tope de 10 corta ANTES de filtrar: los 2 inválidos cuentan
    expect(out[0].text).toHaveLength(60);
    expect(out[0].width).toBe(390);
  });
});

describe('newFindings', () => {
  it('lo que ya estaba mal antes no cuenta; lo nuevo sí, y ancho de celular ≠ escritorio', () => {
    const before = [F('pageOverflow', 1280, '')];
    expect(newFindings(before, [F('pageOverflow', 1280, '')])).toEqual([]);
    expect(newFindings(before, [F('pageOverflow', 390, '')])).toHaveLength(1);
    expect(newFindings(before, [F('offscreen', 390)])).toHaveLength(1);
  });
});

describe('editWithChecks + acomodo', () => {
  const mk = (lints: (LintFinding[] | null)[]) => {
    const bridge: PreviewBridge = { report: () => [], reload: vi.fn(async () => {}), runChecks: vi.fn(async () => []), lint: vi.fn(async () => lints.shift() ?? null) };
    return bridge;
  };
  const edits = (...s: string[]) => { const q = s.map((summary) => ({ summary, changed: ['index.html'] })); return vi.fn(async () => q.shift()!); };
  const deps = (bridge: PreviewBridge, edit: ReturnType<typeof edits>) => ({ enabled: true, bridge, edit, canRepair: async () => true, sleep: async () => {} });

  it('un desborde que ya existía y un cambio ajeno: sin reparación', async () => {
    const old = F('pageOverflow', 390, '');
    const e = edits('Listo.');
    const r = await editWithChecks('cambia un texto', deps(mk([[old], [old]]), e));
    expect(r.outcome).toBe('passed'); expect(e).toHaveBeenCalledTimes(1);
  });
  it('un desborde nuevo dispara UNA reparación con la línea del hallazgo', async () => {
    const bad = F('offscreen', 390);
    const e = edits('A', 'B');
    const r = await editWithChecks('título a 200 px', deps(mk([[], [], [bad], [bad], [], []]), e));   // C3a: cada revisión mide 2 veces
    expect(r.outcome).toBe('repaired'); expect(e).toHaveBeenCalledTimes(2);
    expect(e.mock.calls[1][0]).toBe(repairMessage([], [bad]));
    expect(r.problems.layout).toEqual([bad]);
  });
  it('si tras la reparación sigue, queda fallando y no hay tercer intento', async () => {
    const bad = F('offscreen', 390);
    const e = edits('A', 'B', 'C');
    const r = await editWithChecks('x', deps(mk([[], [], [bad], [bad], [bad], [bad]]), e));
    expect(r.outcome).toBe('failing'); expect(e).toHaveBeenCalledTimes(2); expect(r.problems.layout).toEqual([bad]);
  });
  // C3a (2026-12-15): en NebuStudio la órbita de logos (animada) se midió encimada solo después y disparó un arreglo no pedido.
  it('algo animado: lo que sale en una de las dos medidas de antes ya estaba; sin reparación', async () => {
    const logo = F('overlap', 390, 'Marcas');
    const e = edits('Fechas.');
    const r = await editWithChecks('x', deps(mk([[], [logo], [logo], [logo]]), e));
    expect(r.outcome).toBe('passed'); expect(e).toHaveBeenCalledTimes(1);
  });
  it('después solo cuenta lo que sale en las dos medidas', async () => {
    const logo = F('overlap', 390, 'Marcas');
    const e = edits('A');
    const r = await editWithChecks('x', deps(mk([[], [], [logo], []]), e));
    expect(r.outcome).toBe('passed'); expect(e).toHaveBeenCalledTimes(1);
  });
  it('solo cambió sitemap.xml / robots.txt: no se mide el acomodo después ni hay reparación', async () => {
    const bridge = mk([[], [], [F('overlap', 390)], [F('overlap', 390)]]);
    const e = vi.fn(async () => ({ summary: 'Fechas.', changed: ['sitemap.xml', 'robots.txt'] }));
    const r = await editWithChecks('x', deps(bridge, e as unknown as ReturnType<typeof edits>));
    expect(r.outcome).toBe('plain'); expect(e).toHaveBeenCalledTimes(1);
    expect(bridge.lint).toHaveBeenCalledTimes(2);   // solo las dos medidas de antes
  });
  it('C2: solo borró un archivo (aunque sea .json o .css): no se mide el acomodo después', async () => {
    const bridge = mk([[], [], [F('overlap', 390)], [F('overlap', 390)]]);
    const e = vi.fn(async () => ({ summary: 'Borré.', changed: ['sitemap.xml.tmp.json', 'viejo.css'], deleted: ['sitemap.xml.tmp.json', 'viejo.css'] }));
    const r = await editWithChecks('x', deps(bridge, e as unknown as ReturnType<typeof edits>));
    expect(r.outcome).toBe('plain'); expect(bridge.lint).toHaveBeenCalledTimes(2);
  });
  it('la sonda no contesta antes: no se revisa y el retoque sigue normal', async () => {
    const e = edits('A');
    const r = await editWithChecks('x', deps(mk([null]), e));
    expect(r.outcome).toBe('plain'); expect(e).toHaveBeenCalledTimes(1);
  });
});

describe('pasos del acomodo (nombres distintos antes y después)', () => {
  it('avisa «before» al medir y «after» al revisar el resultado', async () => {
    const phases: string[] = [];
    const bridge: PreviewBridge = { report: () => [], reload: vi.fn(async () => {}), runChecks: vi.fn(async () => []), lint: vi.fn(async () => []) };
    const edit = vi.fn(async () => ({ summary: 'A', changed: ['index.html'] }));
    await editWithChecks('x', { enabled: true, bridge, edit, canRepair: async () => true, sleep: async () => {}, onLint: (p) => phases.push(p) });
    expect(phases).toEqual(['before', 'after']);
  });
});
