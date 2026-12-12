import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const svc = vi.hoisted(() => ({ getWonDealsForClients: vi.fn(), createDirectClient: vi.fn() }));
const admin = vi.hoisted(() => ({ inviteClient: vi.fn(), removePartner: vi.fn() }));
const confirm = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/services/data/supabaseData', () => svc);
vi.mock('@/services/AdminService', () => ({ AdminService: admin }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/components/ui/wyrdDialog', () => ({ wyrdConfirm: confirm }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ lang: 'es' }) }));

import ClientsPage from './ClientsPage';

const deal = (o: object) => ({ id: 'd1', title: 'Sitio Luna', contact_name: 'Lucía', contact_email: 'lucia@luna.com', company: 'Luna SA', client_profile_id: null, client_email: null, client_name: null, partners: [], ...o });

beforeEach(() => {
  vi.clearAllMocks();
  svc.getWonDealsForClients.mockResolvedValue([deal({}), deal({ id: 'd2', title: 'Panadería', client_profile_id: 'c9', client_email: 'beto@pan.com', client_name: 'Beto' })]);
  admin.inviteClient.mockResolvedValue(undefined);
  svc.createDirectClient.mockResolvedValue('ok');
});

describe('ClientsPage', () => {
  it('socio: «Agregar otra persona» solo con cliente; manda partner con correo vacío al empezar; quitar pide confirmación', async () => {
    svc.getWonDealsForClients.mockResolvedValue([deal({}), deal({ id: 'd2', title: 'Panadería', client_profile_id: 'c9', client_email: 'beto@pan.com', partners: [{ id: 'p1', email: 'socia@pan.com', full_name: null }] })]);
    admin.removePartner.mockResolvedValue(undefined);
    render(<ClientsPage />);
    expect(await screen.findByText(/socia@pan\.com/)).toBeTruthy();
    expect(screen.getAllByText('Agregar otra persona')).toHaveLength(1);        // el deal sin cliente no lo ofrece
    fireEvent.click(screen.getByText('Agregar otra persona'));
    const mail = screen.getByLabelText('Correo de la otra persona Panadería') as HTMLInputElement;
    expect(mail.value).toBe('');
    fireEvent.change(mail, { target: { value: 'socio@pan.com' } });
    fireEvent.click(screen.getByText('Enviar invitación'));
    await waitFor(() => expect(admin.inviteClient).toHaveBeenCalledWith({ email: 'socio@pan.com', fullName: '', dealId: 'd2', partner: true }));
    confirm.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByLabelText('Quitar socia@pan.com'));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(admin.removePartner).not.toHaveBeenCalled();
    confirm.mockResolvedValueOnce(true);
    fireEvent.click(screen.getByLabelText('Quitar socia@pan.com'));
    await waitFor(() => expect(admin.removePartner).toHaveBeenCalledWith('d2', 'p1'));
  });

  it('lista los deals ganados: sin cliente avisa, con cliente muestra su correo', async () => {
    render(<ClientsPage />);
    expect(await screen.findByText('Sitio Luna')).toBeTruthy();
    expect(screen.getByText('Sin panel')).toBeTruthy();
    expect(screen.getByText(/beto@pan\.com/)).toBeTruthy();
  });

  it('invitar: sugiere el correo del contacto y manda la invitación al DEAL, no a un proyecto', async () => {
    render(<ClientsPage />);
    fireEvent.click(await screen.findByText('Invitar cliente'));
    const mail = screen.getByLabelText('Correo del cliente Sitio Luna') as HTMLInputElement;
    expect(mail.value).toBe('lucia@luna.com');
    fireEvent.change(mail, { target: { value: 'otra@luna.com' } });
    fireEvent.click(screen.getByText('Enviar invitación'));
    await waitFor(() => expect(admin.inviteClient).toHaveBeenCalledWith({ email: 'otra@luna.com', fullName: 'Lucía', dealId: 'd1' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Invitación enviada.'));
    expect(svc.getWonDealsForClients).toHaveBeenCalledTimes(2);
  });

  it('un correo inválido no se manda', async () => {
    render(<ClientsPage />);
    fireEvent.click(await screen.findByText('Invitar cliente'));
    fireEvent.change(screen.getByLabelText('Correo del cliente Sitio Luna'), { target: { value: 'nope' } });
    fireEvent.click(screen.getByText('Enviar invitación'));
    expect(toast.error).toHaveBeenCalledWith('Escribe un correo válido.');
    expect(admin.inviteClient).not.toHaveBeenCalled();
  });

  it('con cliente ya ligado: «Reenviar acceso» va a SU correo y no deja cambiarlo; si el servidor rechaza, muestra su mensaje', async () => {
    admin.inviteClient.mockRejectedValue(new Error('Project already has a different client'));
    render(<ClientsPage />);
    fireEvent.click(await screen.findByText('Reenviar acceso'));
    const mail = screen.getByLabelText('Correo del cliente Panadería') as HTMLInputElement;
    expect(mail.value).toBe('beto@pan.com');
    expect(mail.disabled).toBe(true);
    fireEvent.click(screen.getByText('Reenviar acceso'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Project already has a different client'));
  });

  it('sin deals ganados lo explica; si falla la carga lo dice', async () => {
    svc.getWonDealsForClients.mockResolvedValue([]);
    const { unmount } = render(<ClientsPage />);
    expect(await screen.findByText(/Aún no hay deals ganados/)).toBeTruthy();
    unmount();
    (globalThis as { __clearDataCache?: () => void }).__clearDataCache?.();
    svc.getWonDealsForClients.mockResolvedValue(null);
    render(<ClientsPage />);
    expect(await screen.findByText('No se pudieron cargar los clientes.')).toBeTruthy();
  });

  it('alta rápida (M1): crea el cliente con lo que se escribió y recarga la lista', async () => {
    render(<ClientsPage />);
    fireEvent.click(await screen.findByText('Nuevo cliente'));
    fireEvent.change(screen.getByLabelText('Nombre o proyecto'), { target: { value: 'Mamá' } });
    fireEvent.change(screen.getByLabelText('Qué quiere'), { target: { value: 'sitio de recetas' } });
    fireEvent.click(screen.getByText('Crear cliente'));
    await waitFor(() => expect(svc.createDirectClient).toHaveBeenCalledWith({ name: 'Mamá', wants: 'sitio de recetas', phone: '', otherServices: '', otherQuoted: null, otherMonthly: null }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Cliente creado. Su grupo de proyecto ya existe.'));
    expect(svc.getWonDealsForClients).toHaveBeenCalledTimes(2);
  });

  it('alta rápida sin nombre (M4) no crea nada; si la base falla (M5) lo dice', async () => {
    render(<ClientsPage />);
    fireEvent.click(await screen.findByText('Nuevo cliente'));
    fireEvent.click(screen.getByText('Crear cliente'));
    expect(toast.error).toHaveBeenCalledWith('Escribe un nombre.');
    expect(svc.createDirectClient).not.toHaveBeenCalled();
    svc.createDirectClient.mockResolvedValue('error');
    fireEvent.change(screen.getByLabelText('Nombre o proyecto'), { target: { value: 'X' } });
    fireEvent.click(screen.getByText('Crear cliente'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('No se pudo crear el cliente.'));
  });

  it('otros servicios: los montos solo aparecen al escribir el servicio y viajan aparte', async () => {
    render(<ClientsPage />);
    fireEvent.click(await screen.findByText('Nuevo cliente'));
    expect(screen.queryByLabelText('Nebu se queda al mes ($)')).toBeNull();
    fireEvent.change(screen.getByLabelText('Nombre o proyecto'), { target: { value: 'Marca Z' } });
    fireEvent.change(screen.getByLabelText('Otros servicios (algo más que página, sistema y ads)'), { target: { value: 'Branding' } });
    fireEvent.change(screen.getByLabelText('Cotizado al cliente ($)'), { target: { value: '30000' } });
    fireEvent.change(screen.getByLabelText('Nebu se queda al mes ($)'), { target: { value: '10000' } });
    fireEvent.click(screen.getByText('Crear cliente'));
    await waitFor(() => expect(svc.createDirectClient).toHaveBeenCalledWith({ name: 'Marca Z', wants: '', phone: '', otherServices: 'Branding', otherQuoted: 30000, otherMonthly: 10000 }));
  });
});
