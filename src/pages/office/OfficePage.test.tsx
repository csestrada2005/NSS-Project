import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getOfficeNow: vi.fn(), getOfficeHours: vi.fn(), runWorkRollup: vi.fn() }));
const auth = vi.hoisted(() => ({ role: 'admin' }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' }, profile: { role: auth.role } }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import OfficePage from './OfficePage';

const here = (o: object = {}) => ({ user_id: 'u1', name: 'Dani', role: 'dev', kind: 'studio', project_id: 'p1', project_name: 'luna-web', section: null, since: '2026-11-02T10:00:00Z', last_ping: '2026-11-02T10:30:00Z', ...o });
const hour = (o: object = {}) => ({ user_id: 'u1', name: 'Dani', role: 'dev', kind: 'studio', project_id: 'p1', project_name: 'luna-web', section: null, seconds: 5400, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  auth.role = 'admin';
  svc.getOfficeNow.mockResolvedValue([here(), here({ user_id: 'u2', name: 'Vera', role: 'vendedor', kind: 'crm', project_id: null, project_name: null, section: 'leads' })]);
  svc.getOfficeHours.mockResolvedValue([hour(), hour({ kind: 'crm', project_id: null, project_name: null, section: 'groups', seconds: 600 }), hour({ user_id: 'u2', name: 'Vera', role: 'vendedor', kind: 'crm', project_id: null, project_name: null, section: 'leads', seconds: 1800 })]);
  svc.runWorkRollup.mockResolvedValue(undefined);
});

describe('OfficePage', () => {
  it('«Ahora» muestra quién está y dónde: el proyecto de Wyrd por nombre o la sección del CRM', async () => {
    render(<OfficePage />);
    expect(await screen.findByText(/luna-web \(Wyrd\) · desde/)).toBeTruthy();
    expect(screen.getByText(/Leads · desde/)).toBeTruthy();
  });

  it('sin nadie conectado lo dice', async () => {
    svc.getOfficeNow.mockResolvedValue([]);
    render(<OfficePage />);
    expect(await screen.findByText('Nadie está conectado ahora.')).toBeTruthy();
  });

  it('las horas se juntan por persona (mayor primero) con el desglose por lugar y el total formateado', async () => {
    render(<OfficePage />);
    expect(await screen.findByText('1 h 40 min')).toBeTruthy();          // 5400 + 600
    expect(screen.getAllByText('30 min')).toHaveLength(2);              // Vera: su total y su único renglón
    expect(screen.getByText('Grupos')).toBeTruthy();
  });

  it('el admin ve «Horas»; los demás ven «Tus horas» y no se dispara la retención', async () => {
    render(<OfficePage />);
    expect(await screen.findByText('Horas')).toBeTruthy();
    await waitFor(() => expect(svc.runWorkRollup).toHaveBeenCalledTimes(1));
  });

  it('un no-admin ve «Tus horas» y no corre la retención', async () => {
    auth.role = 'dev';
    render(<OfficePage />);
    expect(await screen.findByText('Tus horas')).toBeTruthy();
    expect(svc.runWorkRollup).not.toHaveBeenCalled();
  });

  it('cambiar de periodo vuelve a pedir las horas con un rango más largo y la zona horaria del navegador', async () => {
    render(<OfficePage />);
    await screen.findByText('1 h 40 min');
    const [fromToday, toToday, tz] = svc.getOfficeHours.mock.calls[0];
    expect(fromToday).toBe(toToday);
    expect(typeof tz).toBe('string');
    fireEvent.click(screen.getByRole('button', { name: 'Últimos 30 días' }));
    await waitFor(() => expect(svc.getOfficeHours).toHaveBeenCalledTimes(2));
    const [from30, to30] = svc.getOfficeHours.mock.calls[1];
    expect(from30 < to30).toBe(true);
  });

  it('sin horas en el periodo lo dice; si la carga de horas falla no rompe la pantalla', async () => {
    svc.getOfficeHours.mockResolvedValue(null);
    render(<OfficePage />);
    expect(await screen.findByText('Sin tiempo activo en este periodo.')).toBeTruthy();
    expect(screen.getByText('Ahora')).toBeTruthy();
  });

  it('si no carga la presencia muestra el aviso', async () => {
    svc.getOfficeNow.mockResolvedValue(null);
    render(<OfficePage />);
    expect(await screen.findByText('No se pudo cargar la oficina.')).toBeTruthy();
  });
});
