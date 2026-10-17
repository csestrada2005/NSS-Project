/**
 * Kits con los atributos nativos de su elemento raíz (2026-10-18, K3c, Samuel).
 *
 * Pan de Casa (305c013a): la IA le pasó `style` a MonoLabel (código React
 * válido) y Vercel no compiló — el kit no lo aceptaba. Ya iban dos kits con el
 * mismo bug (BrandPhoto, MonoLabel). Regla para TODO kit: sus props extienden
 * las nativas de su elemento raíz (ComponentPropsWithoutRef<'span'>…) y el resto
 * va al elemento con {...rest}; `style` se MEZCLA con el del kit (no lo pisa).
 * server/kitNativeProps.test.js lo verifica con TypeScript para cada pieza del
 * catálogo: un kit nuevo que no lo cumpla rompe npm test.
 *
 * Cada versión nueva deja la anterior en `history` (catalog.js), así un
 * proyecto con la versión vieja instalada se reconoce y se actualiza.
 */

export const GRAIN_V1_1 = String.raw`import type { ComponentPropsWithoutRef } from 'react';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';

// Ruido fractal en SVG (sin imágenes externas): textura de película.
const NOISE =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

interface GrainProps extends ComponentPropsWithoutRef<'div'> {
  /** Intensidad, 0.02–0.08. Default 0.04. */
  opacity?: number;
}

/** Grano de película fijo sobre toda la página. No intercepta clics. */
export function Grain({ opacity = 0.04, style, ...rest }: GrainProps) {
  const reduced = usePrefersReducedMotion();
  return (
    <>
      <style>{"@keyframes kit-grain-shift{0%,100%{transform:translate(0,0)}25%{transform:translate(-2%,-1%)}50%{transform:translate(1%,2%)}75%{transform:translate(-1%,-2%)}}"}</style>
      <div
        aria-hidden
        {...rest}
        style={{
          position: 'fixed', inset: '-50%', zIndex: 60, pointerEvents: 'none',
          opacity, backgroundImage: NOISE, mixBlendMode: 'overlay',
          animation: reduced ? 'none' : 'kit-grain-shift 8s steps(4) infinite',
          ...style,
        }}
      />
    </>
  );
}

export default Grain;
`;

export const CURSOR_V1_1 = String.raw`import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';

interface CursorProps extends ComponentPropsWithoutRef<'div'> {
  /** 'ring' = aro fino; 'glow' = halo de luz. Default 'ring'. */
  variant?: 'ring' | 'glow';
  /** Color CSS. Default el color de marca (hsl(var(--primary))). */
  color?: string;
}

/**
 * Cursor propio. Sólo con ratón (pointer: fine) y sin "movimiento reducido".
 * El cursor normal se oculta DESPUÉS de montarse bien; si algo falla, queda el normal.
 */
export function Cursor({ variant = 'ring', color = 'hsl(var(--primary))', style, ...rest }: CursorProps) {
  const reduced = usePrefersReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);

  useEffect(() => {
    if (reduced || !window.matchMedia('(pointer: fine)').matches) return;
    const el = ref.current;
    if (!el) return;
    let x = -100, y = -100, tx = -100, ty = -100, raf = 0;
    const move = (e: PointerEvent) => { tx = e.clientX; ty = e.clientY; };
    const tick = () => {
      x += (tx - x) * 0.2; y += (ty - y) * 0.2;
      el.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) translate(-50%,-50%)';
      raf = requestAnimationFrame(tick);
    };
    window.addEventListener('pointermove', move, { passive: true });
    raf = requestAnimationFrame(tick);
    document.documentElement.classList.add('kit-cursor-on');
    setOn(true);
    return () => {
      window.removeEventListener('pointermove', move);
      cancelAnimationFrame(raf);
      document.documentElement.classList.remove('kit-cursor-on');
    };
  }, [reduced]);

  const size = variant === 'glow' ? 320 : 18;
  return (
    <>
      <style>{".kit-cursor-on, .kit-cursor-on * { cursor: none !important; }"}</style>
      <div
        aria-hidden
        {...rest}
        ref={ref}
        style={{
          position: 'fixed', left: 0, top: 0, width: size, height: size, borderRadius: '50%',
          pointerEvents: 'none', zIndex: 70, opacity: on ? 1 : 0, transition: 'opacity .3s',
          border: variant === 'ring' ? '1px solid ' + color : 'none',
          background: variant === 'glow' ? 'radial-gradient(circle, ' + color + ' 0%, transparent 60%)' : 'transparent',
          mixBlendMode: variant === 'glow' ? 'screen' : 'normal',
          filter: variant === 'glow' ? 'opacity(.25)' : 'none',
          ...style,
        }}
      />
    </>
  );
}

export default Cursor;
`;

