/**
 * Catálogo de kits (2026-10-14, Fase 1 de la evaluación de la IA).
 *
 * Un kit = piezas YA HECHAS que el sitio importa desde `@/kits/<kit>/…`. La IA
 * no las escribe: recibe su CONTRATO (qué hace, props, dónde se monta, cuándo
 * NO usarla) y Wyrd copia al proyecto sólo las piezas que el código importa
 * (src/utils/kitMaterialize.js), con versión y huella en src/kits/manifest.json.
 *
 * Reglas para escribir piezas (las vigila server/kitCatalogSafety.test.js):
 * sólo importan react, lucide-react y otras piezas del kit; nada de scripts
 * externos, dangerouslySetInnerHTML, variables de entorno ni cliente de base.
 * Toda pieza que mueve algo respeta "movimiento reducido".
 *
 * Al cambiar una pieza: subir su `version` y mover la anterior a `history`
 * (el manifiesto la sigue reconociendo como instalada).
 */

import { ESCENA_PIECES } from './escena.js';
import { ESCENA2_PIECES } from './escena2.js';
import { REJILLA_PIECES, brandPhotoV13 } from './rejilla.js';
import { FUNCION_PIECES } from './funcion.js';
import { FIRMA_MOTION_PIECES } from './firmaMotion.js';
import { NATIVE_ROOT } from './nativeProps.js';

const HOOK_REDUCED = [
  "import { useEffect, useState } from 'react';",
  '',
  "const QUERY = '(prefers-reduced-motion: reduce)';",
  '',
  '/** true si el visitante pidió menos movimiento al sistema operativo. */',
  'export function usePrefersReducedMotion(): boolean {',
  '  const [reduced, setReduced] = useState(',
  "    () => typeof window !== 'undefined' && window.matchMedia(QUERY).matches,",
  '  );',
  '  useEffect(() => {',
  '    const mq = window.matchMedia(QUERY);',
  '    const onChange = () => setReduced(mq.matches);',
  "    mq.addEventListener('change', onChange);",
  "    return () => mq.removeEventListener('change', onChange);",
  '  }, []);',
  '  return reduced;',
  '}',
  '',
  'export default usePrefersReducedMotion;',
  '',
].join('\n');

const GRAIN = [
  "import { usePrefersReducedMotion } from './usePrefersReducedMotion';",
  '',
  '// Ruido fractal en SVG (sin imágenes externas): textura de película.',
  'const NOISE =',
  '  "url(\\"data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'160\' height=\'160\'%3E%3Cfilter id=\'n\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'0.9\' numOctaves=\'3\' stitchTiles=\'stitch\'/%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23n)\'/%3E%3C/svg%3E\\")";',
  '',
  'interface GrainProps {',
  '  /** Intensidad, 0.02–0.08. Default 0.04. */',
  '  opacity?: number;',
  '}',
  '',
  '/** Grano de película fijo sobre toda la página. No intercepta clics. */',
  'export function Grain({ opacity = 0.04 }: GrainProps) {',
  '  const reduced = usePrefersReducedMotion();',
  '  return (',
  '    <>',
  '      <style>{"@keyframes kit-grain-shift{0%,100%{transform:translate(0,0)}25%{transform:translate(-2%,-1%)}50%{transform:translate(1%,2%)}75%{transform:translate(-1%,-2%)}}"}</style>',
  '      <div',
  '        aria-hidden',
  '        style={{',
  "          position: 'fixed', inset: '-50%', zIndex: 60, pointerEvents: 'none',",
  "          opacity, backgroundImage: NOISE, mixBlendMode: 'overlay',",
  "          animation: reduced ? 'none' : 'kit-grain-shift 8s steps(4) infinite',",
  '        }}',
  '      />',
  '    </>',
  '  );',
  '}',
  '',
  'export default Grain;',
  '',
].join('\n');

