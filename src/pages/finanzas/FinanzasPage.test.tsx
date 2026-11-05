import { pick, optionLabels } from '@/test/pickOption';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getFinanceOverview: vi.fn(), getCosts: vi.fn(), addCost: vi.fn(), endCost: vi.fn(), deleteCost: vi.fn(), getTeamPayouts: vi.fn(), updateCost: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import FinanzasPage from './FinanzasPage';
import { monthKey, addMonths } from '@/utils/finance';

const NOW = monthKey(new Date());
const PREV = addMonths(NOW, -1);
const overview = (o: object = {}) => ({ income_by_month: [{ month: NOW, paid: 10000 }], pending_total: 300, overdue_total: 700, mrr: 2500,
  receivables: [{ id: 'p1', amount: 700, status: 'overdue', due_date: '2026-09-01', description: 'Mensualidad Luna', invoice_number: null }], ...o });
const cost = (o: object) => ({ id: 'c1', kind: 'fijo', name: 'Hosting', amount: 4000, start_month: PREV, end_month: null, source: 'manual', ...o });

beforeEach(() => {
  vi.clearAllMocks();
  svc.getFinanceOverview.mockResolvedValue(overview());
  svc.getCosts.mockResolvedValue([cost({}), cost({ id: 'c2', kind: 'variable', name: 'Dominio', amount: 500, start_month: NOW }), cost({ id: 'c3', name: 'Viejo', amount: 999, end_month: PREV })]);
  svc.addCost.mockResolvedValue(true);
  svc.endCost.mockResolvedValue(true);
  svc.deleteCost.mockResolvedValue(true);
  svc.getTeamPayouts.mockResolvedValue([]);
});

describe('FinanzasPage', () => {
  it('calcula el mes: cobrado menos fijos y variables; el fijo ya terminado no cuenta', async () => {
    render(<FinanzasPage />);
    expect(await screen.findByText('Hosting')).toBeTruthy();
    expect(screen.getByText('Dominio')).toBeTruthy();
    expect(screen.queryByText('Viejo')).toBeNull();
    // 10,000 - 4,000 - 500 = 5,500
    expect((await screen.findAllByText(/5,500/)).length).toBeGreaterThan(0);
    expect(screen.getByText(/63%/)).toBeTruthy();                 // 2,500 / 4,000 de los fijos
  });

  it('un pago al equipo ya pagado este mes baja la ganancia; el que sigue por pagar no', async () => {
    svc.getTeamPayouts.mockResolvedValue([
      { id: 'x1', person_id: 'u', person_name: 'Ana', person_role: 'dev', concept: 'Oribela', amount: 2000, status: 'pagado', paid_at: new Date().toISOString(), created_at: new Date().toISOString() },
      { id: 'x2', person_id: 'u', person_name: 'Ana', person_role: 'dev', concept: 'Luna', amount: 900, status: 'por_pagar', paid_at: null, created_at: new Date().toISOString() },
    ]);
    render(<FinanzasPage />);
    // 10,000 - 4,000 - 500 - 2,000 = 3,500
    expect((await screen.findAllByText(/3,500/)).length).toBeGreaterThan(0);
  });

  it('muestra lo por cobrar con el vencido', async () => {
    render(<FinanzasPage />);
    expect(await screen.findByText(/Mensualidad Luna/)).toBeTruthy();
    expect(screen.getByText(/Vencido:/)).toBeTruthy();
  });

  it('agregar un costo manda el tipo, nombre, monto y el mes que se ve; vacío o monto 0 no manda', async () => {
    render(<FinanzasPage />);
    await screen.findByText('Hosting');
    const add = screen.getByText('Agregar costo') as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Qué es'), { target: { value: 'Figma' } });
    fireEvent.change(screen.getByLabelText('Monto (MXN)'), { target: { value: '0' } });
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Monto (MXN)'), { target: { value: '250' } });
    pick(screen.getByLabelText('Tipo'), 'variable');
    fireEvent.click(add);
    await waitFor(() => expect(svc.addCost).toHaveBeenCalledWith({ kind: 'variable', name: 'Figma', amount: 250, start_month: NOW }));
  });

  it('terminar un fijo lo corta el mes anterior; uno que empezó este mes sólo se puede borrar', async () => {
    svc.getCosts.mockResolvedValue([cost({}), cost({ id: 'c9', name: 'Nuevo', amount: 100, start_month: NOW })]);
    render(<FinanzasPage />);
    await screen.findByText('Nuevo');
    expect(screen.getAllByText('Terminar desde este mes')).toHaveLength(1);
    fireEvent.click(screen.getByText('Terminar desde este mes'));
    await waitFor(() => expect(svc.endCost).toHaveBeenCalledWith('c1', PREV));
  });

  it('borrar y los errores: si falla avisa y no rompe', async () => {
    svc.deleteCost.mockResolvedValue(false);
    render(<FinanzasPage />);
    await screen.findByText('Hosting');
    fireEvent.click(screen.getAllByText('Borrar')[0]);
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getByText('Hosting')).toBeTruthy();
  });

  it('cambiar de mes vuelve a pedir el resumen con la ventana de 6 meses terminando en ese mes', async () => {
    render(<FinanzasPage />);
    await screen.findByText('Hosting');
    fireEvent.click(screen.getByLabelText('Mes anterior'));
    await waitFor(() => expect(svc.getFinanceOverview).toHaveBeenLastCalledWith(addMonths(PREV, -5), PREV));
  });

  it('si no carga muestra el aviso', async () => {
    svc.getFinanceOverview.mockResolvedValue(null);
    render(<FinanzasPage />);
    expect(await screen.findByText('No se pudo cargar Finanzas.')).toBeTruthy();
  });
});

describe('FinanzasPage: corregir un costo', () => {
  it('edita el nombre y el monto de un costo; avisa que un fijo cambia en todos los meses', async () => {
    svc.updateCost.mockResolvedValue(true);
    render(<FinanzasPage />);
    await screen.findByText('Hosting');
    fireEvent.click(screen.getAllByText('Editar')[0]);
    expect(await screen.findByText('Un costo fijo cambia en todos los meses en que aplica.')).toBeTruthy();
    fireEvent.change(screen.getByDisplayValue('4000'), { target: { value: '4500' } });
    fireEvent.click(screen.getByText('Guardar'));
    await waitFor(() => expect(svc.updateCost).toHaveBeenCalledWith('c1', 'Hosting', 4500));
  });
});