export const INTRO_V1_1 = String.raw`import { useEffect, useState, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';

interface IntroProps extends Omit<ComponentPropsWithoutRef<'div'>, 'children'> {
  /** Lo que se ve en la intro: logo, nombre, frase. */
  children: ReactNode;
  /** Cuánto dura antes de irse sola, en ms. Default 2200. */
  durationMs?: number;
  /** Texto del botón para saltarla. Default 'Saltar'. */
  skipLabel?: string;
  /** Color de fondo de la intro. Default el fondo del sitio. */
  background?: string;
}

const SEEN_KEY = 'kit-intro-seen';

/**
 * Intro sobre el contenido: una vez por sesión, se salta con clic o Escape y
 * no aparece con "movimiento reducido". El sitio ya está debajo (buscadores y
 * primer pintado no esperan a la intro).
 */
export function Intro({ children, durationMs = 2200, skipLabel = 'Saltar', background = 'hsl(var(--background))', style, ...rest }: IntroProps) {
  const reduced = usePrefersReducedMotion();
  const [visible, setVisible] = useState(() => {
    try { return !sessionStorage.getItem(SEEN_KEY); } catch { return true; }
  });
  const [leaving, setLeaving] = useState(false);

  const close = () => {
    setLeaving(true);
    try { sessionStorage.setItem(SEEN_KEY, '1'); } catch { /* sin almacenamiento: sólo esta vez */ }
    window.setTimeout(() => setVisible(false), 500);
  };

  useEffect(() => {
    if (!visible || reduced) return;
    const t = window.setTimeout(close, durationMs);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => { window.clearTimeout(t); window.removeEventListener('keydown', onKey); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, reduced, durationMs]);

  if (!visible || reduced) return null;
  return (
    <div
      role="dialog"
      aria-label="Intro"
      {...rest}
      onClick={close}
      style={{
        position: 'fixed', inset: 0, zIndex: 80, display: 'grid', placeItems: 'center', background,
        opacity: leaving ? 0 : 1, transition: 'opacity .5s cubic-bezier(.16,1,.3,1)', cursor: 'pointer',
        ...style,
      }}
    >
      <div>{children}</div>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); close(); }}
        className="font-mono text-xs uppercase tracking-[0.2em] opacity-70 hover:opacity-100"
        style={{ position: 'absolute', right: 24, bottom: 24, background: 'transparent', border: 0, color: 'inherit' }}
      >
        [ {skipLabel} ]
      </button>
    </div>
  );
}

export default Intro;
`;

