import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getOwnMemberProfile: vi.fn(), saveMemberProfile: vi.fn() }));
const auth = vi.hoisted(() => ({ role: 'vendedor' as string | null, user: { id: 'u1' } as { id: string } | null }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: auth.user, profile: auth.role ? { role: auth.role, full_name: 'Vera' } : null }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null, NEBU_LOADER_FULL: '64' }));

import SurveyGate from './SurveyGate';
import { QUESTIONS } from '@/utils/personality';

const axes = { communication: 0, rhythm: 0, structure: 0, energy: 0 };
const renderGate = () => render(<SurveyGate><p>CRM adentro</p></SurveyGate>);
const answerAll = () => QUESTIONS.forEach((q) => fireEvent.click(document.querySelector(`input[name="q${q.id}"]`)!));

beforeEach(() => {
  vi.clearAllMocks();
  auth.role = 'vendedor';
  auth.user = { id: 'u1' };
  svc.saveMemberProfile.mockResolvedValue(true);
});

describe('SurveyGate', () => {
  it('quien ya la contestó entra directo al CRM', async () => {
    svc.getOwnMemberProfile.mockResolvedValue({ ok: true, row: { profile_id: 'u1', full_name: 'Vera', age: 28, personality: { axes }, completed_at: '2026-11-02T00:00:00Z' } });
    renderGate();
    expect(await screen.findByText('CRM adentro')).toBeTruthy();
  });

  it('el cliente nunca la ve (ni siquiera consulta la base)', async () => {
    auth.role = 'cliente';
    renderGate();
    expect(await screen.findByText('CRM adentro')).toBeTruthy();
    expect(svc.getOwnMemberProfile).not.toHaveBeenCalled();
  });

  it('si la base falla, DEJA PASAR (un error nuestro no deja fuera a nadie)', async () => {
    svc.getOwnMemberProfile.mockResolvedValue({ ok: false });
    renderGate();
    expect(await screen.findByText('CRM adentro')).toBeTruthy();
  });

  it('un vendedor sin encuesta ve nombre, edad y las 8 preguntas, y el CRM queda bloqueado', async () => {
    svc.getOwnMemberProfile.mockResolvedValue({ ok: true, row: null });
    renderGate();
    expect(await screen.findByText('Bienvenido a Nebu')).toBeTruthy();
    expect(screen.queryByText('CRM adentro')).toBeNull();
    expect(document.querySelectorAll('fieldset')).toHaveLength(8);
  });

  it('no deja terminar sin nombre, con edad inválida o con preguntas sin contestar; nada se guarda', async () => {
    svc.getOwnMemberProfile.mockResolvedValue({ ok: true, row: null });
    renderGate();
    await screen.findByText('Bienvenido a Nebu');
    fireEvent.change(screen.getByLabelText('Nombre completo'), { target: { value: '' } });
    fireEvent.click(screen.getByText('Terminar y entrar'));
    expect(toast.error).toHaveBeenLastCalledWith('Escribe tu nombre.');
    fireEvent.change(screen.getByLabelText('Nombre completo'), { target: { value: 'Vera' } });
    fireEvent.change(screen.getByLabelText('Edad'), { target: { value: '9' } });
    fireEvent.click(screen.getByText('Terminar y entrar'));
    expect(toast.error).toHaveBeenLastCalledWith('Escribe una edad válida (14 a 100).');
    fireEvent.change(screen.getByLabelText('Edad'), { target: { value: '28' } });
    fireEvent.click(screen.getByText('Terminar y entrar'));
    expect(toast.error).toHaveBeenLastCalledWith('Contesta todas las preguntas.');
    expect(svc.saveMemberProfile).not.toHaveBeenCalled();
  });

  it('completa todo: guarda nombre, edad y los ejes calculados, y entra al CRM', async () => {
    svc.getOwnMemberProfile.mockResolvedValue({ ok: true, row: null });
    renderGate();
    await screen.findByText('Bienvenido a Nebu');
    fireEvent.change(screen.getByLabelText('Edad'), { target: { value: '28' } });
    answerAll();   // la primera opción de cada pregunta ('a')
    fireEvent.click(screen.getByText('Terminar y entrar'));
    await waitFor(() => expect(svc.saveMemberProfile).toHaveBeenCalled());
    const [id, input] = svc.saveMemberProfile.mock.calls[0];
    expect(id).toBe('u1');
    expect(input).toMatchObject({ fullName: 'Vera', age: 28, personality: { version: 1, axes } });
    expect(await screen.findByText('CRM adentro')).toBeTruthy();
  });

  it('marketing: solo nombre y edad (sin cuestionario); basta con eso para entrar', async () => {
    auth.role = 'marketing';
    svc.getOwnMemberProfile.mockResolvedValue({ ok: true, row: null });
    renderGate();
    await screen.findByText('Bienvenido a Nebu');
    expect(document.querySelectorAll('fieldset')).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Edad'), { target: { value: '30' } });
    fireEvent.click(screen.getByText('Terminar y entrar'));
    await waitFor(() => expect(svc.saveMemberProfile).toHaveBeenCalledWith('u1', { fullName: 'Vera', age: 30, personality: {} }));
    expect(await screen.findByText('CRM adentro')).toBeTruthy();
  });

  it('un vendedor con la encuesta básica pero SIN ejes (hecha antes de existir el cuestionario) la vuelve a ver', async () => {
    svc.getOwnMemberProfile.mockResolvedValue({ ok: true, row: { profile_id: 'u1', full_name: 'Vera', age: 28, personality: {}, completed_at: '2026-11-02T00:00:00Z' } });
    renderGate();
    expect(await screen.findByText('Bienvenido a Nebu')).toBeTruthy();
  });

  it('si guardar falla, avisa y NO entra', async () => {
    svc.getOwnMemberProfile.mockResolvedValue({ ok: true, row: null });
    svc.saveMemberProfile.mockResolvedValue(false);
    renderGate();
    await screen.findByText('Bienvenido a Nebu');
    fireEvent.change(screen.getByLabelText('Edad'), { target: { value: '28' } });
    answerAll();
    fireEvent.click(screen.getByText('Terminar y entrar'));
    await waitFor(() => expect(toast.error).toHaveBeenLastCalledWith('No se pudo guardar. Intenta de nuevo.'));
    expect(screen.queryByText('CRM adentro')).toBeNull();
  });
});
