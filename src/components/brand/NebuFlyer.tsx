import { useEffect, useRef, useState } from 'react';
import { WyrdOwl, type OwlState } from './WyrdOwl';
import './nebuFlyer.css';

/**
 * NebuFlyer — el búho de Wyrd paseando por su contenedor (2026-10-12, idea de
 * Samuel inspirada en Desktop Goose; dibujo y estados: WyrdOwl, de Samuel).
 *
 *  - Sin trabajo (`active` false): posado en la esquina inferior derecha,
 *    respirando y mirando ("idle"); si el usuario escribe, "listening".
 *  - Con trabajo (`active` true): vuela de un punto a otro de la caja, con
 *    pausas cortas en el aire, siempre en pose de vuelo ("flying").
 *
 * Reglas: el contenedor debe estar posicionado; nunca tapa clics; con
 * "reducir movimiento" se queda posado y quieto.
 */

/** Alto del búho posado respecto a su ancho (viewBox de WyrdOwl 780×1250). */
const OWL_RATIO = 1250 / 780;

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function NebuFlyer({
  size = 36,
  active = true,
  listening = false,
  className = '',
}: {
  size?: number;
  /** Wyrd está trabajando: vuela por la caja. */
  active?: boolean;
  /** El usuario está escribiendo (sólo cuenta posado). */
  listening?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0, dur: 0 });
  const [still] = useState(prefersReducedMotion);
  const flying = active && !still;

  useEffect(() => {
    const box = ref.current?.parentElement;
    if (!box) return;
    const bounds = () => ({
      w: Math.max(0, box.clientWidth - size),
      h: Math.max(0, box.clientHeight - size * OWL_RATIO),
    });
    const home = () => { const b = bounds(); return { x: b.w, y: b.h }; };

    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cur = { ...home() };

    if (!flying) {
      // Vuelve (o se queda) en su percha.
      setPos((p) => ({ ...cur, dur: p.x === 0 && p.y === 0 ? 0 : 1.2 }));
    } else {
      const speed = size * 2.4;
      const fly = () => {
        if (!alive) return;
        const b = bounds();
        const target = { x: Math.random() * b.w, y: Math.random() * b.h };
        const dur = Math.max(1.2, Math.hypot(target.x - cur.x, target.y - cur.y) / speed);
        setPos({ ...target, dur });
        cur = target;
        // Pausa corta en el aire antes del siguiente tramo.
        timer = setTimeout(fly, dur * 1000 + (Math.random() < 0.5 ? 600 + Math.random() * 1400 : 0));
      };
      timer = setTimeout(fly, 300);
    }

    // Si la caja cambia de tamaño, que no se quede fuera (ni lejos de su percha).
    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          if (!flying) { cur = home(); setPos({ ...cur, dur: 0.4 }); return; }
          const b = bounds();
          if (cur.x > b.w || cur.y > b.h) {
            cur = { x: Math.min(cur.x, b.w), y: Math.min(cur.y, b.h) };
            setPos({ ...cur, dur: 0.6 });
          }
        })
      : null;
    ro?.observe(box);

    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      ro?.disconnect();
    };
  }, [size, flying]);

  const state: OwlState = flying ? 'flying' : listening ? 'listening' : 'idle';

  return (
    <div
      ref={ref}
      className={`nebu-flyer ${className}`}
      data-mode={flying ? 'fly' : 'perch'}
      aria-hidden="true"
      style={{
        width: size,
        height: size * OWL_RATIO,
        transform: `translate(${pos.x}px, ${pos.y}px)`,
        transition: pos.dur > 0 ? `transform ${pos.dur}s cubic-bezier(.45,.05,.4,1)` : 'none',
      }}
    >
      <WyrdOwl state={state} size={size} title="" />
    </div>
  );
}

export default NebuFlyer;