export const GIANT_HEADLINE_V1_2 = String.raw`import { useEffect, useState, type ComponentPropsWithoutRef } from 'react';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';

interface GiantHeadlineProps extends Omit<ComponentPropsWithoutRef<'h1'>, 'children'> {
  /** Cada línea del titular. 1–3 líneas cortas. */
  lines: string[];
  /** Titular en mayúsculas: interlínea .95 siempre (acentos como MÉXICO). Default false. */
  uppercase?: boolean;
  /** Desplazamiento a la derecha de cada línea respecto a la anterior, en vw. Default 6. */
  offsetVw?: number;
  /** Tamaño máximo CSS. Default 'clamp(3rem, 14vw, 14rem)'. */
  size?: string;
  /** Ancho medio de una letra en em (condensadas ~0.5). Default 0.62. */
  glyphWidth?: number;
  as?: 'h1' | 'h2';
}

/**
 * Titular gigante en líneas desplazadas, con entrada lenta. El tamaño baja
 * hasta que la palabra más larga quepa en la pantalla (sin partirla).
 */
export function GiantHeadline({ lines, uppercase = false, offsetVw = 6, size = 'clamp(3rem, 14vw, 14rem)', glyphWidth = 0.62, as = 'h1', style, ...rest }: GiantHeadlineProps) {
  const reduced = usePrefersReducedMotion();
  const [shown, setShown] = useState(reduced);
  useEffect(() => { const t = window.setTimeout(() => setShown(true), 50); return () => window.clearTimeout(t); }, []);
  const longest = Math.max(1, ...lines.flatMap((l) => l.split(/\s+/)).map((w) => w.length));
  const fit = 'calc((100vw - 2.5rem) / ' + (longest * glyphWidth).toFixed(2) + ')';
  const Tag = as;
  return (
    <Tag
      {...rest}
      style={{ fontSize: 'min(' + size + ', ' + fit + ')', lineHeight: uppercase ? 0.95 : 0.85, letterSpacing: '-0.02em', margin: 0, textTransform: uppercase ? 'uppercase' : undefined, hyphens: 'manual', ...style }}
    >
      {lines.map((line, i) => (
        <span
          key={i}
          style={{
            display: 'block', marginLeft: (i * offsetVw) + 'vw',
            // Aire arriba para una mayúscula inicial con acento (Éxito) en minúsculas.
            paddingTop: uppercase ? 0 : '0.1em',
            opacity: shown ? 1 : 0, transform: shown ? 'none' : 'translateY(0.35em)',
            transition: reduced ? 'none' : 'opacity 1.2s cubic-bezier(.16,1,.3,1) ' + (0.15 + i * 0.2) + 's, transform 1.2s cubic-bezier(.16,1,.3,1) ' + (0.15 + i * 0.2) + 's',
          }}
        >
          {line}
        </span>
      ))}
    </Tag>
  );
}

export default GiantHeadline;
`;

export const MONO_LABEL_V1_3 = String.raw`import type { ComponentPropsWithoutRef, CSSProperties, ReactNode } from 'react';

interface MonoLabelProps extends Omit<ComponentPropsWithoutRef<'span'>, 'children'> {
  children: ReactNode;
  /** Texto en vertical (para el borde de una sección). Default false. */
  vertical?: boolean;
  /** Entre corchetes: [ TEXTO ]. Default true. El texto va SIN corchetes. */
  brackets?: boolean;
  /**
   * Color del tema: 'on-veil' cuando la etiqueta va sobre una foto con velo
   * (toma hsl(var(--on-veil))); 'inherit' (default) toma el color de alrededor.
   */
  tone?: 'inherit' | 'on-veil';
}

/** Quita los corchetes que el texto ya traiga: los pone el componente. */
const bare = (c: ReactNode) => (typeof c === 'string' ? c.replace(/^\s*\[\s*/, '').replace(/\s*\]\s*$/, '') : c);

const TONE: Record<string, CSSProperties> = {
  inherit: {},
  'on-veil': { color: 'hsl(var(--on-veil))' },
};

/** Etiqueta de "ficha técnica": mono, pequeña, mayúsculas espaciadas. */
export function MonoLabel({ children, vertical = false, brackets = true, tone = 'inherit', className = '', style, ...rest }: MonoLabelProps) {
  return (
    <span
      {...rest}
      className={"font-mono text-[10px] uppercase tracking-[0.2em] " + className}
      style={{ ...TONE[tone], ...(vertical ? { writingMode: 'vertical-rl' } : null), ...style }}
    >
      {brackets ? '[ ' : ''}{bare(children)}{brackets ? ' ]' : ''}
    </span>
  );
}

export default MonoLabel;
`;

export const WHATSAPP_V1_2 = String.raw`import type { ComponentPropsWithoutRef } from 'react';
import { MessageCircle } from 'lucide-react';

interface WhatsAppButtonProps extends Omit<ComponentPropsWithoutRef<'a'>, 'href'> {
  /** Número con lada (siteInfo.whatsapp). null = pendiente: no se pinta. */
  phone: string | null | undefined;
  /** Mensaje con el que se abre el chat. */
  message?: string;
  /** Texto para lectores de pantalla. Default 'Escríbenos por WhatsApp'. */
  label?: string;
}

/** Botón flotante de WhatsApp, abajo a la derecha. */
export function WhatsAppButton({ phone, message = '', label = 'Escríbenos por WhatsApp', className = '', style, ...rest }: WhatsAppButtonProps) {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (!digits) return null;
  const href = 'https://wa.me/' + digits + (message ? '?text=' + encodeURIComponent(message) : '');
  return (
    <a
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      {...rest}
      href={href}
      className={'fixed bottom-5 right-5 z-50 grid h-14 w-14 place-items-center rounded-full shadow-lg transition-transform hover:scale-105 ' + className}
      style={{ background: '#25D366', color: '#fff', ...style }}
    >
      <MessageCircle size={26} />
    </a>
  );
}

export default WhatsAppButton;
`;

