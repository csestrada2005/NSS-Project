/**
 * Kit «funcion» (6E · E-A, 2026-10-31): lo que convierte a un visitante en lead ya no depende de que la IA se acuerde.
 * Cinco piezas hechas y probadas, igual que los kits `firma` y `whatsapp`; la IA solo las acomoda.
 *
 *  - LeadForm: el formulario completo. Chips de interés, nombre, contacto y mensaje opcional; qué contacto es obligatorio lo dice la ficha
 *    (por defecto WhatsApp obligatorio y correo opcional); texto de 16 px o más, errores accesibles, estados de enviado y error, línea de
 *    consentimiento con el aviso de privacidad. NO trae cliente de base de datos (regla del kit): recibe `onSubmit` del sitio.
 *  - ChoiceChips: el interés como botones tocables (radiogroup, teclado), no <select>.
 *  - useUtm: de qué campaña viene el visitante (utm_* y referrer) en sessionStorage; LeadForm los manda solos.
 *  - PreselectLink: botón de sección que baja al formulario, marca el chip y pone el foco en el nombre.
 *  - StickyCta: botón fijo abajo, solo en celular; aparece al pasar la primera pantalla y se esconde al llegar al formulario.
 * Código en cadenas sin backticks ni `${`: las reglas del kit (sin fetch, sin supabase, sin scripts externos, reducir movimiento) las vigila
 * server/kitCatalogSafety.test.js.
 */

const USE_UTM = String.raw`import { useEffect, useState } from 'react';

export interface UtmData {
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  utm_content: string;
  referrer: string;
}

const KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'] as const;
const STORE = 'wyrd_utm';
const MAX = 120;
const EMPTY: UtmData = { utm_source: '', utm_medium: '', utm_campaign: '', utm_content: '', referrer: '' };

function read(): UtmData {
  const out: UtmData = { ...EMPTY };
  if (typeof window === 'undefined') return out;
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(STORE) ?? '{}');
    for (const k of [...KEYS, 'referrer'] as const) if (typeof saved?.[k] === 'string') out[k] = saved[k].slice(0, MAX * 2);
  } catch { /* sin almacenamiento: solo vale esta visita */ }
  try {
    const params = new URLSearchParams(window.location.search);
    for (const k of KEYS) {
      const v = params.get(k);
      if (v) out[k] = v.slice(0, MAX);
    }
    if (!out.referrer && document.referrer) {
      try {
        if (new URL(document.referrer).origin !== window.location.origin) out.referrer = document.referrer.slice(0, MAX * 2);
      } catch { /* referrer ilegible: se ignora */ }
    }
    window.sessionStorage.setItem(STORE, JSON.stringify(out));
  } catch { /* sin almacenamiento */ }
  return out;
}

/** La campaña de origen del visitante: se lee una vez por visita y se recuerda aunque cambie de página. */
export function useUtm(): UtmData {
  const [data, setData] = useState<UtmData>(read);
  useEffect(() => { setData(read()); }, []);
  return data;
}

export default useUtm;
`;

