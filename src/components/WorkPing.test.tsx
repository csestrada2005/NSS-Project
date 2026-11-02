import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';

const svc = vi.hoisted(() => ({ pingWork: vi.fn() }));
const auth = vi.hoisted(() => ({ role: 'dev' as string | null }));
const route = vi.hoisted(() => ({ pathname: '/leads' }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ profile: auth.role ? { role: auth.role } : null }) }));
vi.mock('react-router-dom', () => ({ useLocation: () => ({ pathname: route.pathname }) }));

import { WorkPing } from './WorkPing';

let visible = 'visible';
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  auth.role = 'dev';
  route.pathname = '/leads';
  visible = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visible });
});
afterEach(() => { vi.useRealTimers(); });

describe('WorkPing', () => {
  it('avisa al entrar con el lugar y luego cada minuto mientras haya movimiento', () => {
    render(<WorkPing />);
    expect(svc.pingWork).toHaveBeenCalledTimes(1);
    expect(svc.pingWork).toHaveBeenLastCalledWith({ kind: 'crm', section: 'leads' });
    act(() => { window.dispatchEvent(new Event('mousemove')); vi.advanceTimersByTime(60_000); });
    expect(svc.pingWork).toHaveBeenCalledTimes(2);
  });

  it('deja de avisar cuando pasan más de 5 minutos sin moverse; vuelve al moverse', () => {
    render(<WorkPing />);
    act(() => { vi.advanceTimersByTime(5 * 60_000 + 61_000); });
    const calls = svc.pingWork.mock.calls.length;
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(svc.pingWork.mock.calls.length).toBe(calls);                // sin movimiento: no avisa
    act(() => { window.dispatchEvent(new Event('keydown')); vi.advanceTimersByTime(60_000); });
    expect(svc.pingWork.mock.calls.length).toBe(calls + 1);
  });

  it('con la pestaña oculta no avisa', () => {
    visible = 'hidden';
    render(<WorkPing />);
    act(() => { window.dispatchEvent(new Event('mousemove')); vi.advanceTimersByTime(180_000); });
    expect(svc.pingWork).not.toHaveBeenCalled();
  });

  it('un cliente o alguien sin rol no se mide', () => {
    for (const role of ['cliente', null]) {
      auth.role = role;
      const { unmount } = render(<WorkPing />);
      act(() => { window.dispatchEvent(new Event('mousemove')); vi.advanceTimersByTime(180_000); });
      unmount();
    }
    expect(svc.pingWork).not.toHaveBeenCalled();
  });

  it('dentro del studio avisa el proyecto de Wyrd', () => {
    route.pathname = '/studio/3f2b8c1e-9a4d-4e6f-8b1c-2d3e4f5a6b7c';
    render(<WorkPing />);
    expect(svc.pingWork).toHaveBeenLastCalledWith({ kind: 'studio', projectId: '3f2b8c1e-9a4d-4e6f-8b1c-2d3e4f5a6b7c' });
  });

  it('al desmontar deja de avisar y de escuchar', () => {
    const { unmount } = render(<WorkPing />);
    unmount();
    svc.pingWork.mockClear();
    act(() => { window.dispatchEvent(new Event('mousemove')); vi.advanceTimersByTime(180_000); });
    expect(svc.pingWork).not.toHaveBeenCalled();
  });
});
