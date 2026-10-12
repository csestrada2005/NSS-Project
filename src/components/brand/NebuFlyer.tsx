import { useEffect, useRef, useState } from 'react';
import './nebuFlyer.css';

/**
 * NebuFlyer — Nebu de cuerpo completo, el compañero de Wyrd (2026-10-12, idea de
 * Samuel inspirada en Desktop Goose). Vuela por la caja de su contenedor, se
 * posa un rato, mira alrededor y vuelve a volar. Sólo el paseo: no arrastra
 * nada ni hace ruido.
 *
 * Reglas:
 *  - El contenedor debe estar posicionado (relative/absolute); Nebu vuela dentro
 *    de su caja y se recoloca si la caja cambia de tamaño.
 *  - Nunca tapa clics (pointer-events: none).
 *  - Con "reducir movimiento" se queda posado, sin aletear ni moverse.
 *
 * Dibujo: trazo blanco de marca, mismo lenguaje de línea que el búho del logo.
 */

type Mode = 'fly' | 'perch';

interface FlightState {
  x: number;
  y: number;
  /** Segundos de la transición hacia (x, y); 0 = sin transición. */
  dur: number;
  facing: 1 | -1;
  mode: Mode;
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function NebuFlyer({ size = 36, className = '' }: { size?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [flight, setFlight] = useState<FlightState>({ x: 0, y: 0, dur: 0, facing: 1, mode: 'perch' });
  const [still] = useState(prefersReducedMotion);

  useEffect(() => {
    const box = ref.current?.parentElement;
    if (!box) return;
    const bounds = () => ({
      w: Math.max(0, box.clientWidth - size),
      h: Math.max(0, box.clientHeight - size * 1.15),
    });
    let cur = { x: bounds().w * 0.85, y: bounds().h * 0.15 };
    setFlight((f) => ({ ...f, x: cur.x, y: cur.y, dur: 0 }));
    if (still) return;

    // Velocidad proporcional al tamaño: el grande cruza la pantalla igual de rápido.
    const speed = size * 2.4;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;

    const fly = () => {
      if (!alive) return;
      const b = bounds();
      const target = { x: Math.random() * b.w, y: Math.random() * b.h };
      const dur = Math.max(1.2, Math.hypot(target.x - cur.x, target.y - cur.y) / speed);
      setFlight({ ...target, dur, facing: target.x >= cur.x ? 1 : -1, mode: 'fly' });
      cur = target;
      timer = setTimeout(() => {
        if (Math.random() < 0.55) {
          setFlight((f) => ({ ...f, dur: 0, mode: 'perch' }));
          timer = setTimeout(fly, 2500 + Math.random() * 3500);
        } else {
          fly();
        }
      }, dur * 1000);
    };
    timer = setTimeout(fly, 1200);

    // Si la caja se achica, que no se quede fuera.
    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          const b = bounds();
          if (cur.x > b.w || cur.y > b.h) {
            cur = { x: Math.min(cur.x, b.w), y: Math.min(cur.y, b.h) };
            setFlight((f) => ({ ...f, ...cur, dur: 0.6 }));
          }
        })
      : null;
    ro?.observe(box);

    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      ro?.disconnect();
    };
  }, [size, still]);

  return (
    <div
      ref={ref}
      className={`nebu-flyer ${className}`}
      data-mode={still ? 'perch' : flight.mode}
      aria-hidden="true"
      style={{
        width: size,
        height: size * 1.15,
        transform: `translate(${flight.x}px, ${flight.y}px)`,
        transition: flight.dur > 0 ? `transform ${flight.dur}s cubic-bezier(.45,.05,.4,1)` : 'none',
      }}
    >
      <div className="nf-bob" style={{ transform: `scaleX(${flight.facing})` }}>
        <svg viewBox="0 0 120 138" width="100%" height="100%">
          <g className="nf-wing nf-wing-l">
            <path d="M34 62 C 16 54 4 66 6 82 C 16 76 24 78 32 86" />
            <path d="M14 70 C 18 72 22 75 26 79" />
          </g>
          <g className="nf-wing nf-wing-r">
            <path d="M86 62 C 104 54 116 66 114 82 C 104 76 96 78 88 86" />
            <path d="M106 70 C 102 72 98 75 94 79" />
          </g>
          <g className="nf-body">
            <path d="M60 34 C 83 34 92 56 90 78 C 88 100 76 112 60 112 C 44 112 32 100 30 78 C 28 56 37 34 60 34 Z" />
            <path d="M44 40 L 39 22 L 52 35" />
            <path d="M76 40 L 81 22 L 68 35" />
            <g className="nf-eyes">
              <circle cx="48" cy="58" r="10" />
              <circle cx="72" cy="58" r="10" />
              <g className="nf-pupils">
                <circle className="nf-pupil" cx="49" cy="58" r="3.2" />
                <circle className="nf-pupil" cx="73" cy="58" r="3.2" />
              </g>
            </g>
            <path d="M56.5 67 L 60 74 L 63.5 67" />
            <path d="M55 84 l 5 4 l 5 -4" />
            <path d="M47 93 l 5 4 l 5 -4" />
            <path d="M63 93 l 5 4 l 5 -4" />
          </g>
          <g className="nf-feet">
            <path d="M52 112 l -4 9 M52 112 l 0 10 M52 112 l 4 9" />
            <path d="M68 112 l -4 9 M68 112 l 0 10 M68 112 l 4 9" />
          </g>
        </svg>
      </div>
    </div>
  );
}

export default NebuFlyer;
