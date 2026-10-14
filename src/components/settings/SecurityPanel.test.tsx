import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SecurityPanel } from './SecurityPanel';
import { platformService } from '../../services/PlatformService';
import { setForgeLang } from '@/i18n/forge/lang';
import * as triage from '../../services/SecurityTriage';

// La revisión previa de "Arreglar" (2026-10-14) llama a la IA: aquí se simula.
// Por defecto, "arreglar todo" (el comportamiento de antes).
vi.mock('../../services/SecurityTriage', () => ({
  runSecurityTriage: vi.fn(async (_p: string, findings: unknown[]) => ({
    fix: findings.map((finding) => ({ finding, note: '' })), ignore: [], ask: [],
  })),
}));

// Agente de seguridad — S1 (2026-10-01).
describe('SecurityPanel', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('lista lo grave primero, en español, con su explicación', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'securityCheck').mockResolvedValue({
      database: 'checked',
      checkedAt: new Date().toISOString(),
      findings: [
        { severity: 'aviso', kind: 'public_insert_privileged', table: 'recomendaciones', policy: 'public insert', columns: ['status'] },
        { severity: 'grave', kind: 'public_pii_read', table: 'newsletter_subscribers', policy: 'allow_public_select', columns: ['email'] },
      ],
    });
    render(<SecurityPanel projectId="p" />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    expect(await screen.findByText(/1 graves · 1 avisos/)).toBeInTheDocument();
    const items = screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(items[0]).toMatch(/Grave · Cualquiera puede leer datos personales de "newsletter_subscribers" \(email\)/);
    expect(items[1]).toMatch(/Aviso · Cualquiera puede insertar en "recomendaciones" eligiendo status/);
    expect(items[1]).toMatch(/saltarse la moderación/);
    expect(screen.getByRole('button', { name: /Volver a revisar/ })).toBeInTheDocument();
  });

  it('sin base de datos lo dice; sin hallazgos dice "Sin amenazas"', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'securityCheck').mockResolvedValue({ database: 'none', checkedAt: new Date().toISOString(), findings: [] });
    render(<SecurityPanel projectId="p" />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    expect(await screen.findByText(/no tiene base de datos: sólo se revisó el código/)).toBeInTheDocument();
    expect(screen.getByText(/Sin amenazas/)).toBeInTheDocument();
  });

  it('si el chequeo falla, lo dice sin romper la pestaña', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'securityCheck').mockRejectedValue(new Error('HTTP 503'));
    render(<SecurityPanel projectId="p" />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    expect(await screen.findByText(/No se pudo hacer el chequeo: HTTP 503/)).toBeInTheDocument();
  });

  // S2 — estado guardado, aviso de cambios y "Arreglar".
  const FILES = new Map([['src/App.tsx', 'x']]);
  const RESULT = {
    database: 'checked',
    checkedAt: new Date().toISOString(),
    findings: [{ severity: 'grave' as const, kind: 'public_pii_read', table: 'app_users', policy: 'wyrd_public_read', columns: ['email'] }],
  };

  it('al abrir muestra el último chequeo sin pulsar nada, y avisa si el proyecto cambió después', async () => {
    setForgeLang('es');
    const check = vi.spyOn(platformService, 'securityCheck').mockResolvedValue(RESULT);
    const first = render(<SecurityPanel projectId="p" files={FILES} />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    await screen.findByText(/1 graves · 0 avisos/);
    first.unmount();

    render(<SecurityPanel projectId="p" files={FILES} />);
    expect(screen.getByText(/1 graves · 0 avisos/)).toBeInTheDocument();
    expect(screen.queryByText(/antes de los últimos cambios/)).toBeNull();
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('si los archivos cambiaron desde el chequeo, dice "vuelve a revisar"', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'securityCheck').mockResolvedValue(RESULT);
    const first = render(<SecurityPanel projectId="p" files={FILES} />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    await screen.findByText(/1 graves/);
    first.unmount();
    render(<SecurityPanel projectId="p" files={new Map([['src/App.tsx', 'cambiado']])} />);
    expect(screen.getByText(/Este chequeo se hizo antes de los últimos cambios\. Vuelve a revisar\./)).toBeInTheDocument();
  });

  it('"Arreglar" manda el pedido de seguridad y, si sólo cambió código, vuelve a revisar solo', async () => {
    setForgeLang('es');
    const check = vi.spyOn(platformService, 'securityCheck')
      .mockResolvedValueOnce(RESULT)
      .mockResolvedValueOnce({ ...RESULT, findings: [] });
    const onFix = vi.fn(async (prompt: string) => {
      expect(prompt).toMatch(/^Arregla estos problemas de seguridad del proyecto/);
      expect(prompt).toMatch(/policy "wyrd_public_read" lets ANYONE \(anon\) read personal columns \(email\)/);
      return { success: true, changed: 1 };
    });
    render(<SecurityPanel projectId="p" files={FILES} onFix={onFix} />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    await userEvent.click(await screen.findByRole('button', { name: /^Arreglar$/ }));
    expect(await screen.findByText(/Sin amenazas/)).toBeInTheDocument();
    expect(screen.getByText(/Antes: 1 hallazgos/)).toBeInTheDocument();
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('con una migración pendiente, la tarjeta de aplicar aparece en la pestaña y "Arreglar" se oculta', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'securityCheck').mockResolvedValue(RESULT);
    const proposal = {
      paths: ['supabase/migrations/20261001120000_secure_app_users.sql'],
      key: 'supabase/migrations/20261001120000_secure_app_users.sql',
      messageIndex: 0, outcome: null, outcomeMessageIndex: null, state: 'executable' as const,
    };
    render(<SecurityPanel projectId="p" files={FILES} onFix={async () => ({ success: true, changed: 1 })}
      ddl={{ proposal, getMessages: () => [], onOutcome: () => {} }} />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    expect(await screen.findByText(/Aplica el cambio en la base de datos para terminar/)).toBeInTheDocument();
    expect(screen.getAllByText(/20261001120000_secure_app_users\.sql/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Arreglar$/ })).toBeNull();
  });

  // Ignorar (2026-10-14, opción A).
  const AVISO = { severity: 'aviso' as const, kind: 'public_insert_privileged', table: 'recomendaciones', policy: 'public insert', columns: ['status'] };
  const GRAVE = { severity: 'grave' as const, kind: 'public_write', table: 'catalogo', policy: 'public edits', cmd: 'UPDATE' };

  it('la IA ignora sola el aviso intencional, pregunta el grave y no arregla nada más', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'securityCheck').mockResolvedValue({ database: 'checked', checkedAt: new Date().toISOString(), findings: [AVISO, GRAVE] });
    vi.mocked(triage.runSecurityTriage).mockResolvedValueOnce({
      fix: [], ignore: [{ finding: AVISO, reason: 'Las recomendaciones se revisan a mano.' }],
      ask: [{ finding: GRAVE, reason: 'Tu tienda edita el catálogo desde la página pública.' }],
    });
    const ignore = vi.spyOn(platformService, 'ignoreSecurityFinding').mockResolvedValue();
    const onFix = vi.fn(async () => ({ success: true, changed: 1 }));
    render(<SecurityPanel projectId="p" files={FILES} onFix={onFix} />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    await userEvent.click(await screen.findByRole('button', { name: /^Arreglar$/ }));
    expect(await screen.findByText(/No cambié esto a propósito/)).toBeInTheDocument();
    expect(screen.getByText(/Las recomendaciones se revisan a mano\./)).toBeInTheDocument();
    expect(ignore).toHaveBeenCalledWith('p', 'public_insert_privileged|recomendaciones|public insert||', 'Las recomendaciones se revisan a mano.', 'ai');
    expect(screen.getByText(/Tu tienda edita el catálogo/)).toBeInTheDocument();
    expect(onFix).not.toHaveBeenCalled();
    // Lo grave lo decide la persona.
    await userEvent.click(screen.getByRole('button', { name: /Dejarlo así/ }));
    expect(ignore).toHaveBeenLastCalledWith('p', 'public_write|catalogo|public edits||', 'Tu tienda edita el catálogo desde la página pública.', 'user');
  });

  it('lo ignorado se lista con su razón y se puede dejar de ignorar', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'securityCheck').mockResolvedValue({
      database: 'checked', checkedAt: new Date().toISOString(), findings: [],
      ignored: [{ key: 'public_insert_privileged|recomendaciones|public insert||', kind: 'public_insert_privileged', severity: 'aviso',
        table: 'recomendaciones', policy: 'public insert', path: null, reason: 'Se revisan a mano.', by: 'ai', at: '2026-10-14T00:00:00Z' }],
    });
    const unignore = vi.spyOn(platformService, 'unignoreSecurityFinding').mockResolvedValue();
    render(<SecurityPanel projectId="p" files={FILES} />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    await userEvent.click(await screen.findByText(/Ignorados \(1\)/));
    expect(screen.getByText('Se revisan a mano.')).toBeInTheDocument();
    expect(screen.getByText(/Lo decidió la IA/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Dejar de ignorar/ }));
    expect(unignore).toHaveBeenCalledWith('p', 'public_insert_privileged|recomendaciones|public insert||');
  });
});
