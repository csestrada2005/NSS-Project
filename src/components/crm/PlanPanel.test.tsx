import { describe, it, expect, vi, beforeEach } from 'vitest';
import { pickDate } from '@/test/pickDate';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getPlan: vi.fn(), setPlanItem: vi.fn(), setPlanStart: vi.fn(), addPlanEntry: vi.fn(), deletePlanEntry: vi.fn(), updatePlanEntry: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));

import { PlanPanel } from './PlanPanel';

const items = (o: Record<string, object> = {}) => (['web', 'sistema', 'anuncios', 'mejoras', 'capacitacion'] as const).map((component) => ({
  component, included: true, status: 'pendiente', detail: null, provider: null,
  state: component === 'web' || component === 'sistema' ? 'en_forge' : 'pendiente', ...o[component],
}));
const plan = (o: object = {}) => ({ access: 'admin', start_date: '2026-11-03', month: 2, hours_month: 3, hours_bag: 8, forge_project_id: 'fp1', items: items(), entries: [], ...o });

beforeEach(() => {
  vi.clearAllMocks();
  svc.getPlan.mockResolvedValue(plan());
  svc.setPlanItem.mockResolvedValue(true);
  svc.setPlanStart.mockResolvedValue(true);
  svc.addPlanEntry.mockResolvedValue(true);
  svc.deletePlanEntry.mockResolvedValue(true);
});

