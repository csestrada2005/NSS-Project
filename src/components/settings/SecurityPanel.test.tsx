import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SecurityPanel } from './SecurityPanel';
import { platformService } from '../../services/PlatformService';
import { setForgeLang } from '@/i18n/forge/lang';
import { CreditService } from '../../services/CreditService';
import { markSecurityStale } from '@/utils/securityFix.js';
// Agente de seguridad — S1 (2026-10-01).
describe('SecurityPanel', () => {
  // Por defecto sin créditos: «Revisar» hace sólo el chequeo (B8a). Las pruebas de la IA lo encienden.
  beforeEach(() => {
    vi.spyOn(CreditService, 'canMakeCall').mockResolvedValue({ allowed: false });
  });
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

  // Ignorar (2026-10-14, opción A).
  const AVISO = { severity: 'aviso' as const, kind: 'public_insert_privileged', table: 'recomendaciones', policy: 'public insert', columns: ['status'] };
  const GRAVE = { severity: 'grave' as const, kind: 'public_write', table: 'catalogo', policy: 'public edits', cmd: 'UPDATE' };

  it('lo ignorado se lista con su razón y se puede dejar de ignorar', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'securityCheck').mockResolvedValue({
      database: 'checked', checkedAt: new Date().toISOString(), findings: [],
      ignored: [{ key: 'public_insert_privileged|recomendaciones|public insert||', kind: 'public_insert_privileged', severity: 'aviso',
        table: 'recomendaciones', policy: 'public insert', path: null, columns: ['status'], reason: 'Se revisan a mano.', by: 'ai', at: '2026-10-14T00:00:00Z' }],
    });
    const unignore = vi.spyOn(platformService, 'unignoreSecurityFinding').mockResolvedValue();
    render(<SecurityPanel projectId="p" files={FILES} />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    await userEvent.click(await screen.findByText(/Ignorados \(1\)/));
    expect(screen.getByText('Se revisan a mano.')).toBeInTheDocument();
    expect(screen.getByText(/eligiendo status/)).toBeInTheDocument();   // B8a: las columnas guardadas salen en el título
    expect(screen.getByText(/Lo decidió la IA/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Dejar de ignorar/ }));
    expect(unignore).toHaveBeenCalledWith('p', 'public_insert_privileged|recomendaciones|public insert||');
  });

  // B8a (2026-11-26): revisión con IA, sugerencias que confirma una persona y «Es a propósito» a mano.
  const PII = { severity: 'grave' as const, kind: 'public_pii_read', table: 'prueba_equipo', policy: 'wyrd_public_read', columns: ['correo'] };
  const PII_KEY = 'public_pii_read|prueba_equipo|wyrd_public_read||';
  const SECRET = { severity: 'grave' as const, kind: 'client_secret', path: 'index.html', identifier: 'sk_live' };
  const now = new Date().toISOString();

  it('con créditos usa la revisión con IA; la sugerencia se confirma con un clic y guarda la nota de la IA', async () => {
    setForgeLang('es');
    vi.spyOn(CreditService, 'canMakeCall').mockResolvedValue({ allowed: true });
    const begin = vi.spyOn(platformService, 'beginIntent').mockReturnValue('i1');
    vi.spyOn(platformService, 'closeIntent').mockResolvedValue();
    const triage = vi.spyOn(platformService, 'securityTriage').mockResolvedValue({
      database: 'checked', checkedAt: now, findings: [PII], ignored: [], triage: 'ok',
      suggestions: [{ key: PII_KEY, reason: 'La página Equipo muestra el correo de cada uno.' }],
    });
    const check = vi.spyOn(platformService, 'securityCheck').mockResolvedValue({ database: 'checked', checkedAt: now, findings: [] });
    const ignore = vi.spyOn(platformService, 'ignoreSecurityFinding').mockResolvedValue();
    render(<SecurityPanel projectId="p" />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    expect(await screen.findByText(/La IA cree que esto es a propósito:/)).toBeInTheDocument();
    expect(begin).toHaveBeenCalledTimes(1);
    expect(triage).toHaveBeenCalledWith('p');
    await userEvent.click(screen.getByRole('button', { name: /Sí, es a propósito/ }));
    expect(ignore).toHaveBeenCalledWith('p', PII_KEY, 'La página Equipo muestra el correo de cada uno.');
    expect(check).toHaveBeenCalledTimes(1);   // el refresco no vuelve a llamar a la IA
    expect(triage).toHaveBeenCalledTimes(1);
  });

  it('«No, hay que arreglarlo» quita la sugerencia y el problema sigue', async () => {
    setForgeLang('es');
    vi.spyOn(CreditService, 'canMakeCall').mockResolvedValue({ allowed: true });
    vi.spyOn(platformService, 'closeIntent').mockResolvedValue();
    vi.spyOn(platformService, 'securityTriage').mockResolvedValue({
      database: 'checked', checkedAt: now, findings: [PII], ignored: [], triage: 'ok', suggestions: [{ key: PII_KEY, reason: 'x' }],
    });
    render(<SecurityPanel projectId="p" />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    await userEvent.click(await screen.findByRole('button', { name: /No, hay que arreglarlo/ }));
    expect(screen.queryByText(/La IA cree que esto es a propósito/)).toBeNull();
    expect(screen.getByText(/1 graves · 0 avisos/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Es a propósito$/ })).toBeInTheDocument();
  });

  it('«Es a propósito» a mano pide nota; una llave en el navegador no lo ofrece', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'securityCheck').mockResolvedValue({ database: 'checked', checkedAt: now, findings: [PII, SECRET] });
    const ignore = vi.spyOn(platformService, 'ignoreSecurityFinding').mockResolvedValue();
    render(<SecurityPanel projectId="p" />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    expect(await screen.findByText(/Sin créditos/)).toBeInTheDocument();
    const buttons = screen.getAllByRole('button', { name: /^Es a propósito$/ });
    expect(buttons).toHaveLength(1);   // sólo el de datos personales
    await userEvent.click(buttons[0]);
    expect(screen.getByRole('button', { name: /Guardar nota/ })).toBeDisabled();
    await userEvent.type(screen.getByRole('textbox', { name: /Es a propósito/ }), 'Mostramos los correos del equipo.');
    await userEvent.click(screen.getByRole('button', { name: /Guardar nota/ }));
    expect(ignore).toHaveBeenCalledWith('p', PII_KEY, 'Mostramos los correos del equipo.');
  });

  it('B8b: «Arreglar por el chat» sale sólo con problemas de las páginas y manda el pedido con archivo y nombre (sin valores)', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'securityCheck').mockResolvedValue({ database: 'checked', checkedAt: now, findings: [PII, { ...SECRET, path: 'prueba-equipo.html', identifier: 'PRUEBA_SECRET_KEY' }] });
    const onFix = vi.fn();
    render(<SecurityPanel projectId="p" onFixInChat={onFix} />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    await userEvent.click(await screen.findByRole('button', { name: /Arreglar por el chat/ }));
    expect(onFix).toHaveBeenCalledTimes(1);
    const msg = onFix.mock.calls[0][0] as string;
    expect(msg).toMatch(/^Arregla estos problemas de seguridad del sitio/);
    expect(msg).toMatch(/prueba-equipo\.html: tiene una clave secreta escrita en el código \(PRUEBA_SECRET_KEY\)/);
    // B8c: el permiso de la base también va, con su nombre y las columnas.
    expect(msg).toMatch(/La tabla «prueba_equipo» deja a cualquiera leer datos personales \(correo\) con el permiso «wyrd_public_read»/);
  });

  it('B8c: sin nada que el chat arregle no hay botón; lo que la IA cree a propósito (sin decidir) no va al chat', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'securityCheck').mockResolvedValue({ database: 'checked', checkedAt: now, findings: [{ severity: 'grave', kind: 'fn_no_validation', table: 'f' }] });
    const first = render(<SecurityPanel projectId="p" onFixInChat={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    await screen.findByText(/1 graves · 0 avisos/);
    expect(screen.queryByRole('button', { name: /Arreglar por el chat/ })).toBeNull();
    first.unmount();
    localStorage.clear();

    vi.spyOn(CreditService, 'canMakeCall').mockResolvedValue({ allowed: true });
    vi.spyOn(platformService, 'closeIntent').mockResolvedValue();
    vi.spyOn(platformService, 'securityTriage').mockResolvedValue({
      database: 'checked', checkedAt: now, findings: [PII], ignored: [], triage: 'ok', suggestions: [{ key: PII_KEY, reason: 'x' }],
    });
    render(<SecurityPanel projectId="p" onFixInChat={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    await screen.findByText(/La IA cree que esto es a propósito/);
    expect(screen.queryByRole('button', { name: /Arreglar por el chat/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /No, hay que arreglarlo/ }));
    expect(screen.getByRole('button', { name: /Arreglar por el chat/ })).toBeInTheDocument();
  });

  it('B8c: con un chequeo viejo (el sitio cambió después) no hay botón', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'securityCheck').mockResolvedValue({ database: 'checked', checkedAt: now, findings: [{ ...SECRET, path: 'a.html' }] });
    const first = render(<SecurityPanel projectId="p" files={FILES} onFixInChat={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    expect(await screen.findByRole('button', { name: /Arreglar por el chat/ })).toBeInTheDocument();
    first.unmount();
    render(<SecurityPanel projectId="p" files={new Map([['a.html', 'ya sin la clave']])} onFixInChat={vi.fn()} />);
    expect(screen.getByText(/antes de los últimos cambios/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Arreglar por el chat/ })).toBeNull();
  });

  it('B8c: si el chat cambió la base (archivos iguales), el chequeo guardado queda viejo y no hay botón', async () => {
    setForgeLang('es');
    vi.spyOn(platformService, 'securityCheck').mockResolvedValue({ database: 'checked', checkedAt: now, findings: [PII] });
    const first = render(<SecurityPanel projectId="p" files={FILES} onFixInChat={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    expect(await screen.findByRole('button', { name: /Arreglar por el chat/ })).toBeInTheDocument();
    first.unmount();
    markSecurityStale('p');
    render(<SecurityPanel projectId="p" files={FILES} onFixInChat={vi.fn()} />);
    expect(screen.getByText(/antes de los últimos cambios/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Arreglar por el chat/ })).toBeNull();
  });

  it('si la IA falla, lo dice y muestra los problemas sin sugerencias', async () => {
    setForgeLang('es');
    vi.spyOn(CreditService, 'canMakeCall').mockResolvedValue({ allowed: true });
    vi.spyOn(platformService, 'closeIntent').mockResolvedValue();
    vi.spyOn(platformService, 'securityTriage').mockResolvedValue({ database: 'checked', checkedAt: now, findings: [PII], ignored: [], suggestions: [], triage: 'failed' });
    render(<SecurityPanel projectId="p" />);
    await userEvent.click(screen.getByRole('button', { name: /Chequeo de seguridad/ }));
    expect(await screen.findByText(/No se pudo revisar con IA/)).toBeInTheDocument();
    expect(screen.getByText(/1 graves · 0 avisos/)).toBeInTheDocument();
  });
});