const CHOICE_CHIPS = String.raw`import { useRef, type ComponentPropsWithoutRef, type KeyboardEvent } from 'react';

interface ChoiceChipsProps extends Omit<ComponentPropsWithoutRef<'div'>, 'onChange' | 'role' | 'children'> {
  /** Pregunta que lee un lector de pantalla ("Me interesa"). */
  legend: string;
  options: string[];
  value: string;
  onChange: (value: string) => void;
  /** Id del mensaje de error (aria-describedby del grupo). */
  describedBy?: string;
  invalid?: boolean;
}

/** Opciones como botones tocables (un grupo de radio): se elige una, se navega con las flechas. */
export function ChoiceChips({ legend, options, value, onChange, describedBy, invalid = false, className = '', ...rest }: ChoiceChipsProps) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (from: number, delta: number) => {
    const next = (from + delta + options.length) % options.length;
    onChange(options[next]);
    refs.current[next]?.focus();
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); move(i, 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); move(i, -1); }
    else if (e.key === 'Home') { e.preventDefault(); move(0, 0); }
    else if (e.key === 'End') { e.preventDefault(); move(options.length - 1, 0); }
  };
  const selectedIndex = options.indexOf(value);
  return (
    <div role="radiogroup" aria-label={legend} aria-invalid={invalid || undefined} aria-describedby={describedBy} className={'flex flex-wrap gap-2 ' + className} {...rest}>
      {options.map((option, i) => {
        const active = option === value;
        return (
          <button
            key={option}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active || (selectedIndex < 0 && i === 0) ? 0 : -1}
            onClick={() => onChange(option)}
            onKeyDown={(e) => onKey(e, i)}
            className={'min-h-[44px] rounded-full border px-4 text-base transition-colors ' + (active
              ? 'border-[hsl(var(--brand-accent))] bg-[hsl(var(--brand-accent))] text-[hsl(var(--brand-on-accent,var(--brand-bg)))] font-semibold'
              : 'border-[hsl(var(--brand-fg)/0.3)] bg-transparent text-[hsl(var(--brand-fg))] hover:border-[hsl(var(--brand-accent))]')}
          >
            {option}
          </button>
        );
      })}
    </div>
  );
}

export default ChoiceChips;
`;

const PRESELECT_LINK = String.raw`import type { ComponentPropsWithoutRef, MouseEvent } from 'react';
import { usePrefersReducedMotion } from '../firma/usePrefersReducedMotion';

interface PreselectLinkProps extends Omit<ComponentPropsWithoutRef<'a'>, 'href' | 'onClick'> {
  /** La opción del formulario que queda marcada (debe ser una de las opciones del LeadForm). */
  interest: string;
  /** Id de la sección del formulario. Default 'contacto'. */
  target?: string;
}

/** Un botón de sección que lleva al formulario con el interés ya marcado ("Hablemos de tu salud" marca Salud). */
export function PreselectLink({ interest, target = 'contacto', children, className = '', ...rest }: PreselectLinkProps) {
  const reduced = usePrefersReducedMotion();
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    try { window.sessionStorage.setItem('wyrd_preselect', interest); } catch { /* sin almacenamiento */ }
    const el = document.getElementById(target);
    if (el) el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    window.dispatchEvent(new CustomEvent('wyrd:preselect', { detail: { interest } }));
  };
  return (
    <a href={'#' + target} onClick={go} className={className} {...rest}>
      {children}
    </a>
  );
}

export default PreselectLink;
`;

const STICKY_CTA = String.raw`import { useEffect, useState, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { usePrefersReducedMotion } from '../firma/usePrefersReducedMotion';

interface StickyCtaProps extends Omit<ComponentPropsWithoutRef<'div'>, 'children' | 'className'> {
  /** A dónde lleva: '#contacto', un enlace de WhatsApp o una página. */
  href: string;
  children: ReactNode;
  /** Id del formulario o de la sección de contacto: al llegar a ella el botón se esconde. Default 'contacto'. */
  formId?: string;
  className?: string;
}

/** Botón fijo abajo, solo en celular. Aparece al pasar la primera pantalla y se esconde al llegar al formulario. */
export function StickyCta({ href, children, formId = 'contacto', className = '', ...rest }: StickyCtaProps) {
  const reduced = usePrefersReducedMotion();
  const [pastHero, setPastHero] = useState(false);
  const [atForm, setAtForm] = useState(false);

  useEffect(() => {
    const onScroll = () => setPastHero(window.scrollY > window.innerHeight * 0.8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const el = document.getElementById(formId);
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => setAtForm(entry.isIntersecting), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, [formId]);

  const visible = pastHero && !atForm;
  return (
    <div
      aria-hidden={!visible}
      className={'fixed inset-x-0 bottom-0 z-40 px-4 pt-3 md:hidden ' + (reduced ? '' : 'transition-transform duration-200 ') + (visible ? 'translate-y-0' : 'translate-y-full pointer-events-none')}
      {...rest}
      style={{ ...rest.style, paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
    >
      <a
        href={href}
        tabIndex={visible ? 0 : -1}
        className={'flex min-h-[48px] w-full items-center justify-center rounded-[var(--radius-button,0.5rem)] bg-[hsl(var(--brand-primary))] px-5 text-base font-semibold text-[hsl(var(--brand-on-primary))] shadow-lg ' + className}
      >
        {children}
      </a>
    </div>
  );
}

export default StickyCta;
`;