const CURSOR = [
  "import { useEffect, useRef, useState } from 'react';",
  "import { usePrefersReducedMotion } from './usePrefersReducedMotion';",
  '',
  'interface CursorProps {',
  "  /** 'ring' = aro fino; 'glow' = halo de luz. Default 'ring'. */",
  "  variant?: 'ring' | 'glow';",
  '  /** Color CSS. Default el color de marca (hsl(var(--primary))). */',
  '  color?: string;',
  '}',
  '',
  '/**',
  ' * Cursor propio. Sólo con ratón (pointer: fine) y sin "movimiento reducido".',
  ' * El cursor normal se oculta DESPUÉS de montarse bien; si algo falla, queda el normal.',
  ' */',
  "export function Cursor({ variant = 'ring', color = 'hsl(var(--primary))' }: CursorProps) {",
  '  const reduced = usePrefersReducedMotion();',
  '  const ref = useRef<HTMLDivElement>(null);',
  '  const [on, setOn] = useState(false);',
  '',
  '  useEffect(() => {',
  "    if (reduced || !window.matchMedia('(pointer: fine)').matches) return;",
  '    const el = ref.current;',
  '    if (!el) return;',
  '    let x = -100, y = -100, tx = -100, ty = -100, raf = 0;',
  '    const move = (e: PointerEvent) => { tx = e.clientX; ty = e.clientY; };',
  '    const tick = () => {',
  '      x += (tx - x) * 0.2; y += (ty - y) * 0.2;',
  "      el.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) translate(-50%,-50%)';",
  '      raf = requestAnimationFrame(tick);',
  '    };',
  "    window.addEventListener('pointermove', move, { passive: true });",
  '    raf = requestAnimationFrame(tick);',
  "    document.documentElement.classList.add('kit-cursor-on');",
  '    setOn(true);',
  '    return () => {',
  "      window.removeEventListener('pointermove', move);",
  '      cancelAnimationFrame(raf);',
  "      document.documentElement.classList.remove('kit-cursor-on');",
  '    };',
  '  }, [reduced]);',
  '',
  "  const size = variant === 'glow' ? 320 : 18;",
  '  return (',
  '    <>',
  '      <style>{".kit-cursor-on, .kit-cursor-on * { cursor: none !important; }"}</style>',
  '      <div',
  '        ref={ref}',
  '        aria-hidden',
  '        style={{',
  "          position: 'fixed', left: 0, top: 0, width: size, height: size, borderRadius: '50%',",
  "          pointerEvents: 'none', zIndex: 70, opacity: on ? 1 : 0, transition: 'opacity .3s',",
  "          border: variant === 'ring' ? '1px solid ' + color : 'none',",
  "          background: variant === 'glow' ? 'radial-gradient(circle, ' + color + ' 0%, transparent 60%)' : 'transparent',",
  "          mixBlendMode: variant === 'glow' ? 'screen' : 'normal',",
  "          filter: variant === 'glow' ? 'opacity(.25)' : 'none',",
  '        }}',
  '      />',
  '    </>',
  '  );',
  '}',
  '',
  'export default Cursor;',
  '',
].join('\n');

const INTRO = [
  "import { useEffect, useState, type ReactNode } from 'react';",
  "import { usePrefersReducedMotion } from './usePrefersReducedMotion';",
  '',
  'interface IntroProps {',
  '  /** Lo que se ve en la intro: logo, nombre, frase. */',
  '  children: ReactNode;',
  '  /** Cuánto dura antes de irse sola, en ms. Default 2200. */',
  '  durationMs?: number;',
  "  /** Texto del botón para saltarla. Default 'Saltar'. */",
  '  skipLabel?: string;',
  '  /** Color de fondo de la intro. Default el fondo del sitio. */',
  '  background?: string;',
  '}',
  '',
  "const SEEN_KEY = 'kit-intro-seen';",
  '',
  '/**',
  ' * Intro sobre el contenido: una vez por sesión, se salta con clic o Escape y',
  ' * no aparece con "movimiento reducido". El sitio ya está debajo (buscadores y',
  ' * primer pintado no esperan a la intro).',
  ' */',
  "export function Intro({ children, durationMs = 2200, skipLabel = 'Saltar', background = 'hsl(var(--background))' }: IntroProps) {",
  '  const reduced = usePrefersReducedMotion();',
  '  const [visible, setVisible] = useState(() => {',
  "    try { return !sessionStorage.getItem(SEEN_KEY); } catch { return true; }",
  '  });',
  '  const [leaving, setLeaving] = useState(false);',
  '',
  '  const close = () => {',
  '    setLeaving(true);',
  "    try { sessionStorage.setItem(SEEN_KEY, '1'); } catch { /* sin almacenamiento: sólo esta vez */ }",
  '    window.setTimeout(() => setVisible(false), 500);',
  '  };',
  '',
  '  useEffect(() => {',
  '    if (!visible || reduced) return;',
  '    const t = window.setTimeout(close, durationMs);',
  "    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };",
  "    window.addEventListener('keydown', onKey);",
  "    return () => { window.clearTimeout(t); window.removeEventListener('keydown', onKey); };",
  '    // eslint-disable-next-line react-hooks/exhaustive-deps',
  '  }, [visible, reduced, durationMs]);',
  '',
  '  if (!visible || reduced) return null;',
  '  return (',
  '    <div',
  '      role="dialog"',
  '      aria-label="Intro"',
  '      onClick={close}',
  '      style={{',
  "        position: 'fixed', inset: 0, zIndex: 80, display: 'grid', placeItems: 'center', background,",
  "        opacity: leaving ? 0 : 1, transition: 'opacity .5s cubic-bezier(.16,1,.3,1)', cursor: 'pointer',",
  '      }}',
  '    >',
  '      <div>{children}</div>',
  '      <button',
  '        type="button"',
  '        onClick={(e) => { e.stopPropagation(); close(); }}',
  '        className="font-mono text-xs uppercase tracking-[0.2em] opacity-70 hover:opacity-100"',
  "        style={{ position: 'absolute', right: 24, bottom: 24, background: 'transparent', border: 0, color: 'inherit' }}",
  '      >',
  '        [ {skipLabel} ]',
  '      </button>',
  '    </div>',
  '  );',
  '}',
  '',
  'export default Intro;',
  '',
].join('\n');

