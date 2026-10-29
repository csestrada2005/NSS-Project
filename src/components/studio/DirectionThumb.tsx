import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { currentDirection } from '@/utils/directionTheme.js';
import { FORM_THUMB_LAYOUT } from '@/utils/heroForms.js';
import type { DirectionOption } from '@/utils/directionProposal.js';

/**
 * Miniatura de una dirección de arte (2026-10-14, bloque 2b). Sin IA: piezas
 * fijas con los datos reales del brief (marca, frase, colores, una foto del
 * grupo verificado). Enseña la PORTADA característica de cada dirección, y sólo
 * lo que la generación sí entrega (mismas reglas que viajan al pedido):
 *  - editorial: foto atenuada, titular gigante abajo a la izquierda en líneas
 *    desplazadas, etiquetas mono en las esquinas;
 *  - cinematográfica: escena oscura, barra de cristal, titular a la izquierda,
 *    botón pastilla con brillo;
 *  - orgánica: texto a un lado, foto con forma suave al otro, botón pastilla;
 *  - geométrica: bloque de color con titular en mayúsculas casi a todo el
 *    ancho, foto rectangular dura, cinta corrida;
 *  - suiza: rejilla de 12 columnas, titular alineado a la izquierda, datos en
 *    mono a la derecha.
 * Un color de marca que no contrasta con el fondo nunca va como texto sobre él.
 * Lienzo fijo de 480×300 escalado al ancho de la tarjeta.
 */

const W = 480;
const H = 300;
// 2026-10-29: debajo de la portada asoma la siguiente sección (fotos reales del grupo verificado): se ve un sitio, no una tarjeta vacía.
const PEEK = 44;

export interface ThumbBrief {
  brandName: string;
  tagline: string;
  photoUrl?: string;
  /** Fotos que asoman bajo la portada (la sección siguiente). */
  peekPhotos?: string[];
  city?: string;
  phone?: string;
  hours?: string;
}

function useScale() {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setScale(el.clientWidth / W);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, scale };
}

/** Parte la frase en 1–3 líneas cortas para el titular. */
function headlineLines(text: string, max = 3): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 2) return [words.join(' ')];
  const per = Math.ceil(words.length / Math.min(max, Math.ceil(words.length / 2)));
  const out: string[] = [];
  for (let i = 0; i < words.length; i += per) out.push(words.slice(i, i + per).join(' '));
  return out.slice(0, max);
}

/** Tamaño que hace caber la palabra más larga (como GiantHeadline 1.1.0). */
function fitSize(text: string, max: number, width: number, glyph = 0.62): number {
  const longest = Math.max(1, ...text.split(/\s+/).map((w) => w.length));
  return Math.min(max, width / (longest * glyph));
}