const LEAD_FORM = String.raw`import { useEffect, useRef, useState, type ComponentPropsWithoutRef, type FormEvent } from 'react';
import { ChoiceChips } from './ChoiceChips';
import { useUtm, type UtmData } from './useUtm';

export interface LeadValues extends UtmData {
  nombre: string;
  whatsapp: string;
  correo: string;
  interes: string;
  mensaje: string;
}

type Need = 'whatsapp' | 'correo' | 'ambos' | 'alguno';

interface LeadFormTexts {
  interest: string;
  name: string;
  whatsapp: string;
  email: string;
  optional: string;
  message: string;
  submit: string;
  sending: string;
  success: string;
  error: string;
  consent: string;
  privacy: string;
  required: string;
  badWhatsapp: string;
  badEmail: string;
  atLeastOne: string;
  pickInterest: string;
}

const TEXTS: Record<'es' | 'en', LeadFormTexts> = {
  es: {
    interest: 'Me interesa', name: 'Nombre', whatsapp: 'WhatsApp', email: 'Correo', optional: '(opcional)', message: 'Mensaje',
    submit: 'Enviar', sending: 'Enviando…', success: 'Gracias, recibimos tu mensaje.', error: 'No pudimos enviarlo. Intenta de nuevo.',
    consent: 'Al enviar aceptas que usemos tus datos para contactarte. Lee el', privacy: 'aviso de privacidad', required: 'Este dato es obligatorio.',
    badWhatsapp: 'Escribe un número de WhatsApp válido.', badEmail: 'Escribe un correo válido.', atLeastOne: 'Déjanos un WhatsApp o un correo.', pickInterest: 'Elige una opción.',
  },
  en: {
    interest: 'I am interested in', name: 'Name', whatsapp: 'WhatsApp', email: 'Email', optional: '(optional)', message: 'Message',
    submit: 'Send', sending: 'Sending…', success: 'Thank you, we got your message.', error: 'We could not send it. Please try again.',
    consent: 'By sending you agree that we use your data to contact you. Read the', privacy: 'privacy notice', required: 'This field is required.',
    badWhatsapp: 'Enter a valid WhatsApp number.', badEmail: 'Enter a valid email.', atLeastOne: 'Leave us a WhatsApp number or an email.', pickInterest: 'Pick one.',
  },
};

interface LeadFormProps extends Omit<ComponentPropsWithoutRef<'form'>, 'onSubmit' | 'id' | 'className' | 'children'> {
  /** Las opciones de interés: la MISMA lista que acepta la tabla de leads. */
  interests: string[];
  /** Qué contacto es obligatorio (lo dice la ficha). Default 'whatsapp': WhatsApp obligatorio y correo opcional. */
  need?: Need;
  /** Lo que hace el sitio con el lead; debe lanzar si falla. */
  onSubmit: (values: LeadValues) => Promise<void>;
  /** Dirección del aviso de privacidad del cliente. */
  privacyUrl?: string | null;
  lang?: 'es' | 'en';
  texts?: Partial<LeadFormTexts>;
  /** Id de la sección. Default 'contacto'. */
  id?: string;
  className?: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const digitsOf = (s: string) => s.replace(/\D/g, '');
const field = 'w-full rounded-[var(--radius-button,0.5rem)] border bg-transparent px-4 py-3 text-base text-[hsl(var(--brand-fg))] placeholder:text-[hsl(var(--brand-muted))] focus:outline-none focus:ring-2 focus:ring-[hsl(var(--brand-accent))] ';

/** El formulario de leads completo. No guarda nada por sí mismo: llama a onSubmit con los valores y las UTMs. */
export function LeadForm({ interests, need = 'whatsapp', onSubmit, privacyUrl = null, lang = 'es', texts, id = 'contacto', className = '', ...rest }: LeadFormProps) {
  const t = { ...TEXTS[lang], ...texts };
  const utm = useUtm();
  const nameRef = useRef<HTMLInputElement>(null);
  const [interes, setInteres] = useState('');
  const [nombre, setNombre] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [correo, setCorreo] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');

  const needWa = need === 'whatsapp' || need === 'ambos';
  const needMail = need === 'correo' || need === 'ambos';

  // Un PreselectLink marca el interés y pone el foco en el nombre (también si llegó desde otra página).
  useEffect(() => {
    const apply = (interest: string | null | undefined) => {
      if (!interest || !interests.includes(interest)) return;
      setInteres(interest);
      window.setTimeout(() => nameRef.current?.focus({ preventScroll: true }), 50);
    };
    try {
      const saved = window.sessionStorage.getItem('wyrd_preselect');
      if (saved) { window.sessionStorage.removeItem('wyrd_preselect'); apply(saved); }
    } catch { /* sin almacenamiento */ }
    const on = (e: Event) => apply((e as CustomEvent<{ interest?: string }>).detail?.interest);
    window.addEventListener('wyrd:preselect', on);
    return () => window.removeEventListener('wyrd:preselect', on);
  }, [interests]);

  const validate = (): Record<string, string> => {
    const e: Record<string, string> = {};
    if (!interes) e.interes = t.pickInterest;
    if (!nombre.trim()) e.nombre = t.required;
    const wa = digitsOf(whatsapp);
    if (needWa && !wa) e.whatsapp = t.required;
    else if (wa && (wa.length < 8 || wa.length > 15)) e.whatsapp = t.badWhatsapp;
    if (needMail && !correo.trim()) e.correo = t.required;
    else if (correo.trim() && !EMAIL.test(correo.trim())) e.correo = t.badEmail;
    if (need === 'alguno' && !wa && !correo.trim()) e.whatsapp = t.atLeastOne;
    return e;
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const found = validate();
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(id + '-' + first)?.focus();
      return;
    }
    setState('sending');
    try {
      await onSubmit({ interes, nombre: nombre.trim(), whatsapp: whatsapp.trim(), correo: correo.trim(), mensaje: mensaje.trim(), ...utm });
      setState('sent');
    } catch {
      setState('error');
    }
  };

  const err = (key: string) => (errors[key] ? (
    <p id={id + '-' + key + '-err'} role="alert" className="mt-1 text-sm text-[hsl(var(--destructive,0_72%_45%))]">{errors[key]}</p>
  ) : null);
  const border = (key: string) => (errors[key] ? 'border-[hsl(var(--destructive,0_72%_45%))]' : 'border-[hsl(var(--brand-fg)/0.3)]');
  const label = 'mb-1 block text-base font-medium text-[hsl(var(--brand-fg))]';

  if (state === 'sent') {
    return (
      <div id={id} role="status" className={'rounded-[var(--radius-card,0.5rem)] border border-[hsl(var(--brand-accent))] p-8 text-[hsl(var(--brand-fg))] ' + className}>
        <p className="text-lg font-semibold">{t.success}</p>
      </div>
    );
  }

  return (
    <form id={id} onSubmit={submit} noValidate className={'space-y-5 ' + className} {...rest}>
      <div>
        <span id={id + '-interes-legend'} className={label}>{t.interest}</span>
        <ChoiceChips legend={t.interest} options={interests} value={interes} onChange={setInteres} invalid={!!errors.interes} describedBy={errors.interes ? id + '-interes-err' : undefined} />
        <span id={id + '-interes'} tabIndex={-1} />
        {err('interes')}
      </div>
      <div>
        <label htmlFor={id + '-nombre'} className={label}>{t.name}</label>
        <input ref={nameRef} id={id + '-nombre'} name="nombre" type="text" autoComplete="name" value={nombre} onChange={(e) => setNombre(e.target.value)}
          aria-invalid={!!errors.nombre} aria-describedby={errors.nombre ? id + '-nombre-err' : undefined} className={field + border('nombre')} />
        {err('nombre')}
      </div>
      <div>
        <label htmlFor={id + '-whatsapp'} className={label}>{t.whatsapp}{needWa || need === 'alguno' ? '' : ' ' + t.optional}</label>
        <input id={id + '-whatsapp'} name="whatsapp" type="tel" inputMode="tel" autoComplete="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)}
          aria-invalid={!!errors.whatsapp} aria-describedby={errors.whatsapp ? id + '-whatsapp-err' : undefined} className={field + border('whatsapp')} />
        {err('whatsapp')}
      </div>
      <div>
        <label htmlFor={id + '-correo'} className={label}>{t.email}{needMail || need === 'alguno' ? '' : ' ' + t.optional}</label>
        <input id={id + '-correo'} name="correo" type="email" inputMode="email" autoComplete="email" value={correo} onChange={(e) => setCorreo(e.target.value)}
          aria-invalid={!!errors.correo} aria-describedby={errors.correo ? id + '-correo-err' : undefined} className={field + border('correo')} />
        {err('correo')}
      </div>
      <div>
        <label htmlFor={id + '-mensaje'} className={label}>{t.message} {t.optional}</label>
        <textarea id={id + '-mensaje'} name="mensaje" rows={4} value={mensaje} onChange={(e) => setMensaje(e.target.value)} className={field + 'border-[hsl(var(--brand-fg)/0.3)]'} />
      </div>
      {state === 'error' && <p role="alert" className="text-base text-[hsl(var(--destructive,0_72%_45%))]">{t.error}</p>}
      <button type="submit" disabled={state === 'sending'}
        className="flex min-h-[48px] w-full items-center justify-center rounded-[var(--radius-button,0.5rem)] bg-[hsl(var(--brand-primary))] px-6 text-base font-semibold text-[hsl(var(--brand-on-primary))] disabled:opacity-60 sm:w-auto">
        {state === 'sending' ? t.sending : t.submit}
      </button>
      <p className="text-base text-[hsl(var(--brand-muted))]">
        {t.consent}{' '}
        {privacyUrl ? <a href={privacyUrl} target="_blank" rel="noopener noreferrer" className="underline">{t.privacy}</a> : <span>{t.privacy}</span>}.
      </p>
    </form>
  );
}

export default LeadForm;
`;