const GIANT_HEADLINE = [
  "import { useEffect, useState } from 'react';",
  "import { usePrefersReducedMotion } from './usePrefersReducedMotion';",
  '',
  'interface GiantHeadlineProps {',
  '  /** Cada línea del titular. 1–3 líneas cortas. */',
  '  lines: string[];',
  '  /** Desplazamiento a la derecha de cada línea respecto a la anterior, en vw. Default 6. */',
  '  offsetVw?: number;',
  "  /** Tamaño CSS. Default 'clamp(3rem, 14vw, 14rem)'. */",
  '  size?: string;',
  "  as?: 'h1' | 'h2';",
  '  className?: string;',
  '}',
  '',
  '/** Titular gigante en líneas desplazadas, con entrada lenta. Pieza central de una portada. */',
  "export function GiantHeadline({ lines, offsetVw = 6, size = 'clamp(3rem, 14vw, 14rem)', as = 'h1', className = '' }: GiantHeadlineProps) {",
  '  const reduced = usePrefersReducedMotion();',
  '  const [shown, setShown] = useState(reduced);',
  '  useEffect(() => { const t = window.setTimeout(() => setShown(true), 50); return () => window.clearTimeout(t); }, []);',
  '  const Tag = as;',
  '  return (',
  "    <Tag className={className} style={{ fontSize: size, lineHeight: 0.85, letterSpacing: '-0.02em', margin: 0 }}>",
  '      {lines.map((line, i) => (',
  '        <span',
  '          key={i}',
  '          style={{',
  "            display: 'block', marginLeft: (i * offsetVw) + 'vw',",
  "            opacity: shown ? 1 : 0, transform: shown ? 'none' : 'translateY(0.35em)',",
  "            transition: reduced ? 'none' : 'opacity 1.2s cubic-bezier(.16,1,.3,1) ' + (0.15 + i * 0.2) + 's, transform 1.2s cubic-bezier(.16,1,.3,1) ' + (0.15 + i * 0.2) + 's',",
  '          }}',
  '        >',
  '          {line}',
  '        </span>',
  '      ))}',
  '    </Tag>',
  '  );',
  '}',
  '',
  'export default GiantHeadline;',
  '',
].join('\n');

const GIANT_HEADLINE_V1_1 = [
  "import { useEffect, useState } from 'react';",
  "import { usePrefersReducedMotion } from './usePrefersReducedMotion';",
  '',
  'interface GiantHeadlineProps {',
  '  /** Cada línea del titular. 1–3 líneas cortas. */',
  '  lines: string[];',
  '  /** Titular en mayúsculas: interlínea .95 siempre (acentos como MÉXICO). Default false. */',
  '  uppercase?: boolean;',
  "  /** Idioma del titular, p. ej. 'es'. */",
  '  lang?: string;',
  '  /** Desplazamiento a la derecha de cada línea respecto a la anterior, en vw. Default 6. */',
  '  offsetVw?: number;',
  "  /** Tamaño máximo CSS. Default 'clamp(3rem, 14vw, 14rem)'. */",
  '  size?: string;',
  '  /** Ancho medio de una letra en em (condensadas ~0.5). Default 0.62. */',
  '  glyphWidth?: number;',
  "  as?: 'h1' | 'h2';",
  '  className?: string;',
  '}',
  '',
  '/**',
  ' * Titular gigante en líneas desplazadas, con entrada lenta. El tamaño baja',
  ' * hasta que la palabra más larga quepa en la pantalla (sin partirla).',
  ' */',
  "export function GiantHeadline({ lines, uppercase = false, lang, offsetVw = 6, size = 'clamp(3rem, 14vw, 14rem)', glyphWidth = 0.62, as = 'h1', className = '' }: GiantHeadlineProps) {",
  '  const reduced = usePrefersReducedMotion();',
  '  const [shown, setShown] = useState(reduced);',
  '  useEffect(() => { const t = window.setTimeout(() => setShown(true), 50); return () => window.clearTimeout(t); }, []);',
  '  const longest = Math.max(1, ...lines.flatMap((l) => l.split(/\\s+/)).map((w) => w.length));',
  "  const fit = 'calc((100vw - 2.5rem) / ' + (longest * glyphWidth).toFixed(2) + ')';",
  '  const Tag = as;',
  '  return (',
  '    <Tag',
  '      lang={lang}',
  '      className={className}',
  "      style={{ fontSize: 'min(' + size + ', ' + fit + ')', lineHeight: uppercase ? 0.95 : 0.85, letterSpacing: '-0.02em', margin: 0, textTransform: uppercase ? 'uppercase' : undefined, hyphens: 'manual' }}",
  '    >',
  '      {lines.map((line, i) => (',
  '        <span',
  '          key={i}',
  '          style={{',
  "            display: 'block', marginLeft: (i * offsetVw) + 'vw',",
  '            // Aire arriba para una mayúscula inicial con acento (Éxito) en minúsculas.',
  "            paddingTop: uppercase ? 0 : '0.1em',",
  "            opacity: shown ? 1 : 0, transform: shown ? 'none' : 'translateY(0.35em)',",
  "            transition: reduced ? 'none' : 'opacity 1.2s cubic-bezier(.16,1,.3,1) ' + (0.15 + i * 0.2) + 's, transform 1.2s cubic-bezier(.16,1,.3,1) ' + (0.15 + i * 0.2) + 's',",
  '          }}',
  '        >',
  '          {line}',
  '        </span>',
  '      ))}',
  '    </Tag>',
  '  );',
  '}',
  '',
  'export default GiantHeadline;',
  '',
].join('\n');

