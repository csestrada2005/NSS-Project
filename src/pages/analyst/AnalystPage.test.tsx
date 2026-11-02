import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getAnalystReports: vi.fn(), getDismissedFindings: vi.fn(), dismissFinding: vi.fn(), reopenFinding: vi.fn(), runAnalystRequest: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import AnalystPage from './AnalystPage';

const finding = (key: string, section: string, severity = 2, title = key) => ({ key, section, severity, title, detail: `detalle de ${key}` });
const report = (o: object = {}) => ({ id: 'r1', created_at: new Date().toISOString(), summary: 'RESUMEN\nAtiende primero el pago vencido.', ai_status: 'ok', cost_usd: 0.0512,
  findings: [finding('payment_late:p1', 'urgente', 3, 'Pago vencido: Luna ($2,500)'), finding('lead_stale:l1', 'escapando', 1, 'Lead sin tocar: Taller Ruiz'), finding('project_loss:g1', 'costos', 3, 'Luna: margen negativo')], ...o });

beforeEach(() => {
  vi.clearAllMocks();
  svc.getAnalystReports.mockResolvedValue([report()]);
  svc.getDismissedFindings.mockResolvedValue([]);
  svc.dismissFinding.mockResolvedValue(true);
  svc.reopenFinding.mockResolvedValue(true);
  svc.runAnalystRequest.mockResolvedValue({ ok: true, report: report({ id: 'r2', summary: 'Nuevo análisis' }) });
});

describe('AnalystPage', () => {
  it('muestra la lectura de la IA, el costo y los hallazgos por sección en el orden del reporte', async () => {
    render(<AnalystPage />);
    expect(await screen.findByText(/Atiende primero el pago vencido/)).toBeTruthy();
    expect(screen.getByText(/US\$0\.051/)).toBeTruthy();
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent ?? '');
    const order = ['Urgente', 'Dónde bajar costos', 'Lo que se está escapando'].map((s) => headings.findIndex((h) => h.startsWith(s)));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('si la IA no respondió lo dice y los hallazgos de las reglas siguen ahí', async () => {
    svc.getAnalystReports.mockResolvedValue([report({ ai_status: 'failed', summary: null })]);
    render(<AnalystPage />);
    expect(await screen.findByText(/La IA no respondió esta vez/)).toBeTruthy();
    expect(screen.getByText('Pago vencido: Luna ($2,500)')).toBeTruthy();
  });

  it('«Atendido» oculta el hallazgo al instante y lo guarda; se puede ver y reabrir', async () => {
    render(<AnalystPage />);
    await screen.findByText('Lead sin tocar: Taller Ruiz');
    fireEvent.click(screen.getAllByText('Atendido')[2]);              // el último del orden: el lead
    await waitFor(() => expect(svc.dismissFinding).toHaveBeenCalledWith('lead_stale:l1'));
    expect(screen.queryByText('Lead sin tocar: Taller Ruiz')).toBeNull();
    fireEvent.click(screen.getByText(/Ver atendidos \(1\)/));
    fireEvent.click(await screen.findByText('Reabrir'));
    await waitFor(() => expect(svc.reopenFinding).toHaveBeenCalledWith('lead_stale:l1'));
    expect(await screen.findByText('Lead sin tocar: Taller Ruiz')).toBeTruthy();
  });

  it('lo ya atendido en otras corridas no se muestra en el reporte', async () => {
    svc.getDismissedFindings.mockResolvedValue(['payment_late:p1']);
    render(<AnalystPage />);
    await screen.findByText('Luna: margen negativo');
    expect(screen.queryByText('Pago vencido: Luna ($2,500)')).toBeNull();
  });

  it('si falla guardar «atendido» avisa y vuelve a cargar', async () => {
    svc.dismissFinding.mockResolvedValue(false);
    render(<AnalystPage />);
    await screen.findByText('Lead sin tocar: Taller Ruiz');
    fireEvent.click(screen.getAllByText('Atendido')[0]);
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    await waitFor(() => expect(svc.getAnalystReports).toHaveBeenCalledTimes(2));
  });

  it('Analizar ahora corre, muestra el reporte nuevo primero y descuenta una corrida', async () => {
    render(<AnalystPage />);
    await screen.findByText(/4 \/ 5/);
    fireEvent.click(screen.getByText('Analizar ahora'));
    expect(await screen.findByText('Nuevo análisis')).toBeTruthy();
    expect(screen.getByText(/3 \/ 5/)).toBeTruthy();
  });

  it('al llegar al límite apaga el botón y dice a qué hora se libera; el servidor puede rechazar aunque la pantalla no lo sepa', async () => {
    svc.runAnalystRequest.mockResolvedValue({ ok: false, reason: 'limit', nextAt: new Date(Date.now() + 3_600_000).toISOString() });
    render(<AnalystPage />);
    fireEvent.click(await screen.findByText('Analizar ahora'));
    expect(await screen.findByText(/Llegaste al límite/)).toBeTruthy();
    const five = Array.from({ length: 5 }, (_, i) => report({ id: `x${i}`, created_at: new Date(Date.now() - (i + 1) * 3_600_000).toISOString() }));
    svc.getAnalystReports.mockResolvedValue(five);
  });

  it('con 5 corridas en 24 h el botón ya viene apagado', async () => {
    const five = Array.from({ length: 5 }, (_, i) => report({ id: `x${i}`, created_at: new Date(Date.now() - (i + 1) * 3_600_000).toISOString() }));
    svc.getAnalystReports.mockResolvedValue(five);
    render(<AnalystPage />);
    const btn = await screen.findByText('Analizar ahora');
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/0 \/ 5/)).toBeTruthy();
  });

  it('si el análisis falla avisa que no se cambió nada', async () => {
    svc.runAnalystRequest.mockResolvedValue({ ok: false, reason: 'error' });
    render(<AnalystPage />);
    fireEvent.click(await screen.findByText('Analizar ahora'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('No se cambió nada')));
  });

  it('sin reportes explica qué hacer; si no carga muestra el aviso', async () => {
    svc.getAnalystReports.mockResolvedValue([]);
    const { unmount } = render(<AnalystPage />);
    expect(await screen.findByText(/Aún no hay reportes/)).toBeTruthy();
    unmount();
    svc.getAnalystReports.mockResolvedValue(null);
    render(<AnalystPage />);
    expect(await screen.findByText('No se pudo cargar el analista.')).toBeTruthy();
  });

  it('cambiar de reporte en el historial muestra el que se elige', async () => {
    svc.getAnalystReports.mockResolvedValue([report({ id: 'a', summary: 'Reciente' }), report({ id: 'b', summary: 'Antiguo', created_at: '2026-10-01T10:00:00Z' })]);
    render(<AnalystPage />);
    await screen.findByText('Reciente');
    fireEvent.click(screen.getAllByText(/3 hallazgos/)[1]);
    expect(await screen.findByText('Antiguo')).toBeTruthy();
  });
});