export function DirectionThumb({ option, brief }: { option: DirectionOption; brief: ThumbBrief }) {
  const { ref, scale } = useScale();
  const spec = currentDirection(option.id).spec;
  const pair = spec.fonts[option.fontPair];
  const mono = pair.mono?.family ?? 'JetBrains Mono';
  const v = (name: string) => option.palette.find((p) => p.var === name)?.hsl ?? '0 0% 50%';
  const c = (name: string, a = 1) => `hsl(${v(name)} / ${a})`;
  const bg = c('--brand-bg');
  const fg = c('--brand-fg');
  const muted = c('--brand-muted');
  const primary = c('--brand-primary');
  const onPrimary = `hsl(${option.onPrimary})`;
  // Acento como texto sólo si contrasta con el fondo; si no, el gris de la dirección.
  const accentText = option.accentOnBg ? c('--brand-accent') : muted;
  const display: CSSProperties = {
    fontFamily: `'${pair.heading.family}', serif`,
    fontWeight: pair.heading.weights[pair.heading.weights.length - 1],
    letterSpacing: spec.theme.display.tracking,
    margin: 0,
    ...(pair.heading.width ? { fontStretch: `${pair.heading.width}%` } : {}),
  };
  const body: CSSProperties = { fontFamily: `'${pair.body.family}', sans-serif`, fontWeight: pair.body.weights[0] };
  const monoStyle: CSSProperties = { fontFamily: `'${mono}', monospace`, fontSize: 9, letterSpacing: '0.08em', textTransform: 'uppercase' };
  const headline = brief.tagline || brief.brandName;
  const peekPhotos = brief.peekPhotos ?? [];
  const peek = peekPhotos.length > 0 ? PEEK : 0;
  // Esquinas de la escala de la dirección (0 = xs … 7 = 4xl).
  const radius = (i: number) => Object.values(spec.theme.radius)[i] ?? '0px';
  // 6D-4b: con forma de portada elegida, la miniatura dibuja ESA forma (las de solo texto, sin foto).
  const form = option.heroForm;
  const layout = (form && FORM_THUMB_LAYOUT[form]) || spec.hero.layout;
  const photo = form && ['big_text', 'headline_with_offer', 'color_block', 'intro', 'tool', 'index_list', 'quiet_column'].includes(form) ? undefined : brief.photoUrl;

  let scene: ReactNode;
  // La portada sale de la MISMA definición que la regla para la IA (catálogo: hero.layout).
  switch (layout) {
    case 'bottom-left-shifted': {
      const lines = headlineLines(headline);
      const size = fitSize(headline, 46, W - 60);
      const ink = photo ? '#fff' : fg;
      scene = (
        <div style={{ position: 'absolute', inset: 0, background: bg, color: ink }}>
          {photo && (
            <>
              <img src={photo} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
              <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.5)' }} />
            </>
          )}
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, display: 'flex', justifyContent: 'space-between', padding: '12px 20px', borderBottom: `1px solid ${photo ? 'rgba(255,255,255,0.35)' : c('--brand-fg', 0.2)}`, ...body, fontSize: 11 }}>
            <span>{brief.brandName}</span>
            <span style={{ display: 'flex', gap: 14, alignItems: 'center' }}><Bar /><Bar /><Bar /></span>
          </div>
          <span style={{ ...monoStyle, position: 'absolute', top: 46, left: 20, color: photo ? 'rgba(255,255,255,0.8)' : accentText }}>[01]</span>
          {brief.city && <span style={{ ...monoStyle, position: 'absolute', top: 46, right: 20, color: photo ? 'rgba(255,255,255,0.8)' : accentText }}>{brief.city}</span>}
          <h3 lang="es" style={{ ...display, position: 'absolute', left: 20, right: 20, bottom: 22, fontSize: size, lineHeight: 0.85 }}>
            {lines.map((l, i) => (
              <span key={i} style={{ display: 'block', marginLeft: i * 26, paddingTop: '0.1em' }}>{l}</span>
            ))}
          </h3>
        </div>
      );
      break;
    }
    case 'center-scene': {
      const size = fitSize(headline, 30, W - 80);
      scene = (
        <div style={{ position: 'absolute', inset: 0, background: bg, color: fg, overflow: 'hidden' }}>
          {photo && (
            <>
              <img src={photo} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0.35 }} />
              <div style={{ position: 'absolute', inset: 0, background: `radial-gradient(ellipse at 50% 40%, transparent 20%, ${bg} 80%)` }} />
            </>
          )}
          <div style={{ position: 'absolute', top: 12, left: '50%', transform: 'translateX(-50%)', display: 'flex', gap: 14, alignItems: 'center', padding: '6px 14px', borderRadius: 999, background: c('--brand-fg', 0.06), border: `1px solid ${c('--brand-fg', 0.12)}`, backdropFilter: 'blur(8px)', ...body, fontSize: 10, zIndex: 2 }}>
            <span style={{ fontWeight: 600 }}>{brief.brandName}</span>
            <Bar /><Bar />
          </div>
          {/* El producto brilla al centro: luz difusa detrás, no un contorno. */}
          <div style={{ position: 'absolute', left: '50%', top: 58, width: 200, height: 150, transform: 'translateX(-50%)', borderRadius: '50%', background: `radial-gradient(circle, ${c('--brand-primary', 0.45)}, transparent 70%)`, filter: 'blur(18px)' }} />
          <div style={{ position: 'absolute', left: '50%', top: 56, width: 92, height: 150, transform: 'translateX(-50%)', borderRadius: radius(3), border: `1px solid ${c('--brand-fg', 0.15)}`, background: c('--brand-bg', 0.9), overflow: 'hidden', boxShadow: '0 20px 40px -12px rgba(0,0,0,0.8)' }}>
            {photo && <img src={photo} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: 0.85 }} />}
          </div>
          <div style={{ position: 'absolute', left: 40, right: 40, top: 220, textAlign: 'center' }}>
            <h3 lang="es" style={{ ...display, fontSize: size, lineHeight: 0.95 }}>{headline}</h3>
            <span style={{ display: 'inline-block', marginTop: 10, padding: '6px 16px', borderRadius: 999, background: primary, color: onPrimary, boxShadow: `0 0 20px ${c('--brand-primary', 0.45)}`, ...body, fontSize: 11, fontWeight: 600 }}>
              →
            </span>
          </div>
        </div>
      );
      break;
    }
    case 'split-soft-media': {
      const size = fitSize(headline, 28, 200);
      scene = (
        <div style={{ position: 'absolute', inset: 0, background: bg, color: fg }}>
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 20px', ...body, fontSize: 11 }}>
            <span style={{ fontWeight: 600 }}>{brief.brandName}</span>
            <span style={{ padding: '5px 12px', borderRadius: 999, background: primary, color: onPrimary, fontSize: 10, fontWeight: 600 }}>→</span>
          </div>
          <div style={{ position: 'absolute', left: 22, top: 78, width: 205 }}>
            <h3 lang="es" style={{ ...display, fontSize: size, lineHeight: 1.05 }}>{headline}</h3>
            {brief.city && <p style={{ ...body, fontSize: 11, color: muted, margin: '10px 0 0' }}>{brief.city}</p>}
            <span style={{ display: 'inline-block', marginTop: 14, padding: '8px 16px', borderRadius: 999, background: primary, color: onPrimary, ...body, fontSize: 11, fontWeight: 600 }}>
              →
            </span>
          </div>
          <div style={{ position: 'absolute', right: 22, top: 52, width: 200, height: 220, borderRadius: 24, background: c('--brand-muted', 0.18), boxShadow: `0 8px 24px ${c('--brand-fg', 0.08)}`, overflow: 'hidden' }}>
            {photo && <img src={photo} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
          </div>
        </div>
      );
      break;
    }
    case 'color-block-uppercase': {
      const upper = headline.toLocaleUpperCase('es');
      const size = fitSize(upper, 54, W - 40, 0.5);
      scene = (
        <div style={{ position: 'absolute', inset: 0, background: bg, color: fg }}>
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 30, background: fg, color: bg, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px', ...display, fontSize: 12, textTransform: 'uppercase' }}>
            <span>{brief.brandName}</span>
            <span style={{ display: 'flex', gap: 12 }}><Bar /><Bar /></span>
          </div>
          <div style={{ position: 'absolute', top: 30, left: 0, right: 0, height: 210, background: primary, color: onPrimary, padding: '18px 20px' }}>
            <h3 lang="es" style={{ ...display, fontSize: size, lineHeight: 0.95, textTransform: 'uppercase' }}>{upper}</h3>
          </div>
          {photo && (
            <img src={photo} alt="" style={{ position: 'absolute', right: 20, bottom: 30, width: 150, height: 96, objectFit: 'cover', filter: 'grayscale(1) contrast(1.1)', border: `2px solid ${fg}` }} />
          )}
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 30, background: fg, color: bg, display: 'flex', alignItems: 'center', gap: 18, whiteSpace: 'nowrap', overflow: 'hidden', padding: '0 12px', ...display, fontSize: 12, textTransform: 'uppercase' }}>
            {Array.from({ length: 6 }, (_, i) => <span key={i}>{brief.brandName} ●</span>)}
          </div>
        </div>
      );
      break;
    }
    default: {
      // grid-data
      const size = fitSize(headline, 28, 260);
      const data = [brief.phone, brief.city, brief.hours].filter(Boolean) as string[];
      scene = (
        <div style={{ position: 'absolute', inset: 0, background: bg, color: fg }}>
          <div style={{ position: 'absolute', inset: '0 20px', display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: 8, pointerEvents: 'none' }}>
            {Array.from({ length: 12 }, (_, i) => <div key={i} style={{ background: c('--brand-fg', 0.035) }} />)}
          </div>
          <div style={{ position: 'absolute', top: 0, left: 20, right: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 0', borderBottom: `1px solid ${c('--brand-fg', 0.15)}`, ...body, fontSize: 11 }}>
            <span style={{ fontWeight: 600 }}>{brief.brandName}</span>
            <span style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
              <Bar /><Bar />
              <span style={{ padding: '4px 10px', borderRadius: 2, background: primary, color: onPrimary, fontSize: 10 }}>→</span>
            </span>
          </div>
          <h3 lang="es" style={{ ...display, position: 'absolute', left: 20, top: 66, width: 270, fontSize: size, lineHeight: 1.05 }}>{headline}</h3>
          <div style={{ position: 'absolute', right: 20, top: 70, width: 130 }}>
            {(data.length > 0 ? data : ['—', '—', '—']).map((d, i) => (
              <div key={i} style={{ ...monoStyle, textTransform: 'none', color: i === 0 ? fg : muted, padding: '7px 0', borderTop: `1px solid ${c('--brand-fg', 0.15)}` }}>{d}</div>
            ))}
          </div>
        </div>
      );
    }
  }

  return (
    <div ref={ref} data-hero-layout={layout} style={{ position: 'relative', width: '100%', aspectRatio: `${W} / ${H + peek}`, overflow: 'hidden', borderRadius: 8, background: bg }}>
      <div style={{ position: 'absolute', top: 0, left: 0, width: W, height: H, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
        {scene}
      </div>
      {peek > 0 && (
        <div style={{ position: 'absolute', top: H * scale, left: 0, width: W, height: PEEK, transform: `scale(${scale})`, transformOrigin: 'top left', display: 'flex', gap: 10, padding: '10px 20px 0', background: bg, borderTop: `1px solid ${c('--brand-fg', 0.12)}` }}>
          {peekPhotos.map((u) => (
            <img key={u} src={u} alt="" style={{ flex: 1, minWidth: 0, height: 64, objectFit: 'cover', borderRadius: radius(2) }} />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Carga las letras de unas opciones (una hoja por pareja) y espera a que estén,
 * como mucho `timeoutMs`: así la miniatura no parpadea con la letra de respaldo.
 */
export async function loadDirectionFonts(options: DirectionOption[], hrefOf: (o: DirectionOption) => string, timeoutMs = 1500): Promise<void> {
  const families: string[] = [];
  for (const o of options) {
    const href = hrefOf(o);
    if (!document.head.querySelector(`link[data-direction-font="${CSS.escape(href)}"]`)) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.setAttribute('data-direction-font', href);
      document.head.appendChild(link);
    }
    const pair = currentDirection(o.id).spec.fonts[o.fontPair];
    families.push(pair.heading.family, pair.body.family);
  }
  if (!('fonts' in document)) return;
  const all = Promise.all([...new Set(families)].map((f) => document.fonts.load(`16px '${f}'`).catch(() => [])));
  await Promise.race([all, new Promise((r) => setTimeout(r, timeoutMs))]);
}

/** Enlace del menú sin texto: la miniatura no promete palabras que el sitio quizá no use. */
function Bar() {
  return <span style={{ display: 'inline-block', width: 26, height: 3, borderRadius: 2, background: 'currentColor', opacity: 0.55 }} />;
}