export const GLOW_BEHIND_V1_1 = String.raw`import type { ComponentPropsWithoutRef } from 'react';

interface GlowBehindProps extends ComponentPropsWithoutRef<'span'> {
  /** Intensidad 0–1. Default 0.35. */
  intensity?: number;
  /** Escala de la mancha respecto a su contenedor. Default 1.25. */
  scale?: number;
}

/** Luz difusa del color de marca detrás de un objeto. Va dentro de un contenedor con position relative. */
export function GlowBehind({ intensity = 0.35, scale = 1.25, className = '', style, ...rest }: GlowBehindProps) {
  return (
    <span
      aria-hidden="true"
      {...rest}
      className={'pointer-events-none absolute inset-0 -z-10 m-auto rounded-full blur-3xl ' + className}
      style={{ background: 'radial-gradient(circle, hsl(var(--brand-primary) / ' + intensity + '), transparent 70%)', transform: 'scale(' + scale + ')', ...style }}
    />
  );
}

export default GlowBehind;
`;

export const NOTICE_V1_1 = String.raw`import type { ComponentPropsWithoutRef, ReactNode } from 'react';

interface NoticeProps extends Omit<ComponentPropsWithoutRef<'div'>, 'title' | 'children'> {
  /** Una línea: el estado o el aviso ("Barrera abriendo"). */
  title: string;
  /** Detalle opcional, corto. */
  detail?: string;
  /** Un ícono de lucide-react. */
  icon?: ReactNode;
}

/**
 * Contar sin mostrar: un estado o aviso de una línea con el estilo de la
 * dirección. No es una pantalla de app: nunca listas, menús ni datos inventados.
 */
export function Notice({ title, detail, icon, className = '', style, ...rest }: NoticeProps) {
  return (
    <div
      role="status"
      {...rest}
      className={'inline-flex items-center gap-3 rounded-lg px-4 py-3 backdrop-blur ' + className}
      style={{ background: 'hsl(var(--brand-bg) / 0.85)', border: '1px solid hsl(var(--brand-primary) / 0.4)', color: 'hsl(var(--brand-fg))', ...style }}
    >
      {icon && (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full" style={{ background: 'hsl(var(--brand-primary) / 0.18)', color: 'hsl(var(--brand-primary))' }}>
          {icon}
        </span>
      )}
      <span className="flex flex-col">
        <span className="font-medium leading-tight">{title}</span>
        {detail && <span className="text-xs" style={{ color: 'hsl(var(--brand-muted))' }}>{detail}</span>}
      </span>
    </div>
  );
}

export default Notice;
`;

/**
 * DeviceFrame, ScrollScenes y ProductIllustration: el cuerpo es largo y no
 * cambia; sólo cambian la interfaz de props, la firma y el elemento raíz.
 * Se derivan de la versión actual con reemplazos exactos (si alguno no
 * encaja, falla al cargar el módulo: nunca se publica un kit a medias).
 */
function patch(src, pairs, name) {
  let out = src;
  for (const [a, b] of pairs) {
    if (!out.includes(a)) throw new Error(`kit ${name}: no encontré «${a.slice(0, 60)}»`);
    out = out.replace(a, b);
  }
  return out;
}

export const deviceFrameV1_2 = (v11) => patch(v11, [
  ["import { GlowBehind } from './GlowBehind';", "import type { ComponentPropsWithoutRef } from 'react';\nimport { GlowBehind } from './GlowBehind';"],
  ['interface DeviceFrameProps {', "interface DeviceFrameProps extends Omit<ComponentPropsWithoutRef<'div'>, 'children'> {"],
  ["  glow?: boolean;\n  className?: string;\n}", '  glow?: boolean;\n}'],
  ["export function DeviceFrame({ src, alt, device = 'phone', tilt, float = true, glow = true, className = '' }: DeviceFrameProps) {",
    "export function DeviceFrame({ src, alt, device = 'phone', tilt, float = true, glow = true, className = '', style, ...rest }: DeviceFrameProps) {"],
  ["    <div className={'relative inline-block ' + className} style={{ perspective: '1200px' }}>",
    "    <div {...rest} className={'relative inline-block ' + className} style={{ perspective: '1200px', ...style }}>"],
  ['  /** Captura REAL subida por el cliente (papel "screenshot" en DESIGN.md). */', '  /** Captura REAL subida por el cliente (papel "screenshot" en DESIGN.md). */'],
  ['sólo cambia su `src`.', 'sólo cambia su src.'],
], 'DeviceFrame');