// 1.2.0 (2026-10-16, Pan de Casa): sin opacity-60 — bajaba el contraste a 2.3:1
// en todos los sitios; el color lo da el texto (o hsl(var(--on-veil)) sobre foto).
// 1.1.0: los corchetes los pone SÓLO el componente — si el texto ya
// los trae ("[ SCROLL ↓ ]") se quitan al pintar; antes salía [ [ SCROLL ↓ ] ].
const MONO_LABEL = [
  "import type { ReactNode } from 'react';",
  '',
  'interface MonoLabelProps {',
  '  children: ReactNode;',
  '  /** Texto en vertical (para el borde de una sección). Default false. */',
  '  vertical?: boolean;',
  '  /** Entre corchetes: [ TEXTO ]. Default true. El texto va SIN corchetes. */',
  '  brackets?: boolean;',
  '  className?: string;',
  '}',
  '',
  '/** Quita los corchetes que el texto ya traiga: los pone el componente. */',
  "const bare = (c: ReactNode) => (typeof c === 'string' ? c.replace(/^\\s*\\[\\s*/, '').replace(/\\s*\\]\\s*$/, '') : c);",
  '',
  '/** Etiqueta de "ficha técnica": mono, pequeña, mayúsculas espaciadas. */',
  "export function MonoLabel({ children, vertical = false, brackets = true, className = '' }: MonoLabelProps) {",
  '  return (',
  '    <span',
  '      className={"font-mono text-[10px] uppercase tracking-[0.2em] " + className}',
  "      style={vertical ? { writingMode: 'vertical-rl' } : undefined}",
  '    >',
  "      {brackets ? '[ ' : ''}{bare(children)}{brackets ? ' ]' : ''}",
  '    </span>',
  '  );',
  '}',
  '',
  'export default MonoLabel;',
  '',
].join('\n');

// 1.1.0 (2026-10-16): los corchetes los pone SÓLO el componente — si el texto ya
// los trae ("[ SCROLL ↓ ]") se quitan al pintar; antes salía [ [ SCROLL ↓ ] ].
const MONO_LABEL_V1_1 = [
  "import type { ReactNode } from 'react';",
  '',
  'interface MonoLabelProps {',
  '  children: ReactNode;',
  '  /** Texto en vertical (para el borde de una sección). Default false. */',
  '  vertical?: boolean;',
  '  /** Entre corchetes: [ TEXTO ]. Default true. El texto va SIN corchetes. */',
  '  brackets?: boolean;',
  '  className?: string;',
  '}',
  '',
  '/** Quita los corchetes que el texto ya traiga: los pone el componente. */',
  "const bare = (c: ReactNode) => (typeof c === 'string' ? c.replace(/^\\s*\\[\\s*/, '').replace(/\\s*\\]\\s*$/, '') : c);",
  '',
  '/** Etiqueta de "ficha técnica": mono, pequeña, mayúsculas espaciadas. */',
  "export function MonoLabel({ children, vertical = false, brackets = true, className = '' }: MonoLabelProps) {",
  '  return (',
  '    <span',
  '      className={"font-mono text-[10px] uppercase tracking-[0.2em] opacity-60 " + className}',
  "      style={vertical ? { writingMode: 'vertical-rl' } : undefined}",
  '    >',
  "      {brackets ? '[ ' : ''}{bare(children)}{brackets ? ' ]' : ''}",
  '    </span>',
  '  );',
  '}',
  '',
  'export default MonoLabel;',
  '',
].join('\n');

