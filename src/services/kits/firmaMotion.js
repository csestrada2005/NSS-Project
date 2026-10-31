/**
 * Firma con movimiento (6E · E-D, 2026-10-31). Dos piezas del kit `firma`; la IA no escribe animaciones: el CÓDIGO elige la pieza según la
 * forma del archivo de la firma (src/utils/signatureMotion.js) y la IA solo la coloca donde dice la composición.
 *  - LineReveal: una imagen ancha (proporción 4:1 o más: una línea, una cenefa, un trazo) que se revela de izquierda a derecha al entrar en
 *    pantalla (clip-path, ~1.6 s, una sola vez). Con puntos tocables SOLO si el lector devolvió posiciones.
 *  - StrokeDraw: un SVG con trazos que se dibujan (stroke-dashoffset) al entrar en pantalla.
 * Reglas (las vigila server/kitCatalogSafety.test.js): con «reducir movimiento» se ven completas y quietas, una sola vez por visita, sin bucles y
 * sin bloquear el scroll.
 */

const LINE_REVEAL = String.raw`import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';

export interface RevealPoint {
  /** Posición del centro, en % del ancho (0–100). */
  x: number;
  /** Posición del centro, en % del alto (0–100). */
  y: number;
  label: string;
  href: string;
}

interface LineRevealProps extends Omit<ComponentPropsWithoutRef<'div'>, 'children'> {
  src: string;
  alt: string;
  /** Zonas tocables sobre la imagen: solo con posiciones reales (nunca adivinadas). */
  points?: RevealPoint[];
  /** Segundos que tarda en revelarse. Default 1.6. */
  duration?: number;
}

/** Una imagen ancha que se revela de izquierda a derecha al entrar en pantalla, una sola vez. */
export function LineReveal({ src, alt, points = [], duration = 1.6, className = '', style, ...rest }: LineRevealProps) {
  const reduced = usePrefersReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    // Con «reducir movimiento» (o sin observador) se ve completa y quieta.
    if (reduced) { setShown(true); return; }
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setShown(true); return; }
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setShown(true); io.disconnect(); }
    }, { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, [reduced]);

  return (
    <div {...rest} ref={ref} className={'relative w-full ' + className} style={style}>
      <img
        src={src}
        alt={alt}
        loading="lazy"
        className="block h-auto w-full select-none"
        style={{ clipPath: shown ? 'inset(0 0 0 0)' : 'inset(0 100% 0 0)', transition: reduced ? 'none' : 'clip-path ' + duration + 's ease-out' }}
      />
      {shown && points.map((p) => (
        <a
          key={p.label}
          href={p.href}
          aria-label={p.label}
          title={p.label}
          className="absolute block h-11 w-11 -translate-x-1/2 -translate-y-1/2 rounded-full focus-visible:outline focus-visible:outline-2"
          style={{ left: p.x + '%', top: p.y + '%' }}
        />
      ))}
    </div>
  );
}

export default LineReveal;
`;

const STROKE_DRAW = String.raw`import { useEffect, useRef, type ComponentPropsWithoutRef } from 'react';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';

const SHAPES = 'path, line, polyline, polygon, circle, rect, ellipse';

interface StrokeDrawProps extends ComponentPropsWithoutRef<'div'> {
  /** Segundos que tarda en dibujarse. Default 1.6. */
  duration?: number;
}

/** Un <svg> con trazos (en children): los trazos se dibujan al entrar en pantalla, una sola vez. */
export function StrokeDraw({ duration = 1.6, className = '', children, ...rest }: StrokeDrawProps) {
  const reduced = usePrefersReducedMotion();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    // Con «reducir movimiento» el dibujo se ve completo y quieto.
    if (!root || reduced) return;
    const shapes = Array.from(root.querySelectorAll<SVGGeometryElement>(SHAPES)).filter((s) => typeof s.getTotalLength === 'function');
    if (shapes.length === 0) return;
    const lengths = shapes.map((s) => { try { return s.getTotalLength(); } catch { return 0; } });
    shapes.forEach((s, i) => { s.style.strokeDasharray = String(lengths[i]); s.style.strokeDashoffset = String(lengths[i]); });
    const run = () => shapes.forEach((s) => { s.style.transition = 'stroke-dashoffset ' + duration + 's ease-out'; s.style.strokeDashoffset = '0'; });
    if (typeof IntersectionObserver === 'undefined') { run(); return; }
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { run(); io.disconnect(); }
    }, { threshold: 0.2 });
    io.observe(root);
    return () => io.disconnect();
  }, [reduced, duration]);

  return <div {...rest} ref={ref} className={className}>{children}</div>;
}

export default StrokeDraw;
`;

export const FIRMA_MOTION_PIECES = [
  {
    id: 'firma/LineReveal', kit: 'firma', path: 'src/kits/firma/LineReveal.tsx', importPath: '@/kits/firma/LineReveal',
    version: '1.0.0', content: LINE_REVEAL, requires: ['firma/usePrefersReducedMotion'], history: [],
    contract: {
      what: 'A wide image (4:1 or wider: a line, a border, a stroke) that reveals itself left to right when it enters the screen (clip-path, ~1.6s, once). With reduced motion it shows complete and still. Optional tappable points on top.',
      props: "<LineReveal src='…' alt='…' points?={[{ x: 12, y: 50, label: 'Salud', href: '#areas-1' }]} duration?={1.6} className? />",
      where: 'Where the composition places the signature, with the client file DESIGN.md names ("Signature file"). Pass `points` ONLY when DESIGN.md lists them (they come from the image reader, never guessed).',
      whenNot: 'Photos or any image narrower than 4:1; never invent points; never wrap it in another animation.',
    },
  },
  {
    id: 'firma/StrokeDraw', kit: 'firma', path: 'src/kits/firma/StrokeDraw.tsx', importPath: '@/kits/firma/StrokeDraw',
    version: '1.0.0', content: STROKE_DRAW, requires: ['firma/usePrefersReducedMotion'], history: [],
    contract: {
      what: 'Wraps an inline <svg> with strokes: the strokes draw themselves (stroke-dashoffset) when it enters the screen, once. With reduced motion it shows complete and still.',
      props: '<StrokeDraw duration?={1.6} className?><svg …>…</svg></StrokeDraw>',
      where: 'Only for a client SVG whose markup is available inline.',
      whenNot: 'Raster images (use LineReveal or nothing); SVGs with only filled shapes; never invent a drawing.',
    },
  },
];
