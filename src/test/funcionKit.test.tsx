import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import fs from 'node:fs';
import path from 'node:path';
import { KIT_PIECES } from '../services/kits/catalog.js';

// 6E · E-A: las piezas de «funcion» se prueban TAL COMO las copia Wyrd: se escribe su código del catálogo en una carpeta de pruebas y se importa.
const DIR = path.resolve(__dirname, '.generated-kits');
type Mod = Record<string, any>;
const mods: Record<string, Mod> = {};

beforeAll(async () => {
  // jsdom no trae matchMedia (lo usa «movimiento reducido»).
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  for (const p of KIT_PIECES.filter((x) => x.kit === 'funcion' || x.id === 'firma/usePrefersReducedMotion')) {
    const file = path.join(DIR, p.path.replace(/^src\/kits\//, ''));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, p.content);
  }
  for (const name of ['LeadForm', 'ChoiceChips', 'PreselectLink', 'StickyCta', 'useUtm']) {
    const rel = `./.generated-kits/funcion/${name}.${name === 'useUtm' ? 'ts' : 'tsx'}`;
    mods[name] = await import(/* @vite-ignore */ rel);
  }
});

afterEach(() => { cleanup(); window.sessionStorage.clear(); window.history.replaceState({}, '', '/'); });

const INTERESTS = ['Salud', 'Ahorro y retiro', 'Auto'];
const fill = async (opts: { wa?: string; mail?: string } = {}) => {
  await userEvent.type(screen.getByLabelText(/^Nombre/), 'Ana');
  if (opts.wa) await userEvent.type(screen.getByLabelText(/^WhatsApp/), opts.wa);
  if (opts.mail) await userEvent.type(screen.getByLabelText(/^Correo/), opts.mail);
};

describe('funcion/ChoiceChips', () => {
  it('es un radiogroup: una sola opción activa y las flechas la mueven (con vuelta)', async () => {
    const onChange = vi.fn();
    const { ChoiceChips } = mods.ChoiceChips;
    render(<ChoiceChips legend="Me interesa" options={INTERESTS} value="Salud" onChange={onChange} />);
    expect(screen.getByRole('radiogroup', { name: 'Me interesa' })).toBeTruthy();
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
    radios[0].focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenLastCalledWith('Ahorro y retiro');
    radios[0].focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(onChange).toHaveBeenLastCalledWith('Auto'); // desde la primera, con vuelta
  });
});

describe('funcion/LeadForm', () => {
  it('por defecto: WhatsApp obligatorio y correo opcional; el interés se elige con chips (no hay <select>)', async () => {
    const { LeadForm } = mods.LeadForm;
    const { container } = render(<LeadForm interests={INTERESTS} onSubmit={async () => {}} />);
    expect(container.querySelector('select')).toBeNull();
    expect(screen.getByLabelText(/^Correo/).closest('div')!.textContent).toContain('(opcional)');
    expect(screen.getByLabelText(/^WhatsApp/).closest('div')!.textContent).not.toContain('(opcional)');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(screen.getByText('Elige una opción.')).toBeTruthy();
    expect(screen.getAllByText('Este dato es obligatorio.').length).toBe(2); // nombre y WhatsApp, no el correo
  });

  it('lo que es obligatorio lo dice la ficha: «ambos» pide también el correo; «correo» pide el correo y no el WhatsApp', async () => {
    const { LeadForm } = mods.LeadForm;
    const { rerender } = render(<LeadForm interests={INTERESTS} need="ambos" onSubmit={async () => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(screen.getAllByText('Este dato es obligatorio.').length).toBe(3);
    rerender(<LeadForm interests={INTERESTS} need="correo" onSubmit={async () => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(screen.getByLabelText(/^WhatsApp/).closest('div')!.textContent).toContain('(opcional)');
  });

  it('envía los valores con las UTMs de la visita y el correo vacío si no lo dio', async () => {
    window.history.replaceState({}, '', '/?utm_source=instagram&utm_campaign=demo');
    const onSubmit = vi.fn(async () => {});
    const { LeadForm } = mods.LeadForm;
    render(<LeadForm interests={INTERESTS} onSubmit={onSubmit} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Auto' }));
    await fill({ wa: '+52 222 123 4567' });
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      interes: 'Auto', nombre: 'Ana', whatsapp: '+52 222 123 4567', correo: '', utm_source: 'instagram', utm_campaign: 'demo', utm_medium: '',
    });
    expect(await screen.findByRole('status')).toBeTruthy(); // estado de enviado
  });

  it('si el envío falla muestra el error y deja reintentar; el WhatsApp y el correo se validan', async () => {
    const onSubmit = vi.fn(async () => { throw new Error('x'); });
    const { LeadForm } = mods.LeadForm;
    render(<LeadForm interests={INTERESTS} onSubmit={onSubmit} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Salud' }));
    await fill({ wa: '12', mail: 'no-es-correo' });
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(screen.getByText('Escribe un número de WhatsApp válido.')).toBeTruthy();
    expect(screen.getByText('Escribe un correo válido.')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
    await userEvent.clear(screen.getByLabelText(/^WhatsApp/));
    await userEvent.type(screen.getByLabelText(/^WhatsApp/), '2221234567');
    await userEvent.clear(screen.getByLabelText(/^Correo/));
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(await screen.findByText('No pudimos enviarlo. Intenta de nuevo.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Enviar' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('la línea de consentimiento enlaza el aviso de privacidad cuando hay; los campos son de 16 px o más (text-base)', () => {
    const { LeadForm } = mods.LeadForm;
    render(<LeadForm interests={INTERESTS} onSubmit={async () => {}} privacyUrl="https://x.test/aviso.pdf" />);
    expect(screen.getByRole('link', { name: 'aviso de privacidad' }).getAttribute('href')).toBe('https://x.test/aviso.pdf');
    for (const el of [screen.getByLabelText(/^Nombre/), screen.getByLabelText(/^WhatsApp/), screen.getByLabelText(/^Correo/)]) expect(el.className).toContain('text-base');
  });
});

describe('funcion/PreselectLink + LeadForm', () => {
  it('«Hablemos de tu salud» marca Salud y pone el foco en el nombre', async () => {
    const { LeadForm } = mods.LeadForm;
    const { PreselectLink } = mods.PreselectLink;
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    render(<><PreselectLink interest="Salud">Hablemos de tu salud</PreselectLink><LeadForm interests={INTERESTS} onSubmit={async () => {}} /></>);
    await userEvent.click(screen.getByText('Hablemos de tu salud'));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Salud' }).getAttribute('aria-checked')).toBe('true'));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(/^Nombre/)));
  });

  it('una opción que no está en el formulario se ignora', async () => {
    const { LeadForm } = mods.LeadForm;
    window.sessionStorage.setItem('wyrd_preselect', 'Otra cosa');
    render(<LeadForm interests={INTERESTS} onSubmit={async () => {}} />);
    expect(screen.getAllByRole('radio').every((r) => r.getAttribute('aria-checked') === 'false')).toBe(true);
  });
});

describe('funcion/StickyCta', () => {
  it('solo en celular (md:hidden); escondido al inicio y visible tras pasar la primera pantalla', async () => {
    const { StickyCta } = mods.StickyCta;
    const { container } = render(<StickyCta href="#contacto">Cuéntanos</StickyCta>);
    const box = container.firstElementChild as HTMLElement;
    expect(box.className).toContain('md:hidden');
    expect(box.getAttribute('aria-hidden')).toBe('true');
    Object.defineProperty(window, 'scrollY', { value: 2000, configurable: true });
    fireEvent.scroll(window);
    await waitFor(() => expect(box.getAttribute('aria-hidden')).toBe('false'));
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
  });
});