const MONO_LABEL_V1_0 = [
  "import type { ReactNode } from 'react';",
  '',
  'interface MonoLabelProps {',
  '  children: ReactNode;',
  '  /** Texto en vertical (para el borde de una sección). Default false. */',
  '  vertical?: boolean;',
  '  /** Entre corchetes: [ TEXTO ]. Default true. */',
  '  brackets?: boolean;',
  '  className?: string;',
  '}',
  '',
  '/** Etiqueta de "ficha técnica": mono, pequeña, mayúsculas espaciadas. */',
  "export function MonoLabel({ children, vertical = false, brackets = true, className = '' }: MonoLabelProps) {",
  '  return (',
  '    <span',
  '      className={"font-mono text-[10px] uppercase tracking-[0.2em] opacity-60 " + className}',
  "      style={vertical ? { writingMode: 'vertical-rl' } : undefined}",
  '    >',
  "      {brackets ? '[ ' : ''}{children}{brackets ? ' ]' : ''}",
  '    </span>',
  '  );',
  '}',
  '',
  'export default MonoLabel;',
  '',
].join('\n');

// 1.1.0 (2026-10-16): sin número real (pendiente) no se pinta nada.
const WHATSAPP = [
  "import { MessageCircle } from 'lucide-react';",
  '',
  'interface WhatsAppButtonProps {',
  "  /** Número con lada (siteInfo.whatsapp). null = pendiente: no se pinta. */",
  '  phone: string | null | undefined;',
  '  /** Mensaje con el que se abre el chat. */',
  '  message?: string;',
  "  /** Texto para lectores de pantalla. Default 'Escríbenos por WhatsApp'. */",
  '  label?: string;',
  '}',
  '',
  '/** Botón flotante de WhatsApp, abajo a la derecha. */',
  "export function WhatsAppButton({ phone, message = '', label = 'Escríbenos por WhatsApp' }: WhatsAppButtonProps) {",
  "  const digits = (phone ?? '').replace(/\\D/g, '');",
  '  if (!digits) return null;',
  "  const href = 'https://wa.me/' + digits + (message ? '?text=' + encodeURIComponent(message) : '');",
  '  return (',
  '    <a',
  '      href={href}',
  '      target="_blank"',
  '      rel="noopener noreferrer"',
  '      aria-label={label}',
  '      className="fixed bottom-5 right-5 z-50 grid h-14 w-14 place-items-center rounded-full shadow-lg transition-transform hover:scale-105"',
  "      style={{ background: '#25D366', color: '#fff' }}",
  '    >',
  '      <MessageCircle size={26} />',
  '    </a>',
  '  );',
  '}',
  '',
  'export default WhatsAppButton;',
  '',
].join('\n');

const WHATSAPP_V1_0 = [
  "import { MessageCircle } from 'lucide-react';",
  '',
  'interface WhatsAppButtonProps {',
  "  /** Número con lada, p. ej. '+52 222 123 4567'. Sólo cuentan los dígitos. */",
  '  phone: string;',
  '  /** Mensaje con el que se abre el chat. */',
  '  message?: string;',
  "  /** Texto para lectores de pantalla. Default 'Escríbenos por WhatsApp'. */",
  '  label?: string;',
  '}',
  '',
  '/** Botón flotante de WhatsApp, abajo a la derecha. */',
  "export function WhatsAppButton({ phone, message = '', label = 'Escríbenos por WhatsApp' }: WhatsAppButtonProps) {",
  "  const digits = phone.replace(/\\D/g, '');",
  '  if (!digits) return null;',
  "  const href = 'https://wa.me/' + digits + (message ? '?text=' + encodeURIComponent(message) : '');",
  '  return (',
  '    <a',
  '      href={href}',
  '      target="_blank"',
  '      rel="noopener noreferrer"',
  '      aria-label={label}',
  '      className="fixed bottom-5 right-5 z-50 grid h-14 w-14 place-items-center rounded-full shadow-lg transition-transform hover:scale-105"',
  "      style={{ background: '#25D366', color: '#fff' }}",
  '    >',
  '      <MessageCircle size={26} />',
  '    </a>',
  '  );',
  '}',
  '',
  'export default WhatsAppButton;',
  '',
].join('\n');

/**
 * @typedef {{ what: string, props: string, where: string, whenNot: string }} KitContract
 * @typedef {{ version: string, content: string, contract: KitContract }} KitVersion
 * @typedef {{ id: string, kit: string, path: string, importPath: string, version: string,
 *   content: string, contract: KitContract, requires: string[], history: KitVersion[] }} KitPiece
 */

