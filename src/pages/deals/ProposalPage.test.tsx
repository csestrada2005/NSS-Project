import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getDealForProposal: vi.fn(), getProposal: vi.fn(), saveProposal: vi.fn(), sendProposalRequest: vi.fn(), draftProposalRequest: vi.fn(), fetchProposalPdf: vi.fn() }));
const dialog = vi.hoisted(() => ({ wyrdConfirm: vi.fn(async () => true) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const nav = vi.hoisted(() => vi.fn());
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('sonner', () => ({ toast }));
vi.mock('@/components/ui/wyrdDialog', () => dialog);
vi.mock('react-router-dom', () => ({ useNavigate: () => nav, useParams: () => ({ dealId: 'd1' }) }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));
vi.mock('@/components/brand/NebuLoader', () => ({ default: () => null }));

import ProposalPage from './ProposalPage';

const deal = (o: object = {}) => ({ id: 'd1', user_id: 'v1', title: 'Lead Omar', stage: 'proposal', contacts: { name: 'Omar', email: 'omar@oribela.com', company: 'Oribela', project_summary: null }, ...o });
const row = (o: object = {}) => ({
  deal_id: 'd1', transcript: 'llamada', client_contact: 'Omar', client_company: 'Oribela', client_email: 'omar@oribela.com', promo_monthly: 37000, list_monthly: 45500, valid_days: 5,
  components: { web: true, sistema: true, anuncios: true, mejoras: true, capacitacion: true }, diagnosis_said: '', diagnosis_analysis: '', ads_plan: '', agency_note: '',
  sent_at: null, sent_to: null, valid_until: null, won_scheme: null, won_price: null, won_total: null, ...o,
});

beforeEach(() => {
  vi.clearAllMocks();
  svc.getDealForProposal.mockResolvedValue(deal());
  svc.getProposal.mockResolvedValue({ ok: true, row: null });
  svc.saveProposal.mockResolvedValue(true);
  svc.draftProposalRequest.mockResolvedValue({ ok: true, draft: { diagnosis_said: 'Tu página no vende', diagnosis_analysis: 'La página es el cuello de botella', ads_plan: '', agency_note: 'Puedes mantener a tu agencia.' } });
  dialog.wyrdConfirm.mockResolvedValue(true);
  svc.fetchProposalPdf.mockResolvedValue({ ok: true, blob: new Blob(['%PDF'], { type: 'application/pdf' }) });
  svc.sendProposalRequest.mockResolvedValue({ ok: true, sent_to: 'omar@oribela.com', sent_at: '2026-11-03T10:00:00Z', valid_until: '2026-11-10' });
});

const ready = async () => { render(<ProposalPage />); await screen.findByText(/Propuesta · Lead Omar/); };

describe('ProposalPage', () => {
  it('propuesta nueva: se prellena con el lead (empresa, contacto, correo) y los precios del Plan NEBU con su tabla', async () => {
    await ready();
    expect((screen.getByLabelText('Empresa') as HTMLInputElement).value).toBe('Oribela');
    expect((screen.getByLabelText('Correo del cliente') as HTMLInputElement).value).toBe('omar@oribela.com');
    expect((screen.getByLabelText('Mensualidad promo (MXN + IVA)') as HTMLInputElement).value).toBe('25000');
    for (const v of ['3 × $25,000', '2 × $37,500', '$60,000', '3 × $30,000', '2 × $45,000', '$72,000', '$15,000', '$18,000']) expect(screen.getByText(v)).toBeTruthy();
  });

  it('al cambiar las dos mensualidades la tabla se recalcula (las cifras de Oribela)', async () => {
    svc.getProposal.mockResolvedValue({ ok: true, row: row() });
    await ready();
    for (const v of ['3 × $37,000', '2 × $55,500', '$88,800', '$22,200', '3 × $45,500', '2 × $68,250', '$109,200', '$27,300']) expect(screen.getByText(v)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Mensualidad promo (MXN + IVA)'), { target: { value: '40000' } });
    expect(screen.getByText('$96,000')).toBeTruthy();
  });

  it('un precio inválido: avisa, no guarda y no deja enviar', async () => {
    await ready();
    fireEvent.change(screen.getByLabelText('Mensualidad promo (MXN + IVA)'), { target: { value: '0' } });
    expect((screen.getByText('Enviar propuesta') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText('Guardar borrador'));
    expect(toast.error).toHaveBeenCalledWith('Los precios deben ser números mayores que cero.');
    expect(svc.saveProposal).not.toHaveBeenCalled();
  });

  it('guardar manda TODO como números y con las piezas que desmarcaste', async () => {
    await ready();
    fireEvent.click(screen.getByLabelText('Anuncios'));
    fireEvent.change(screen.getByLabelText('Lo que nos platicaste (un punto por línea)'), { target: { value: 'Tu página no vende' } });
    fireEvent.click(screen.getByText('Guardar borrador'));
    await waitFor(() => expect(svc.saveProposal).toHaveBeenCalled());
    const [id, f] = svc.saveProposal.mock.calls[0];
    expect(id).toBe('d1');
    expect(f).toMatchObject({ client_company: 'Oribela', promo_monthly: 25000, list_monthly: 30000, valid_days: 5, diagnosis_said: 'Tu página no vende' });
    expect(f.components).toMatchObject({ anuncios: false, web: true });
    expect(toast.success).toHaveBeenCalledWith('Propuesta guardada.');
  });

  it('enviar: primero guarda, luego pide el envío al servidor y avisa que pasó a Negociación', async () => {
    await ready();
    fireEvent.click(screen.getByText('Enviar propuesta'));
    await waitFor(() => expect(svc.sendProposalRequest).toHaveBeenCalledWith('d1'));
    expect(svc.saveProposal.mock.invocationCallOrder[0]).toBeLessThan(svc.sendProposalRequest.mock.invocationCallOrder[0]);
    expect(toast.success).toHaveBeenCalledWith('Propuesta enviada. El deal pasó a Negociación.');
  });

  it('si el servidor no puede enviar, muestra SU mensaje y no dice que pasó a Negociación', async () => {
    svc.sendProposalRequest.mockResolvedValue({ ok: false, error: 'MAIL_FAILED', message: 'No se pudo enviar el correo. La propuesta sigue guardada; intenta de nuevo.' });
    await ready();
    fireEvent.click(screen.getByText('Enviar propuesta'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('No se pudo enviar el correo. La propuesta sigue guardada; intenta de nuevo.'));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('si no se puede guardar, NO intenta enviar', async () => {
    svc.saveProposal.mockResolvedValue(false);
    await ready();
    fireEvent.click(screen.getByText('Enviar propuesta'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('No se pudo guardar. Intenta de nuevo.'));
    expect(svc.sendProposalRequest).not.toHaveBeenCalled();
  });

  it('ya enviada: dice a quién y hasta cuándo, y el botón pasa a «Enviar otra vez»', async () => {
    svc.getProposal.mockResolvedValue({ ok: true, row: row({ sent_at: '2026-10-21T10:00:00Z', sent_to: 'omar@oribela.com', valid_until: '2026-10-28' }) });
    svc.getDealForProposal.mockResolvedValue(deal({ stage: 'negotiation' }));
    await ready();
    expect(screen.getByText(/Enviada a/).textContent).toContain('omar@oribela.com');
    expect(screen.getByText(/vigente hasta/).textContent).toContain('28 de octubre de 2026');
    expect(screen.getByText('Enviar otra vez')).toBeTruthy();
  });

  it('deal cerrado: solo lectura, sin botones', async () => {
    svc.getDealForProposal.mockResolvedValue(deal({ stage: 'closed_won' }));
    svc.getProposal.mockResolvedValue({ ok: true, row: row() });
    await ready();
    expect(screen.getByText(/ya está cerrado/)).toBeTruthy();
    expect(screen.queryByText('Enviar propuesta')).toBeNull();
    expect(screen.queryByText('Guardar borrador')).toBeNull();
    expect((screen.getByLabelText('Empresa') as HTMLInputElement).disabled).toBe(true);
  });

  it('deal que no existe o que no se pudo leer lo dice', async () => {
    svc.getDealForProposal.mockResolvedValue(null);
    const { unmount } = render(<ProposalPage />);
    expect(await screen.findByText('No se encontró ese deal.')).toBeTruthy();
    unmount();
    svc.getDealForProposal.mockResolvedValue(deal());
    svc.getProposal.mockResolvedValue({ ok: false });
    render(<ProposalPage />);
    expect(await screen.findByText('No se pudo cargar la propuesta.')).toBeTruthy();
  });
});

describe('ProposalPage · redactar con IA', () => {
  const said = () => screen.getByLabelText('Lo que nos platicaste (un punto por línea)') as HTMLTextAreaElement;

  it('guarda primero (la IA lee el transcript GUARDADO), pide el borrador y llena las cuatro cajas SIN guardarlas ni enviarlas', async () => {
    svc.getProposal.mockResolvedValue({ ok: true, row: row() });
    await ready();
    fireEvent.click(screen.getByText('Redactar con IA'));
    await waitFor(() => expect(said().value).toBe('Tu página no vende'));
    expect(svc.saveProposal.mock.invocationCallOrder[0]).toBeLessThan(svc.draftProposalRequest.mock.invocationCallOrder[0]);
    expect((screen.getByLabelText('Lo que analizamos (un punto por línea)') as HTMLTextAreaElement).value).toBe('La página es el cuello de botella');
    expect((screen.getByLabelText('Su agencia actual (opcional)') as HTMLTextAreaElement).value).toBe('Puedes mantener a tu agencia.');
    expect(svc.saveProposal).toHaveBeenCalledTimes(1);          // el borrador NO se guardó solo
    expect(svc.sendProposalRequest).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Borrador listo. Léelo y corrígelo antes de enviar.');
  });

  it('sin transcript avisa y NO llama a la IA', async () => {
    await ready();
    fireEvent.click(screen.getByText('Redactar con IA'));
    expect(toast.error).toHaveBeenCalledWith('Primero pega el transcript de la llamada o tus notas.');
    expect(svc.draftProposalRequest).not.toHaveBeenCalled();
  });

  it('si ya hay texto escrito pide confirmar antes de reemplazarlo; si dices que no, no pasa nada', async () => {
    svc.getProposal.mockResolvedValue({ ok: true, row: row({ diagnosis_said: 'Lo escribí yo' }) });
    dialog.wyrdConfirm.mockResolvedValue(false);
    await ready();
    fireEvent.click(screen.getByText('Redactar con IA'));
    await waitFor(() => expect(dialog.wyrdConfirm).toHaveBeenCalled());
    expect(svc.draftProposalRequest).not.toHaveBeenCalled();
    expect(said().value).toBe('Lo escribí yo');
    dialog.wyrdConfirm.mockResolvedValue(true);
    fireEvent.click(screen.getByText('Redactar con IA'));
    await waitFor(() => expect(said().value).toBe('Tu página no vende'));
  });

  it('si la IA falla muestra su mensaje y NO toca lo escrito', async () => {
    svc.getProposal.mockResolvedValue({ ok: true, row: row({ diagnosis_said: 'Lo escribí yo' }) });
    svc.draftProposalRequest.mockResolvedValue({ ok: false, error: 'AI_FAILED', message: 'La IA no respondió. Intenta de nuevo en un momento.' });
    await ready();
    fireEvent.click(screen.getByText('Redactar con IA'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('La IA no respondió. Intenta de nuevo en un momento.'));
    expect(said().value).toBe('Lo escribí yo');
  });

  it('un deal cerrado no ofrece la IA', async () => {
    svc.getDealForProposal.mockResolvedValue(deal({ stage: 'closed_won' }));
    svc.getProposal.mockResolvedValue({ ok: true, row: row() });
    await ready();
    expect(screen.queryByText('Redactar con IA')).toBeNull();
  });
});

describe('ProposalPage · ver PDF', () => {
  const tab = { location: { href: '' }, close: vi.fn() };
  beforeEach(() => {
    tab.location.href = ''; tab.close.mockClear();
    window.open = vi.fn(() => tab as unknown as Window);
    URL.createObjectURL = vi.fn(() => 'blob:pdf-1');
  });

  it('abre la pestaña en el clic, guarda primero (el servidor lee lo GUARDADO), pide el PDF y se lo pone a la pestaña', async () => {
    await ready();
    fireEvent.click(screen.getByText('Ver PDF'));
    await waitFor(() => expect(tab.location.href).toBe('blob:pdf-1'));
    expect(window.open).toHaveBeenCalledTimes(1);
    expect(svc.saveProposal.mock.invocationCallOrder[0]).toBeLessThan(svc.fetchProposalPdf.mock.invocationCallOrder[0]);
    expect(svc.fetchProposalPdf).toHaveBeenCalledWith('d1');
    expect(svc.sendProposalRequest).not.toHaveBeenCalled();
  });

  it('si el servidor no puede armarlo, cierra la pestaña vacía y muestra su mensaje', async () => {
    svc.fetchProposalPdf.mockResolvedValue({ ok: false, message: 'No se pudo armar el PDF.' });
    await ready();
    fireEvent.click(screen.getByText('Ver PDF'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('No se pudo armar el PDF.'));
    expect(tab.close).toHaveBeenCalled();
  });

  it('si el navegador bloquea la ventana, lo dice con claridad', async () => {
    window.open = vi.fn(() => null);
    await ready();
    fireEvent.click(screen.getByText('Ver PDF'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('bloqueó la ventana del PDF')));
  });

  it('si no se puede guardar no pide el PDF y cierra la pestaña', async () => {
    svc.saveProposal.mockResolvedValue(false);
    await ready();
    fireEvent.click(screen.getByText('Ver PDF'));
    await waitFor(() => expect(tab.close).toHaveBeenCalled());
    expect(svc.fetchProposalPdf).not.toHaveBeenCalled();
  });

  it('un deal cerrado también puede ver el PDF, sin guardar nada', async () => {
    svc.getDealForProposal.mockResolvedValue(deal({ stage: 'closed_won' }));
    svc.getProposal.mockResolvedValue({ ok: true, row: row() });
    await ready();
    fireEvent.click(screen.getByText('Ver PDF'));
    await waitFor(() => expect(tab.location.href).toBe('blob:pdf-1'));
    expect(svc.saveProposal).not.toHaveBeenCalled();
  });
});