export const scrollScenesV1_2 = (v11) => patch(v11, [
  ["import { useEffect, useRef, useState, type ReactNode } from 'react';", "import { useEffect, useRef, useState, type ComponentPropsWithoutRef, type ReactNode } from 'react';"],
  ['interface ScrollScenesProps {', "interface ScrollScenesProps extends Omit<ComponentPropsWithoutRef<'section'>, 'children'> {"],
  ["  skipLabel?: string;\n  id?: string;\n  className?: string;\n}", '  skipLabel?: string;\n}'],
  ["export function ScrollScenes({ scenes, background, skipTo, skipLabel = 'Saltar', id, className = '' }: ScrollScenesProps) {",
    "export function ScrollScenes({ scenes, background, skipTo, skipLabel = 'Saltar', id, className = '', style, ...rest }: ScrollScenesProps) {"],
  ["      <section id={id} className={'relative overflow-hidden ' + className}>",
    "      <section {...rest} id={id} className={'relative overflow-hidden ' + className} style={style}>"],
  ["    <section id={id} ref={ref} className={'relative ' + className} style={{ height: scenes.length * 100 + 'svh' }}>",
    "    <section {...rest} id={id} ref={ref} className={'relative ' + className} style={{ height: scenes.length * 100 + 'svh', ...style }}>"],
], 'ScrollScenes');

export const productIllustrationV1_2 = (v11) => patch(v11, [
  ["import { Bell, Check, QrCode } from 'lucide-react';", "import type { ComponentPropsWithoutRef } from 'react';\nimport { Bell, Check, QrCode } from 'lucide-react';"],
  ['interface ProductIllustrationProps {', "interface ProductIllustrationProps extends Omit<ComponentPropsWithoutRef<'div'>, 'title' | 'children'> {"],
  ['  phone?: boolean;\n  className?: string;\n}', '  phone?: boolean;\n}'],
  ["export function ProductIllustration({ piece, title, detail, phone = true, className = '' }: ProductIllustrationProps) {",
    "export function ProductIllustration({ piece, title, detail, phone = true, className = '', ...rest }: ProductIllustrationProps) {"],
  ["  if (!phone) return <div className={'relative inline-flex ' + className}><GlowBehind />{card}</div>;",
    "  if (!phone) return <div {...rest} className={'relative inline-flex ' + className}><GlowBehind />{card}</div>;"],
  ["    <div className={'relative inline-block ' + className}>\n      <GlowBehind />",
    "    <div {...rest} className={'relative inline-block ' + className}>\n      <GlowBehind />"],
], 'ProductIllustration');

/** Lo que se agrega a `contract.props` de cada pieza: el elemento raíz que recibe los atributos nativos. */
export const NATIVE_ROOT = {
  'firma/Grain': ['1.1.0', GRAIN_V1_1, 'div'],
  'firma/Cursor': ['1.1.0', CURSOR_V1_1, 'div'],
  'firma/Intro': ['1.1.0', INTRO_V1_1, 'div'],
  'firma/GiantHeadline': ['1.2.0', GIANT_HEADLINE_V1_2, 'h1'],
  'firma/MonoLabel': ['1.3.0', MONO_LABEL_V1_3, 'span'],
  'whatsapp/WhatsAppButton': ['1.2.0', WHATSAPP_V1_2, 'a'],
  'escena/GlowBehind': ['1.1.0', GLOW_BEHIND_V1_1, 'span'],
  'escena/Notice': ['1.1.0', NOTICE_V1_1, 'div'],
  'escena/DeviceFrame': ['1.2.0', deviceFrameV1_2, 'div'],
  'escena/ScrollScenes': ['1.2.0', scrollScenesV1_2, 'section'],
  'escena/ProductIllustration': ['1.2.0', productIllustrationV1_2, 'div'],
};