/** @type {KitPiece[]} */
export const KIT_PIECES = [
  {
    id: 'firma/usePrefersReducedMotion', kit: 'firma', path: 'src/kits/firma/usePrefersReducedMotion.ts',
    importPath: '@/kits/firma/usePrefersReducedMotion', version: '1.0.0', content: HOOK_REDUCED, requires: [], history: [],
    contract: {
      what: 'Hook: true when the visitor asked the OS for reduced motion.',
      props: 'usePrefersReducedMotion(): boolean',
      where: 'Inside any custom animated component of the site.',
      whenNot: 'Not needed when using the other kit pieces (they already respect it).',
    },
  },
  {
    id: 'firma/Grain', kit: 'firma', path: 'src/kits/firma/Grain.tsx', importPath: '@/kits/firma/Grain',
    version: '1.0.0', content: GRAIN, requires: ['firma/usePrefersReducedMotion'], history: [],
    contract: {
      what: 'Film-grain texture fixed over the whole page (does not block clicks).',
      props: '<Grain opacity?={0.02-0.08} />',
      where: 'Once, in Layout.tsx (inside the root wrapper), never per section.',
      whenNot: 'Clean corporate, medical or minimal sites where texture would look dirty.',
    },
  },
  {
    id: 'firma/Cursor', kit: 'firma', path: 'src/kits/firma/Cursor.tsx', importPath: '@/kits/firma/Cursor',
    version: '1.0.0', content: CURSOR, requires: ['firma/usePrefersReducedMotion'], history: [],
    contract: {
      what: 'Custom cursor: thin ring or soft glow following the mouse. Off on touch screens and with reduced motion.',
      props: "<Cursor variant?='ring'|'glow' color?='css color' />",
      where: 'Once, in Layout.tsx.',
      whenNot: 'Shops, forms-heavy sites, dashboards/admin panels, or sites for older audiences.',
    },
  },
  {
    id: 'firma/Intro', kit: 'firma', path: 'src/kits/firma/Intro.tsx', importPath: '@/kits/firma/Intro',
    version: '1.0.0', content: INTRO, requires: ['firma/usePrefersReducedMotion'], history: [],
    contract: {
      what: 'Opening overlay shown once per session over the already-rendered page; skippable (click, Escape, [ Saltar ]).',
      props: "<Intro durationMs?={1500-3000} skipLabel?='Saltar' background?='css color'>{brand mark / name}</Intro>",
      where: 'Once, in Index.tsx (home only), as a sibling of the sections.',
      whenNot: 'Local businesses whose visitors need contact info fast (clinics, restaurants, services), shops, and any page other than home.',
    },
  },
  {
    id: 'firma/GiantHeadline', kit: 'firma', path: 'src/kits/firma/GiantHeadline.tsx', importPath: '@/kits/firma/GiantHeadline',
    // 1.1.0 (2026-10-14, direcciones de arte): baja el tamaño hasta que quepa la
    // palabra más larga (nunca "ODON-TOLOGÍA"), interlínea .95 en mayúsculas,
    // aire arriba para acentos en minúsculas, y `lang`.
    version: '1.1.0', content: GIANT_HEADLINE_V1_1, requires: ['firma/usePrefersReducedMotion'],
    history: [{
      version: '1.0.0', content: GIANT_HEADLINE,
      contract: {
        what: 'Huge headline in 1-3 short lines, each shifted right, with a slow entrance. The visual centerpiece of a hero.',
        props: "<GiantHeadline lines={['ESTUDIO','AGASTACHE']} offsetVw?={6} size?='clamp(...)' as?='h1'|'h2' className? />",
        where: 'The hero, usually anchored bottom-left over the media, not centered.',
        whenNot: 'Long headlines (more than ~3 words per line) or when the hero is a form or a product grid.',
      },
    }],
    contract: {
      what: 'Huge headline in 1-3 short lines, each shifted right, with a slow entrance. Shrinks so its longest word always fits the screen. The visual centerpiece of a hero.',
      props: "<GiantHeadline lines={['ESTUDIO','AGASTACHE']} uppercase?={false} lang?='es' offsetVw?={6} size?='clamp(...)' glyphWidth?={0.62} as?='h1'|'h2' className? />",
      where: 'The hero, usually anchored bottom-left over the media, not centered. Pass lang="es" on Spanish sites and uppercase when the direction writes headlines in capitals.',
      whenNot: 'Long headlines (more than ~3 words per line) or when the hero is a form or a product grid.',
    },
  },
  {
    id: 'firma/MonoLabel', kit: 'firma', path: 'src/kits/firma/MonoLabel.tsx', importPath: '@/kits/firma/MonoLabel',
    version: '1.2.0', content: MONO_LABEL, requires: [],
    history: [{
      version: '1.1.0', content: MONO_LABEL_V1_1,
      contract: {
        what: 'Small monospaced "spec sheet" label, uppercase and tracked, optionally bracketed (the component adds the brackets) or vertical.',
        props: '<MonoLabel vertical?={false} brackets?={true} className?>TEXT WITHOUT BRACKETS</MonoLabel>',
        where: 'Hero corners, section eyebrows, vertical text on a section edge.',
        whenNot: 'Body text or anything longer than ~6 words. Never a scroll indicator ("SCROLL ↓").',
      },
    }, {
      version: '1.0.0', content: MONO_LABEL_V1_0,
      contract: {
        what: 'Small monospaced "spec sheet" label, uppercase and tracked, optionally [ BRACKETED ] or vertical.',
        props: '<MonoLabel vertical?={false} brackets?={true} className?>TEXT</MonoLabel>',
        where: 'Hero corners, section eyebrows, scroll hints ([ SCROLL ↓ ]), vertical text on a section edge.',
        whenNot: 'Body text or anything longer than ~6 words.',
      },
    }],
    contract: {
      what: 'Small monospaced "spec sheet" label, uppercase and tracked, optionally bracketed (the component adds the brackets) or vertical.',
      props: '<MonoLabel vertical?={false} brackets?={true} className?>TEXT WITHOUT BRACKETS</MonoLabel>',
      where: 'Hero corners, section eyebrows, vertical text on a section edge.',
      whenNot: 'Body text or anything longer than ~6 words. Never a scroll indicator ("SCROLL ↓").',
    },
  },
  {
    id: 'whatsapp/WhatsAppButton', kit: 'whatsapp', path: 'src/kits/whatsapp/WhatsAppButton.tsx', importPath: '@/kits/whatsapp/WhatsAppButton',
    version: '1.1.0', content: WHATSAPP, requires: [],
    history: [{
      version: '1.0.0', content: WHATSAPP_V1_0,
      contract: {
        what: 'Floating WhatsApp button, bottom-right, opening a chat with an optional message.',
        props: "<WhatsAppButton phone={siteInfo.phone} message?='Hola, quiero información' label? />",
        where: 'Once, in Layout.tsx. Use the WhatsApp number from the request if it gives one, otherwise siteInfo.phone.',
        whenNot: 'When the site has no phone number.',
      },
    }],
    contract: {
      what: 'Floating WhatsApp button, bottom-right, opening a chat with an optional message. Renders nothing while the number is pending.',
      props: "<WhatsAppButton phone={siteInfo.whatsapp} message?='Hola, quiero información' label? />",
      where: 'Once, in Layout.tsx, ALWAYS with siteInfo.whatsapp from @/data/site (never a number written in code).',
      whenNot: 'Never pass a number that is not siteInfo.whatsapp.',
    },
  },
  // Kit "escena" (objetos visuales, 2026-10-15): src/services/kits/escena.js.
  ...ESCENA_PIECES,
  ...ESCENA2_PIECES,
  // Galería y rejilla de tarjetas (2026-10-18): src/services/kits/rejilla.js.
  ...REJILLA_PIECES,
  // Piezas de función (6E · E-A, 2026-10-31): src/services/kits/funcion.js.
  ...FUNCION_PIECES,
  // Firma con movimiento (6E · E-D): la elige el código según la forma del archivo (src/utils/signatureMotion.js).
  ...FIRMA_MOTION_PIECES,
];

