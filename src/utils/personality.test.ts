import { describe, it, expect } from 'vitest';
import { QUESTIONS, scoreAnswers, parseAxes, affinity, rankDevelopers, surveyDone, needsPersonality, WEIGHTS, AXES, type Answers, type Axes } from './personality';

const all = (v: 'a' | 'b'): Answers => Object.fromEntries(QUESTIONS.map((q) => [q.id, v]));
const axes = (o: Partial<Axes> = {}): Axes => ({ communication: 0, rhythm: 0, structure: 0, energy: 0, ...o });

describe('cuestionario', () => {
  it('son 8 preguntas, 2 por eje, ids únicos', () => {
    expect(QUESTIONS).toHaveLength(8);
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(8);
    for (const axis of AXES) expect(QUESTIONS.filter((q) => q.axis === axis)).toHaveLength(2);
    expect(Object.values(WEIGHTS).reduce((s, n) => s + n, 0)).toBeCloseTo(1);
  });

  it('todo «a» = 0 en cada eje; todo «b» = 1; mezcla = 0.5 en el eje dividido', () => {
    expect(scoreAnswers(all('a'))).toEqual(axes());
    expect(scoreAnswers(all('b'))).toEqual({ communication: 1, rhythm: 1, structure: 1, energy: 1 });
    expect(scoreAnswers({ ...all('a'), 1: 'b' })!.communication).toBe(0.5);
  });

  it('incompleto o con valores raros no puntúa', () => {
    const { 3: _omit, ...missing } = all('a');
    expect(scoreAnswers(missing as Answers)).toBeNull();
    expect(scoreAnswers({ ...all('a'), 2: 'x' as 'a' })).toBeNull();
    expect(scoreAnswers({})).toBeNull();
  });
});

describe('parseAxes (lo que viene de la base no se da por bueno)', () => {
  it('acepta 4 números entre 0 y 1; rechaza nulos, fuera de rango, texto y faltantes', () => {
    expect(parseAxes({ axes: axes({ rhythm: 0.5 }) })).toEqual(axes({ rhythm: 0.5 }));
    for (const bad of [null, undefined, {}, { axes: null }, { axes: { ...axes(), rhythm: 2 } }, { axes: { ...axes(), rhythm: '0.5' } }, { axes: { communication: 0 } }, { axes: { ...axes(), energy: NaN } }]) {
      expect(parseAxes(bad)).toBeNull();
    }
  });
});

describe('affinity', () => {
  it('idénticos = 100; opuestos en todo = 0; un eje opuesto resta justo su peso', () => {
    expect(affinity(axes(), axes())).toBe(100);
    expect(affinity(axes(), { communication: 1, rhythm: 1, structure: 1, energy: 1 })).toBe(0);
    expect(affinity(axes(), axes({ communication: 1 }))).toBe(65);
    expect(affinity(axes(), axes({ energy: 1 }))).toBe(80);
  });
  it('es simétrica', () => {
    const a = axes({ rhythm: 1, energy: 0.5 });
    const b = axes({ communication: 0.5, structure: 1 });
    expect(affinity(a, b)).toBe(affinity(b, a));
  });
});

describe('rankDevelopers', () => {
  const seller = axes({ communication: 1, rhythm: 1 });
  const dev = (id: string, a: Axes | null, openProjects = 0, name = id) => ({ id, name, axes: a, openProjects });

  it('mejor afinidad primero; sin cuestionario o con la carga llena no se sugieren', () => {
    const r = rankDevelopers(seller, [dev('lejano', axes()), dev('parecido', axes({ communication: 1, rhythm: 1 })), dev('sin', null), dev('lleno', seller, 3)]);
    expect(r.status).toBe('ranked');
    if (r.status === 'ranked') expect(r.list.map((x) => [x.id, x.score])).toEqual([['parecido', 100], ['lejano', 40]]);
  });

  it('empate de afinidad: gana el de menos proyectos; luego el nombre', () => {
    const r = rankDevelopers(seller, [dev('b', seller, 2, 'Bea'), dev('a', seller, 1, 'Zoe'), dev('c', seller, 1, 'Ana')]);
    if (r.status !== 'ranked') throw new Error('debía rankear');
    expect(r.list.map((x) => x.id)).toEqual(['c', 'a', 'b']);
  });

  it('el límite de carga es configurable', () => {
    expect(rankDevelopers(seller, [dev('x', seller, 3)], 4).status).toBe('ranked');
    expect(rankDevelopers(seller, [dev('x', seller, 3)]).status).toBe('none_available');
  });

  it('vendedor sin cuestionario = no_seller_profile; ningún dev disponible = none_available', () => {
    expect(rankDevelopers(null, [dev('x', seller)]).status).toBe('no_seller_profile');
    expect(rankDevelopers(seller, []).status).toBe('none_available');
    expect(rankDevelopers(seller, [dev('x', null)]).status).toBe('none_available');
  });
});

describe('surveyDone / needsPersonality', () => {
  const done = (personality: unknown) => ({ completed_at: '2026-11-02T00:00:00Z', personality });
  it('vendedor y dev necesitan el cuestionario; el resto no', () => {
    expect(['vendedor', 'dev'].every(needsPersonality)).toBe(true);
    expect(['admin', 'socio', 'marketing', 'disenadora', 'finanzas', null].some(needsPersonality)).toBe(false);
  });
  it('sin fila o sin fecha de cierre = pendiente', () => {
    expect(surveyDone(null, 'marketing')).toBe(false);
    expect(surveyDone({ completed_at: null, personality: {} }, 'marketing')).toBe(false);
  });
  it('marketing basta con la encuesta básica; vendedor y dev también necesitan ejes válidos', () => {
    expect(surveyDone(done({}), 'marketing')).toBe(true);
    expect(surveyDone(done({}), 'vendedor')).toBe(false);
    expect(surveyDone(done({ axes: axes() }), 'dev')).toBe(true);
  });
});
