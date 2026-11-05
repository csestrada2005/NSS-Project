import { pick, optionLabels } from '@/test/pickOption';
import { pickDate } from '@/test/pickDate';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

const svc = vi.hoisted(() => ({
  getFinanceProjects: vi.fn(), getUnlinkedPayments: vi.fn(), getForgeProjectsToLink: vi.fn(), getFinanceSettings: vi.fn(), saveFinanceSettings: vi.fn(),
  linkForgeProject: vi.fn(), assignPayment: vi.fn(), getProjectCosts: vi.fn(), addProjectCost: vi.fn(), deleteProjectCost: vi.fn(), getCharges: vi.fn(), createChargeRequest: vi.fn(),
  getBankInfo: vi.fn(), setBankInfo: vi.fn(), ensurePlanCharges: vi.fn(), getProofs: vi.fn(), getProofUrl: vi.fn(), confirmTransfer: vi.fn(), rejectProof: vi.fn(), recordPaidCharge: vi.fn(), updateCharge: vi.fn(), cancelCharge: vi.fn(), updateProjectCost: vi.fn(),
}));
const confirm = vi.hoisted(() => vi.fn());
vi.mock('@/components/ui/wyrdDialog', () => ({ wyrdConfirm: confirm }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import { ProyectosTab } from './ProyectosTab';

const project = (o: object = {}) => ({ group_id: 'g1', name: 'Sitio Luna', seller: 'Vera', deal_value: 25000, monthly_amount: 2500, closed_at: null,
  forge_project_id: 'f1', collected: 10000, credits_usd: 100, credits_units: 3000, extras: 500, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  svc.getBankInfo.mockResolvedValue({ bank: '', holder: '', account: '', card: '', clabe: '', concept_hint: '' });
  svc.ensurePlanCharges.mockResolvedValue(0);
  svc.getProofs.mockResolvedValue([]);
  svc.getFinanceProjects.mockResolvedValue([project()]);
  svc.getFinanceSettings.mockResolvedValue({ usd_mxn: 18, alert_pct: 30 });
  svc.getProjectCosts.mockResolvedValue([{ id: 'c1', group_id: 'g1', concept: 'Dominio', amount: 500 }]);
  svc.getUnlinkedPayments.mockResolvedValue([{ id: 'p9', amount: 700, description: 'Pago suelto', invoice_number: null, created_at: '2026-10-01' }]);
  svc.getForgeProjectsToLink.mockResolvedValue([{ id: 'f1', name: 'luna-web' }, { id: 'f2', name: 'otro-web' }]);
  svc.saveFinanceSettings.mockResolvedValue(true);
  svc.linkForgeProject.mockResolvedValue(true);
  svc.assignPayment.mockResolvedValue(true);
  svc.addProjectCost.mockResolvedValue(true);
  svc.deleteProjectCost.mockResolvedValue(true);
  svc.getCharges.mockResolvedValue([
    { id: 'c1', payment_id: 'p1', group_id: 'g1', kind: 'mensualidad', period: '2026-10-01', concept: 'Mensualidad de octubre 2026 — Sitio Luna', amount: 2500, status: 'paid', due_date: '2026-10-08', paid_at: '2026-10-05T10:00:00Z' },
    { id: 'c2', payment_id: 'p2', group_id: 'g1', kind: 'unico', period: null, concept: 'Extra del logo', amount: 900, status: 'pending', due_date: '2026-11-30', paid_at: null },
    { id: 'c3', payment_id: 'p3', group_id: 'otro', kind: 'unico', period: null, concept: 'De otro proyecto', amount: 1, status: 'pending', due_date: null, paid_at: null },
  ]);
  svc.createChargeRequest.mockResolvedValue({ ok: true, charge: {} });
});

describe('ProyectosTab', () => {
  it('muestra cobrado, créditos en pesos (usd x tipo de cambio), comisión estimada y margen', async () => {
    render(<ProyectosTab />);
    expect(await screen.findByText(/Vendedor: Vera/)).toBeTruthy();
    expect(screen.getByText(/\$10,000/)).toBeTruthy();                       // cobrado
    expect(screen.getByText(/\$1,800/)).toBeTruthy();                        // 100 USD x 18
    expect(screen.getByText(/30\.0 créditos/)).toBeTruthy();                 // 3000 / 100
    expect(screen.getByText(/\$750/)).toBeTruthy();                          // 10% x 2,500 x 3
    expect(screen.getByText(/\$6,950/)).toBeTruthy();                        // 10,000 - 1,800 - 500 - 750
    expect(screen.queryByText(/⚠/)).toBeNull();                              // 23% < 30%
  });

  it('avisa cuando los costos pasan el %; y cuando hay costos sin cobro', async () => {
    svc.getFinanceProjects.mockResolvedValue([project({ credits_usd: 150 }), project({ group_id: 'g2', name: 'Sin cobro', collected: 0 })]);
    render(<ProyectosTab />);
    expect(await screen.findByText(/Los costos son 32% de lo cobrado/)).toBeTruthy();
    expect(screen.getByText(/Hay costos y aún no se cobra nada/)).toBeTruthy();
  });

  it('sin proyecto de Wyrd ligado lo dice; ligar manda el proyecto elegido', async () => {
    svc.getFinanceProjects.mockResolvedValue([project({ forge_project_id: null })]);
    render(<ProyectosTab />);
    expect(await screen.findByText(/Por iniciar: aún no hay proyecto en Wyrd/)).toBeTruthy();
    const link = screen.getByText('Ligar') as HTMLButtonElement;
    expect(link.disabled).toBe(true);
    pick(screen.getByLabelText('Proyecto de Wyrd Sitio Luna'), 'f2');
    fireEvent.click(link);
    await waitFor(() => expect(svc.linkForgeProject).toHaveBeenCalledWith('g1', 'f2'));
  });

  it('gastos extra: agrega con concepto y monto, borra; no manda vacío ni monto 0', async () => {
    render(<ProyectosTab />);
    await screen.findByText(/Vendedor: Vera/);
    const add = screen.getByText('Agregar gasto extra') as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Qué fue Sitio Luna'), { target: { value: 'Freelancer' } });
    fireEvent.change(screen.getByLabelText('Monto (MXN) Sitio Luna'), { target: { value: '0' } });
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Monto (MXN) Sitio Luna'), { target: { value: '1600' } });
    fireEvent.click(add);
    await waitFor(() => expect(svc.addProjectCost).toHaveBeenCalledWith('g1', 'Freelancer', 1600));
    fireEvent.click(screen.getAllByText('Borrar')[0]);
    await waitFor(() => expect(svc.deleteProjectCost).toHaveBeenCalledWith('c1'));
  });

  it('pagos sin proyecto: se asigna el elegido; sin elegir el botón está apagado', async () => {
    render(<ProyectosTab />);
    await screen.findByText(/Pago suelto/);
    const assign = screen.getByText('Asignar') as HTMLButtonElement;
    expect(assign.disabled).toBe(true);
    pick(screen.getByLabelText('Elige un proyecto… p9'), 'g1');
    fireEvent.click(assign);
    await waitFor(() => expect(svc.assignPayment).toHaveBeenCalledWith('p9', 'g1'));
  });

  it('ajustes: guarda el tipo de cambio y el %; valores inválidos no se mandan', async () => {
    render(<ProyectosTab />);
    await screen.findByText(/Vendedor: Vera/);
    const save = screen.getAllByText('Guardar')[1] as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Tipo de cambio (MXN por USD)'), { target: { value: '0' } });
    fireEvent.click(save);
    expect(svc.saveFinanceSettings).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Tipo de cambio (MXN por USD)'), { target: { value: '17.5' } });
    fireEvent.click(save);
    await waitFor(() => expect(svc.saveFinanceSettings).toHaveBeenCalledWith({ usd_mxn: 17.5, alert_pct: 30 }));
  });

  it('si no carga muestra el aviso; sin proyectos explica', async () => {
    svc.getFinanceProjects.mockResolvedValue(null);
    const { unmount } = render(<ProyectosTab />);
    expect(await screen.findByText('No se pudieron cargar los proyectos.')).toBeTruthy();
    unmount();
    svc.getFinanceProjects.mockResolvedValue([]);
    render(<ProyectosTab />);
    expect(await screen.findByText('Aún no hay proyectos ganados.')).toBeTruthy();
  });

  it('los cobros de cada proyecto salen con su estado (pagado o pendiente), sin mezclar los de otros proyectos', async () => {
    render(<ProyectosTab />);
    expect(await screen.findByText(/Mensualidad de octubre 2026/)).toBeTruthy();
    expect(screen.getByText('Pagado')).toBeTruthy();
    expect(screen.getByText('Pendiente')).toBeTruthy();
    expect(screen.getByText(/vence 2026-11-30/)).toBeTruthy();
    expect(screen.queryByText('De otro proyecto')).toBeNull();
  });

  it('crear mensualidad: viene con el monto de la mensualidad del deal y el mes actual, y manda tipo, mes y monto', async () => {
    render(<ProyectosTab />);
    const amount = (await screen.findByLabelText('Monto a cobrar (MXN) Sitio Luna')) as HTMLInputElement;
    expect(amount.value).toBe('2500');
    fireEvent.change(screen.getByLabelText('Mes Sitio Luna'), { target: { value: '2026-12' } });
    fireEvent.click(screen.getByText('Crear cobro'));
    await waitFor(() => expect(svc.createChargeRequest).toHaveBeenCalledWith({ groupId: 'g1', kind: 'mensualidad', amount: 2500, period: '2026-12' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    await waitFor(() => expect(svc.getCharges).toHaveBeenCalledTimes(2));            // recarga la lista
  });

  it('crear pago único: exige concepto y monto; manda concepto y fecha límite; limpia el formulario', async () => {
    render(<ProyectosTab />);
    await screen.findByLabelText('Tipo de cobro Sitio Luna');
    pick(screen.getByLabelText('Tipo de cobro Sitio Luna'), 'unico');
    const create = screen.getByText('Crear cobro') as HTMLButtonElement;
    expect(create.disabled).toBe(true);                                              // sin concepto
    fireEvent.change(screen.getByLabelText('Concepto Sitio Luna'), { target: { value: '  Anticipo  ' } });
    fireEvent.change(screen.getByLabelText('Monto a cobrar (MXN) Sitio Luna'), { target: { value: '12500.50' } });
    pickDate(screen.getByLabelText('Fecha límite (opcional) Sitio Luna'), '2026-12-01');
    fireEvent.click(create);
    await waitFor(() => expect(svc.createChargeRequest).toHaveBeenCalledWith({ groupId: 'g1', kind: 'unico', amount: 12500.5, concept: 'Anticipo', dueDate: '2026-12-01' }));
    await waitFor(() => expect((screen.getByLabelText('Concepto Sitio Luna') as HTMLInputElement).value).toBe(''));
  });

  it('si el servidor rechaza (mes repetido, sin cliente…) muestra SU mensaje y no recarga ni limpia', async () => {
    svc.createChargeRequest.mockResolvedValue({ ok: false, error: 'DUPLICATE_MONTH', message: 'Ya existe la mensualidad de noviembre 2026 para este proyecto.' });
    render(<ProyectosTab />);
    await screen.findByLabelText('Monto a cobrar (MXN) Sitio Luna');
    fireEvent.click(screen.getByText('Crear cobro'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Ya existe la mensualidad de noviembre 2026 para este proyecto.'));
    expect(svc.getCharges).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('un proyecto sin mensualidad arranca en pago único y no ofrece mes', async () => {
    svc.getFinanceProjects.mockResolvedValue([project({ monthly_amount: 0 })]);
    render(<ProyectosTab />);
    await screen.findByLabelText('Concepto Sitio Luna');
    expect(screen.queryByLabelText('Mes Sitio Luna')).toBeNull();
    expect((screen.getByLabelText('Monto a cobrar (MXN) Sitio Luna') as HTMLInputElement).value).toBe('');
  });
});

describe('ProyectosTab: transferencias', () => {
  const charge = { id: 'c1', payment_id: 'p1', group_id: 'g1', kind: 'unico', period: null, concept: 'Anticipo 50%', amount: 500, status: 'pending', due_date: '2026-11-10', paid_at: null };
  const proof = { id: 'x1', charge_id: 'c1', status: 'en_revision', file_name: 'comprobante.png', created_at: '2026-11-03T10:00:00Z', path: 'g1/1-comprobante.png' };

  it('con comprobante en revisión: se puede confirmar o rechazar', async () => {
    svc.getCharges.mockResolvedValue([charge]);
    svc.getProofs.mockResolvedValue([proof]);
    svc.confirmTransfer.mockResolvedValue(true);
    svc.rejectProof.mockResolvedValue(true);
    render(<ProyectosTab />);
    expect(await screen.findByText('Comprobante en revisión')).toBeTruthy();
    fireEvent.click(screen.getByText('Rechazar'));
    await waitFor(() => expect(svc.rejectProof).toHaveBeenCalledWith('x1'));
    fireEvent.click(await screen.findByText('Confirmar pago'));
    await waitFor(() => expect(svc.confirmTransfer).toHaveBeenCalledWith('c1'));
  });

  it('un cobro sin comprobante se marca pagado por transferencia; y se anota un pago recibido', async () => {
    svc.getCharges.mockResolvedValue([charge]);
    svc.confirmTransfer.mockResolvedValue(true);
    svc.recordPaidCharge.mockResolvedValue(true);
    render(<ProyectosTab />);
    fireEvent.click(await screen.findByText('Marcar pagado (transferencia)'));
    await waitFor(() => expect(svc.confirmTransfer).toHaveBeenCalledWith('c1'));
    fireEvent.change(screen.getByLabelText(/Anticipo por transferencia/), { target: { value: 'Anticipo' } });
    fireEvent.change(screen.getByLabelText(/Anotar pago/), { target: { value: '500' } });
    fireEvent.click(screen.getByText('Anotar pago'));
    await waitFor(() => expect(svc.recordPaidCharge).toHaveBeenCalledWith('g1', 500, 'Anticipo'));
  });

  it('anotar un pago en un proyecto sin cliente avisa que primero hay que invitarlo', async () => {
    svc.getCharges.mockResolvedValue([charge]);
    svc.recordPaidCharge.mockResolvedValue('NO_CLIENT');
    render(<ProyectosTab />);
    await screen.findByText('Marcar pagado (transferencia)');
    fireEvent.change(screen.getByLabelText(/Anticipo por transferencia/), { target: { value: 'Anticipo' } });
    fireEvent.change(screen.getByLabelText(/Anotar pago/), { target: { value: '500' } });
    fireEvent.click(screen.getByText('Anotar pago'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('invítalo primero desde Clientes')));
  });

  it('los datos bancarios se guardan sólo cuando cambian', async () => {
    svc.setBankInfo.mockResolvedValue(true);
    render(<ProyectosTab />);
    await screen.findByText(/Vendedor: Vera/);
    const save = screen.getAllByText('Guardar')[0] as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(await screen.findByLabelText('CLABE interbancaria'), { target: { value: '0123' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(svc.setBankInfo).toHaveBeenCalledWith(expect.objectContaining({ clabe: '0123' })));
  });
});

describe('ProyectosTab: corregir un cobro', () => {
  const charge = { id: 'c1', payment_id: 'p1', group_id: 'g1', kind: 'unico', period: null, concept: 'Anticipo 50%', amount: 500, status: 'pending', due_date: '2026-11-10', paid_at: null };

  it('un cobro pendiente sin comprobante se edita (monto, concepto, fecha)', async () => {
    svc.getCharges.mockResolvedValue([charge]);
    svc.updateCharge.mockResolvedValue('ok');
    render(<ProyectosTab />);
    fireEvent.click(within((await screen.findByText(/Anticipo 50%/)).parentElement as HTMLElement).getByText('Editar'));
    fireEvent.change(await screen.findByDisplayValue('500'), { target: { value: '750' } });
    fireEvent.click(within(document.getElementById('ie-amount')!.closest('div.space-y-2') as HTMLElement).getByText('Guardar'));
    await waitFor(() => expect(svc.updateCharge).toHaveBeenCalledWith('c1', 750, 'Anticipo 50%', '2026-11-10'));
  });

  it('si la base dice que ya está pagado, lo avisa y no cierra el formulario', async () => {
    svc.getCharges.mockResolvedValue([charge]);
    svc.updateCharge.mockResolvedValue('paid');
    render(<ProyectosTab />);
    fireEvent.click(within((await screen.findByText(/Anticipo 50%/)).parentElement as HTMLElement).getByText('Editar'));
    await screen.findByDisplayValue('500');
    fireEvent.click(within(document.getElementById('ie-amount')!.closest('div.space-y-2') as HTMLElement).getByText('Guardar'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Ese cobro ya está pagado, así que no se puede cambiar.'));
    expect(document.getElementById('ie-amount')).toBeTruthy();       // el formulario sigue abierto
  });

  it('cancelar pide confirmación: con «no» no pasa nada; con «sí» se cancela', async () => {
    svc.getCharges.mockResolvedValue([charge]);
    svc.cancelCharge.mockResolvedValue('ok');
    render(<ProyectosTab />);
    confirm.mockResolvedValueOnce(false);
    fireEvent.click(await screen.findByText('Cancelar cobro'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(svc.cancelCharge).not.toHaveBeenCalled();
    confirm.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByText('Cancelar cobro'));
    await waitFor(() => expect(svc.cancelCharge).toHaveBeenCalledWith('c1'));
  });

  it('con comprobante en revisión (o ya pagado) no hay Editar ni Cancelar cobro', async () => {
    svc.getCharges.mockResolvedValue([charge, { ...charge, id: 'c2', status: 'paid', paid_at: '2026-11-04T10:00:00Z' }]);
    svc.getProofs.mockResolvedValue([{ id: 'x1', charge_id: 'c1', status: 'en_revision', file_name: 'a.png', created_at: '2026-11-03T10:00:00Z', path: 'g1/a.png' }]);
    render(<ProyectosTab />);
    await screen.findByText('Comprobante en revisión');
    expect(screen.queryByText('Cancelar cobro')).toBeNull();
    for (const span of screen.getAllByText(/Anticipo 50%/)) expect(within(span.parentElement as HTMLElement).queryByText('Editar')).toBeNull();
  });
});