export const FUNCION_PIECES = [
  {
    id: 'funcion/useUtm', kit: 'funcion', path: 'src/kits/funcion/useUtm.ts', importPath: '@/kits/funcion/useUtm',
    version: '1.0.0', content: USE_UTM, requires: [], history: [],
    contract: {
      what: 'Hook that remembers which campaign the visitor came from (utm_source, utm_medium, utm_campaign, utm_content and the external referrer), per visit.',
      props: 'const utm = useUtm();   // { utm_source, utm_medium, utm_campaign, utm_content, referrer }',
      where: 'Only if the site saves leads by hand without LeadForm. LeadForm already uses it: you normally never import it.',
      whenNot: 'Never to track people across pages or store anything else.',
    },
  },
  {
    id: 'funcion/ChoiceChips', kit: 'funcion', path: 'src/kits/funcion/ChoiceChips.tsx', importPath: '@/kits/funcion/ChoiceChips',
    version: '1.0.0', content: CHOICE_CHIPS, requires: [], history: [],
    contract: {
      what: 'A set of options as tappable buttons (radio group, arrow keys), the active one filled with the accent color. Replaces a <select>.',
      props: "<ChoiceChips legend='Me interesa' options={['Salud','Auto']} value={value} onChange={setValue} />",
      where: 'Any short choice (up to ~8 options) in a form: interest, plan, service type.',
      whenNot: 'More than ~8 options (use a normal list); a lead form (LeadForm already includes the chips).',
    },
  },
  {
    id: 'funcion/PreselectLink', kit: 'funcion', path: 'src/kits/funcion/PreselectLink.tsx', importPath: '@/kits/funcion/PreselectLink',
    version: '1.0.0', content: PRESELECT_LINK, requires: ['firma/usePrefersReducedMotion'], history: [],
    contract: {
      what: 'A button/link that scrolls to the lead form, ticks the matching interest chip and focuses the name field.',
      props: "<PreselectLink interest='Salud' className='…'>Hablemos de tu salud</PreselectLink>   (interest = exactly one of the LeadForm interests)",
      where: 'Inside each area / service block of a lead_form site, instead of a plain #contacto link.',
      whenNot: 'When the interest is not one of the form options; sites without LeadForm.',
    },
  },
  {
    id: 'funcion/StickyCta', kit: 'funcion', path: 'src/kits/funcion/StickyCta.tsx', importPath: '@/kits/funcion/StickyCta',
    version: '1.0.0', content: STICKY_CTA, requires: ['firma/usePrefersReducedMotion'], history: [],
    contract: {
      what: 'A fixed bottom button, mobile only: appears after the first screen and hides when the form is reached. Respects the iPhone safe area and reduced motion.',
      props: "<StickyCta href='#contacto'>Cuéntanos qué necesitas</StickyCta>   (href: the form, the WhatsApp link or the contact page, as the primary button rule says)",
      where: 'Once, in Layout.tsx or Index.tsx, for every business function.',
      whenNot: 'Never two sticky buttons; never next to the floating WhatsAppButton (one of them).',
    },
  },
  {
    id: 'funcion/LeadForm', kit: 'funcion', path: 'src/kits/funcion/LeadForm.tsx', importPath: '@/kits/funcion/LeadForm',
    version: '1.0.0', content: LEAD_FORM, requires: ['funcion/ChoiceChips', 'funcion/useUtm'], history: [],
    contract: {
      what: 'The complete lead form: interest chips, name, WhatsApp, email, optional message, 16px text, accessible errors, sent/error states, consent line with the privacy notice. It has NO database client: it calls onSubmit.',
      props: "<LeadForm interests={LEAD_INTERESTS} need='whatsapp'|'correo'|'ambos'|'alguno' onSubmit={async (v) => { /* the site saves it */ }} privacyUrl={siteInfo.privacyUrl} lang?='es' id?='contacto' texts?={{ submit, success… }} />  v = { interes, nombre, whatsapp, correo, mensaje, utm_source, utm_medium, utm_campaign, utm_content, referrer }",
      where: 'The contact section of every lead_form site. `interests` is ONE array exported from a data file (e.g. src/data/leadInterests.ts) that the database migration also uses for its allowed values. `need` comes from the client sheet (default WhatsApp required, email optional). onSubmit calls the site\'s own insert function (rpc) with the values.',
      whenNot: 'Never a hand-written <form> or <select> in a lead_form site. Do not invent fields. Do not duplicate the chips.',
    },
  },
];

/** Qué piezas de «funcion» se ofrecen según la función del negocio en DESIGN.md. StickyCta entra en las 4. */
export const FUNCION_BY_FUNCTION = {
  lead_form: ['funcion/LeadForm', 'funcion/ChoiceChips', 'funcion/PreselectLink', 'funcion/useUtm', 'funcion/StickyCta'],
  whatsapp_order: ['funcion/StickyCta'],
  catalog: ['funcion/StickyCta'],
  contact_only: ['funcion/StickyCta'],
};