// 2026-10-18 (K3c, Samuel): cada kit acepta los atributos nativos de su
// elemento raíz (style, id, aria-*…) y los pasa con {...rest}; MonoLabel suma
// tone="on-veil". La versión anterior queda en la historia (se reconoce y se
// actualiza en los proyectos que la tienen). Ver nativeProps.js.
for (const piece of KIT_PIECES) {
  const up = NATIVE_ROOT[piece.id];
  if (!up) continue;
  const [version, content, root] = up;
  piece.history = [{ version: piece.version, content: piece.content, contract: piece.contract }, ...(piece.history ?? [])];
  piece.content = typeof content === 'function' ? content(piece.content) : content;
  piece.version = version;
  piece.contract = {
    ...piece.contract,
    props: `${piece.contract.props}  (+ any native <${root}> attribute: style, id, aria-*, data-*)`,
  };
}
const monoLabel = KIT_PIECES.find((p) => p.id === 'firma/MonoLabel');
monoLabel.contract = {
  ...monoLabel.contract,
  props: `<MonoLabel vertical?={false} brackets?={true} tone?='inherit'|'on-veil' className?>TEXT WITHOUT BRACKETS</MonoLabel>  (+ any native <span> attribute)`,
  where: `${monoLabel.contract.where} Over a photo with a veil, use tone="on-veil" (never a hand-written color).`,
};

/**
 * Piezas "firma" que ofrece cada dirección de arte del brief (DESIGN.md).
 * Sólo se OFRECEN (contrato en el pedido); se copian si el código las importa.
 */