describe('PlanPanel', () => {
  it('sin acceso (la base devuelve null) no pinta nada', async () => {
    svc.getPlan.mockResolvedValue(null);
    const { container } = render(<PlanPanel groupId="g1" lang="es" />);
    await waitFor(() => expect(svc.getPlan).toHaveBeenCalledWith('g1'));
    expect(container.textContent).toBe('');
  });

  it('admin: ve las 5 piezas más el reporte, el mes y el estado de web/sistema que viene de Wyrd; «Abrir proyecto» lleva al proyecto', async () => {
    const open = vi.fn();
    render(<PlanPanel groupId="g1" lang="es" onOpenProject={open} />);
    for (const n of ['Página web', 'Sistema NEBU con IA', 'Anuncios', 'Mejoras tecnológicas', 'Capacitación en IA', 'Reporte y junta mensual']) expect(await screen.findAllByText(n)).toBeTruthy();
    expect(screen.getByText('Mes 2')).toBeTruthy();
    expect(screen.getAllByText('En Forge').length).toBe(2);
    fireEvent.click(screen.getAllByText('Abrir proyecto')[0]);
    expect(open).toHaveBeenCalledWith('fp1');
  });

  it('admin: lo no incluido se ve atenuado como «No incluido» y se puede incluir con la casilla', async () => {
    svc.getPlan.mockResolvedValue(plan({ items: items({ anuncios: { included: false, state: 'pendiente' } }) }));
    render(<PlanPanel groupId="g1" lang="es" />);
    expect(await screen.findByText('No incluido')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Incluido Anuncios'));
    await waitFor(() => expect(svc.setPlanItem).toHaveBeenCalledWith('g1', 'anuncios', { included: true, status: 'pendiente', provider: '', detail: '' }));
    expect(toast.success).toHaveBeenCalledWith('Guardado.');
  });

  it('admin: anuncios (outsource) guarda proveedor, estado y la nota que ve el cliente', async () => {
    render(<PlanPanel groupId="g1" lang="es" />);
    fireEvent.change(await screen.findByLabelText('Proveedor (interno)'), { target: { value: 'Agencia X' } });
    fireEvent.change(screen.getByLabelText('Nota que ve el cliente'), { target: { value: 'Inversión acordada: $500 USD al mes' } });
    fireEvent.click(screen.getAllByText('Guardar').find((b) => b.tagName === 'BUTTON')!);
    await waitFor(() => expect(svc.setPlanItem).toHaveBeenCalledWith('g1', 'anuncios', { included: true, status: 'pendiente', provider: 'Agencia X', detail: 'Inversión acordada: $500 USD al mes' }));
  });

  it('admin: web/sistema se marcan «entregado» a mano y se reabren', async () => {
    render(<PlanPanel groupId="g1" lang="es" />);
    fireEvent.click((await screen.findAllByText('Marcar entregado'))[0]);
    await waitFor(() => expect(svc.setPlanItem).toHaveBeenCalledWith('g1', 'web', expect.objectContaining({ status: 'listo' })));
  });

  it('horas de mejoras: «3 de 8», aviso si se pasa de la bolsa (con la tarifa), y registrar manda fecha, horas y nota; 0 no se puede', async () => {
    svc.getPlan.mockResolvedValue(plan({ hours_month: 9.5 }));
    render(<PlanPanel groupId="g1" lang="es" />);
    expect((await screen.findByText(/Horas este mes/)).textContent).toContain('9.5');
    expect(screen.getByText(/hora extra es \$800 MXN \+ IVA/)).toBeTruthy();
    const btn = screen.getByText('Registrar horas') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Horas'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Qué se hizo (interno)'), { target: { value: 'Integración de pagos' } });
    fireEvent.click(btn);
    await waitFor(() => expect(svc.addPlanEntry).toHaveBeenCalledWith('g1', 'mejoras', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), 2, 'Integración de pagos'));
  });

  it('dev: registra horas y borra SÓLO las suyas; no ve formularios de sesiones ni juntas ni la casilla de incluir', async () => {
    svc.getPlan.mockResolvedValue(plan({ access: 'dev', entries: [
      { id: 'e1', component: 'mejoras', on_date: '2026-11-03', hours: 2, note: 'mía', mine: true },
      { id: 'e2', component: 'mejoras', on_date: '2026-11-02', hours: 1, note: 'del admin', mine: false },
    ] }));
    render(<PlanPanel groupId="g1" lang="es" />);
    expect(await screen.findByText('Registrar horas')).toBeTruthy();
    expect(screen.queryByText('Registrar sesión')).toBeNull();
    expect(screen.queryByText('Registrar junta')).toBeNull();
    expect(screen.queryByLabelText('Incluido Anuncios')).toBeNull();
    expect(screen.queryByLabelText('Proveedor (interno)')).toBeNull();
    expect(screen.getAllByText('Quitar').length).toBe(1);
    fireEvent.click(screen.getByText('Quitar'));
    await waitFor(() => expect(svc.deletePlanEntry).toHaveBeenCalledWith('e1'));
  });

  it('vendedor: sólo mira (ni horas, ni sesiones, ni juntas, ni proyecto de Wyrd)', async () => {
    svc.getPlan.mockResolvedValue(plan({ access: 'vendedor', forge_project_id: null }));
    render(<PlanPanel groupId="g1" lang="es" onOpenProject={vi.fn()} />);
    await screen.findByText('Página web');
    for (const b of ['Registrar horas', 'Registrar sesión', 'Registrar junta', 'Abrir proyecto', 'Marcar entregado']) expect(screen.queryByText(b)).toBeNull();
  });

  it('admin: registra sesiones y juntas con fecha, y cambia la fecha de inicio', async () => {
    render(<PlanPanel groupId="g1" lang="es" />);
    fireEvent.click(await screen.findByText('Registrar sesión'));
    await waitFor(() => expect(svc.addPlanEntry).toHaveBeenCalledWith('g1', 'capacitacion', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), null, ''));
    fireEvent.click(screen.getByText('Registrar junta'));
    await waitFor(() => expect(svc.addPlanEntry).toHaveBeenCalledWith('g1', 'reporte', expect.any(String), null, ''));
    pickDate(screen.getByLabelText('Arrancó el'), '2026-10-01');
    fireEvent.click(screen.getAllByText('Guardar').find((b) => b.tagName === 'BUTTON' && b.closest('div')?.textContent?.includes('Arrancó'))!);
    await waitFor(() => expect(svc.setPlanStart).toHaveBeenCalledWith('g1', '2026-10-01'));
  });

  it('cliente: sólo lo incluido, horas usadas sin tarifa, fechas de sesiones y juntas, sin formularios ni notas', async () => {
    svc.getPlan.mockResolvedValue(plan({
      access: 'client', forge_project_id: null,
      items: items({ web: { state: 'publicado' }, sistema: { state: 'listo' } }).filter((i) => i.component !== 'anuncios').map(({ provider: _p, ...rest }) => rest),
      entries: [{ component: 'capacitacion', on_date: '2026-11-05' }, { component: 'reporte', on_date: '2026-11-06' }],
      hours_month: 9.5,
    }));
    render(<PlanPanel groupId="g1" lang="es" onOpenProject={vi.fn()} />);
    await screen.findByText('Página web');
    expect(screen.queryByText('Anuncios')).toBeNull();
    expect(screen.getByText('Publicado')).toBeTruthy();
    expect(screen.getByText('Entregado')).toBeTruthy();
    expect(screen.getByText(/Horas usadas este mes/).textContent).toContain('9.5');
    expect(screen.queryByText(/\$800/)).toBeNull();                          // la tarifa de hora extra es interna
    for (const b of ['Registrar horas', 'Registrar sesión', 'Registrar junta', 'Abrir proyecto', 'Guardar']) expect(screen.queryByText(b)).toBeNull();
    expect(screen.queryByText('Quitar')).toBeNull();
    expect(screen.getByText(/Sesiones realizadas: 1/)).toBeTruthy();
  });

  it('si no se puede guardar avisa y NO dice «Guardado»', async () => {
    svc.setPlanItem.mockResolvedValue(false);
    render(<PlanPanel groupId="g1" lang="es" />);
    fireEvent.click((await screen.findAllByText('Marcar entregado'))[0]);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('No se pudo guardar. Intenta de nuevo.'));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('colapsado (dev): no pinta el detalle hasta abrirlo', async () => {
    render(<PlanPanel groupId="g1" lang="es" defaultOpen={false} />);
    await screen.findByText('Plan del cliente');
    expect(screen.queryByText('Página web')).toBeNull();
    fireEvent.click(screen.getByText('Plan del cliente'));
    expect(await screen.findByText('Página web')).toBeTruthy();
  });
});

describe('PlanPanel: corregir un registro', () => {
  it('el admin edita las horas de un registro de mejoras', async () => {
    svc.getPlan.mockResolvedValue(plan({ entries: [{ id: 'e1', component: 'mejoras', on_date: '2026-11-03', hours: 2, note: 'login', mine: false }] }));
    svc.updatePlanEntry.mockResolvedValue(true);
    render(<PlanPanel groupId="g1" lang="es" />);
    fireEvent.click(await screen.findByText('Editar'));
    fireEvent.change(await screen.findByDisplayValue('2'), { target: { value: '3.5' } });
    fireEvent.click(screen.getAllByText('Guardar').at(-1) as HTMLElement);
    await waitFor(() => expect(svc.updatePlanEntry).toHaveBeenCalledWith('e1', '2026-11-03', 3.5, 'login'));
  });

  it('el dev no ve Editar en un registro ajeno', async () => {
    svc.getPlan.mockResolvedValue(plan({ access: 'dev', entries: [{ id: 'e2', component: 'mejoras', on_date: '2026-11-02', hours: 1, note: 'del admin', mine: false }] }));
    render(<PlanPanel groupId="g1" lang="es" />);
    await screen.findByText(/del admin/);
    expect(screen.queryByText('Editar')).toBeNull();
  });
});
