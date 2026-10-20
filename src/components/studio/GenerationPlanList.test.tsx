import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { GenerationPlanList, advanceGenerationPlan, appendGenerationStage, type GenerationPlan } from './GenerationPlanList';
import { planStepText } from '../chat/planStepText';
import { setForgeLang } from '@/i18n/forge/lang';

// "Plan más claro" bloque 2 (2026-10-12): el plan en frases bajo la barra de
// la primera generación, con ✓ en lo hecho y el paso en curso marcado.

describe('Plan en la pantalla de la primera generación', () => {
  it('escribe los pasos en frases, no con el nombre del archivo', () => {
    setForgeLang('es');
    expect(planStepText({ order: 1, summary: 'Crea la sección de testimonios', description: 'x', file_path: 'src/components/Testimonios.tsx', action: 'create' }))
      .toBe('Creando la sección de testimonios…');
    expect(planStepText({ order: 2, description: 'la página de inicio', file_path: 'src/App.tsx', action: 'modify' }))
      .toBe('Actualizando la página de inicio');
  });

  it('sólo muestra el paso en curso, no la lista (2026-10-12)', () => {
    const { container } = render(<GenerationPlanList lines={['Uno', 'Dos', 'Tres']} current={1} />);
    expect(container.textContent).toBe('Dos');
    expect(container.querySelectorAll('li').length).toBe(0);
  });

  it('al terminar (current = total) no muestra nada', () => {
    const { container } = render(<GenerationPlanList lines={['Uno', 'Dos']} current={2} />);
    expect(container.textContent).toBe('');
  });

  it('avanza con el archivo del progreso y nunca retrocede', () => {
    const plan: GenerationPlan = { lines: ['A', 'B', 'C'], files: ['a.tsx', 'b.tsx', 'a.tsx'], current: 0 };
    const atB = advanceGenerationPlan(plan, 'b.tsx');
    expect(atB?.current).toBe(1);
    // Un archivo que se repite en un paso posterior no hace retroceder.
    expect(advanceGenerationPlan(atB, 'a.tsx')?.current).toBe(1);
    // Un archivo fuera del plan no mueve nada; sin plan, nada.
    expect(advanceGenerationPlan(atB, 'otro.tsx')).toBe(atB);
    expect(advanceGenerationPlan(null, 'a.tsx')).toBeNull();
  });

  it('lo que faltaba y se construye después se añade al final como paso en curso', () => {
    const plan: GenerationPlan = { lines: ['A', 'B'], files: ['a.tsx', 'b.tsx'], current: 1 };
    const extra = advanceGenerationPlan(plan, 'src/pages/LoginPage.tsx', 'Creando LoginPage');
    expect(extra).toEqual({
      lines: ['A', 'B', 'Creando LoginPage'],
      files: ['a.tsx', 'b.tsx', 'src/pages/LoginPage.tsx'],
      current: 2,
    });
    // Un archivo que ya está en el plan no se duplica aunque traiga línea.
    expect(advanceGenerationPlan(extra, 'b.tsx', 'otra')).toBe(extra);
  });

  it('las revisiones del final son pasos propios y no se duplican', () => {
    const plan: GenerationPlan = { lines: ['A', 'B'], files: ['a.tsx', 'b.tsx'], current: 1 };
    const checking = appendGenerationStage(plan, 'stage:checking', 'Revisando');
    expect(checking).toEqual({ lines: ['A', 'B', 'Revisando'], files: ['a.tsx', 'b.tsx', 'stage:checking'], current: 2 });
    const polishing = appendGenerationStage(checking, 'stage:polishing', 'Puliendo');
    expect(polishing?.current).toBe(3);
    expect(appendGenerationStage(polishing, 'stage:polishing', 'Puliendo')).toBe(polishing);
    expect(appendGenerationStage(null, 'stage:checking', 'Revisando')).toBeNull();
  });
});