export const FIRMA_BY_DIRECTION = {
  'editorial-serif': ['firma/Grain', 'firma/GiantHeadline', 'firma/MonoLabel'],
  'dark-cinematic': ['firma/Grain', 'firma/Intro', 'firma/Cursor', 'firma/GiantHeadline', 'firma/MonoLabel'],
  'soft-organic': ['firma/Grain', 'firma/Cursor'],
  'bold-geometric': ['firma/GiantHeadline', 'firma/MonoLabel', 'firma/Cursor'],
  'minimal-swiss': ['firma/MonoLabel', 'firma/GiantHeadline'],
  'warm-institutional': [],
  'handmade-tender': ['firma/Grain'],
  'street-maximalist': ['firma/GiantHeadline', 'firma/Cursor'],
};

export const KIT_MANIFEST_PATH = 'src/kits/manifest.json';

// 2026-10-18 (K4, check 5f580031): BrandPhoto 1.3.0 acepta src como { src, alt }
// sin tronar (la IA lo pasa así de forma natural). La 1.2.0 queda en la historia.
{
  const bp = KIT_PIECES.find((p) => p.id === 'escena/BrandPhoto');
  bp.history = [{ version: bp.version, content: bp.content, contract: bp.contract }, ...(bp.history ?? [])];
  bp.version = '1.3.0';
  bp.content = brandPhotoV13(bp.content);
  bp.contract = { ...bp.contract, props: bp.contract.props.replace("src='…'", "src='…' (or { src, alt })") };
}

// 2026-10-29: BrandPhoto 1.4.0 — si la foto no carga (foto retirada, red lenta o bloqueada) queda un bloque del color suave de la marca
// y no el ícono de imagen rota. Mismas props y contrato. La 1.3.0 queda en la historia.
{
  const bp = KIT_PIECES.find((p) => p.id === 'escena/BrandPhoto');
  bp.history = [{ version: bp.version, content: bp.content, contract: bp.contract }, ...(bp.history ?? [])];
  bp.version = '1.4.0';
  const steps = [
    ["import type { ComponentPropsWithoutRef } from 'react';", "import { useState, type ComponentPropsWithoutRef } from 'react';"],
    ["  const src = typeof srcIn === 'string'", "  const [failed, setFailed] = useState(false);\n  const src = typeof srcIn === 'string'"],
    ["'block overflow-hidden ' + className}>", "'block overflow-hidden ' + className} style={failed ? { background: 'hsl(var(--brand-muted) / 0.25)' } : undefined}>"],
    ["      <img\n        src={src}", "      {!failed && (\n      <img\n        onError={() => setFailed(true)}\n        src={src}"],
    ["        style={{ filter: 'var(--photo-filter, none)', ...style }}\n      />\n", "        style={{ filter: 'var(--photo-filter, none)', ...style }}\n      />\n      )}\n"],
  ];
  for (const [a, b] of steps) {
    if (!bp.content.includes(a)) throw new Error('BrandPhoto 1.4.0: no se encontró ' + JSON.stringify(a.slice(0, 40)));
    bp.content = bp.content.replace(a, () => b);
  }
}

// 2026-10-28 (R3): GiantHeadline 1.3.0 — además del ancho, el titular ENTERO cabe en ~60 % del alto de la pantalla
// (Priority: 8 palabras ocupaban 3 pantallas). La 1.2.0 queda en la historia.
{
  const gh = KIT_PIECES.find((p) => p.id === 'firma/GiantHeadline');
  gh.history = [{ version: gh.version, content: gh.content, contract: gh.contract }, ...(gh.history ?? [])];
  gh.version = '1.3.0';
  const withHeightCap = [
    '  const [shown, setShown] = useState(reduced);',
    "  const [vp, setVp] = useState(() => ({ w: typeof window === 'undefined' ? 1366 : window.innerWidth, h: typeof window === 'undefined' ? 768 : window.innerHeight }));",
    "  useEffect(() => { const on = () => setVp({ w: window.innerWidth, h: window.innerHeight }); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on); }, []);",
    '  // Alto: el titular entero no pasa de ~60 % de la pantalla (1.4 = lo que se pierde al partir líneas).',
    "  const chars = Math.max(1, lines.join(' ').length);",
    '  const cap = Math.sqrt(((vp.w - 40) * vp.h * 0.6) / (chars * glyphWidth * (uppercase ? 0.95 : 0.85) * 1.4));',
  ].join('\n');
  gh.content = gh.content
    .replace('  const [shown, setShown] = useState(reduced);', () => withHeightCap)
    .replace("fontSize: 'min(' + size + ', ' + fit + ')'", () => "fontSize: 'min(' + size + ', ' + fit + ', ' + cap.toFixed(0) + 'px)'");
  gh.contract = { ...gh.contract, what: gh.contract.what.replace('always fits the screen.', 'fits the screen AND the whole headline stays within ~60% of the screen height.') };
}
