/**
 * Galería y rejilla de tarjetas (2026-10-18, bloque GALERÍA, Samuel).
 *
 * Pan de Casa: 7 tarjetas en 3 columnas con tamaños escritos a mano dejaban
 * huecos, y una tarjeta 2×2 con texto corto quedaba casi vacía. Ahora Wyrd
 * decide la forma y la IA sólo pone el contenido. Dos piezas, frontera clara:
 *
 *  - Gallery: SÓLO fotos (3 o más). La forma la declara la dirección en el
 *    catálogo (`grids.gallery`: asym 3 + (1 + 2) · rows a 12 columnas · hard
 *    con 2 px · panels a pantalla completa) y el revisor la escribe en `layout`.
 *    Con 3–4 fotos, una forma reducida. Radios del tema (rounded-lg). En móvil,
 *    una tira con imán que avanza sola y se pausa al tocar.
 *  - CardGrid: tarjetas con texto. Por defecto TODAS IGUALES y la última fila
 *    centrada (una tarjeta de texto ensanchada parece un error); sólo una
 *    tarjeta con foto se ensancha para cerrar su fila. `feature` (una
 *    destacada más grande) sólo si la dirección lo permite (`grids.feature`),
 *    con 3–7 tarjetas y si esa tarjeta trae foto: si no, rejilla igual.
 */

const GALLERY = String.raw`import { Children, useEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react';
import { BrandPhoto } from './BrandPhoto';
import { usePrefersReducedMotion } from '../firma/usePrefersReducedMotion';

export interface GalleryPhoto {
  src: string;
  /** Qué hay en la foto. */
  alt: string;
  /** Crédito real (Unsplash o el cliente). */
  credit?: { name: string; url?: string };
}

interface GalleryProps extends Omit<ComponentPropsWithoutRef<'section'>, 'children'> {
  photos: GalleryPhoto[];
  /** La pone Wyrd según la dirección de arte (no hace falta escribirla). */
  layout?: 'asym' | 'rows' | 'hard' | 'panels';
  /** Texto del crédito: "Foto: {name}". */
  creditLabel?: string;
}

type Cell = { span: 1 | 2 | 3 | 4 | 6; aspect: string };

// Celdas por forma en escritorio. Toda fila cierra al ras.
function cells(layout: NonNullable<GalleryProps['layout']>, n: number): Cell[] {
  if (layout === 'panels') return Array.from({ length: n }, () => ({ span: 6, aspect: 'aspect-[21/9]' }));
  if (layout === 'asym') {
    // 3 verticales 4:5 + (1 vertical + 1 panorámica a dos columnas), en grupos de 5.
    const out: Cell[] = [];
    let left = n;
    while (left > 0) {
      if (left >= 5 || left === 3) {
        out.push({ span: 2, aspect: 'aspect-[4/5]' }, { span: 2, aspect: 'aspect-[4/5]' }, { span: 2, aspect: 'aspect-[4/5]' });
        left -= 3;
        if (left >= 2) { out.push({ span: 2, aspect: 'aspect-[4/5]' }, { span: 4, aspect: '' }); left -= 2; }
      } else if (left === 4) {
        out.push({ span: 2, aspect: 'aspect-[4/5]' }, { span: 4, aspect: '' },
          { span: 4, aspect: '' }, { span: 2, aspect: 'aspect-[4/5]' });
        left = 0;
      } else if (left === 2) {
        out.push({ span: 2, aspect: 'aspect-[4/5]' }, { span: 4, aspect: '' });
        left = 0;
      } else {
        out.push({ span: 6, aspect: 'aspect-[21/9]' });
        left = 0;
      }
    }
    return out;
  }
  // rows / hard: filas de 3 con la misma proporción; lo que sobra llena su fila.
  const aspect = layout === 'hard' ? 'aspect-square' : 'aspect-[4/3]';
  // 4 fotos: 2 × 2 (forma reducida).
  if (n === 4) return Array.from({ length: 4 }, () => ({ span: 3, aspect: layout === 'hard' ? 'aspect-square' : 'aspect-[3/2]' }));
  const full = n - (n % 3);
  return Array.from({ length: n }, (_, i) => {
    if (i < full) return { span: 2, aspect };
    return n % 3 === 1 ? { span: 6, aspect: 'aspect-[21/9]' } : { span: 3, aspect: layout === 'hard' ? 'aspect-[2/1]' : 'aspect-[3/2]' };
  });
}

const SPAN: Record<number, string> = { 1: 'lg:col-span-1', 2: 'lg:col-span-2', 3: 'lg:col-span-3', 4: 'lg:col-span-4', 6: 'lg:col-span-6' };

/**
 * Galería de fotos (3 o más). Escritorio: la forma de la dirección; móvil: una
 * tira con imán que avanza sola y se pausa al tocar (o con "reducir movimiento").
 */
export function Gallery({ photos, layout = 'asym', creditLabel = 'Foto', className = '', ...rest }: GalleryProps) {
  const list = photos.filter((p) => p && p.src);
  const reduced = usePrefersReducedMotion();
  const strip = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const gap = layout === 'hard' ? 'gap-[2px]' : 'gap-4 lg:gap-6';
  const round = layout === 'hard' || layout === 'panels' ? 'rounded-none' : 'rounded-lg';

  useEffect(() => {
    if (reduced || paused || list.length < 2) return;
    const id = window.setInterval(() => {
      const el = strip.current;
      if (!el || el.offsetParent === null) return;
      const step = el.clientWidth * 0.82;
      const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4;
      el.scrollTo({ left: atEnd ? 0 : el.scrollLeft + step, behavior: 'smooth' });
    }, 4000);
    return () => window.clearInterval(id);
  }, [reduced, paused, list.length]);

  if (list.length < 3) return null;
  const layoutCells = cells(layout, list.length);
  const credit = (p: GalleryPhoto) => p.credit
    ? <figcaption className="mt-2 text-xs opacity-70">{creditLabel}: {p.credit.url ? <a href={p.credit.url} target="_blank" rel="noopener noreferrer" className="underline">{p.credit.name}</a> : p.credit.name}</figcaption>
    : null;

  return (
    <section {...rest} className={className}>
      {/* Escritorio: rejilla de 6 columnas con la forma de la dirección. */}
      <div className={'hidden lg:grid lg:grid-cols-6 ' + gap}>
        {list.map((p, i) => (
          // Sin proporción (la panorámica de asym): la foto no empuja la fila; toma el alto
          // de la vertical de al lado y las dos terminan al ras.
          <figure key={p.src + i} className={SPAN[layoutCells[i].span] + ' m-0' + (layoutCells[i].aspect ? '' : ' flex flex-col')}>
            {layoutCells[i].aspect
              ? <BrandPhoto src={p.src} alt={p.alt} className={layoutCells[i].aspect + ' w-full ' + round} />
              : <div className="relative min-h-0 flex-1"><BrandPhoto src={p.src} alt={p.alt} className={'absolute inset-0 h-full w-full ' + round} /></div>}
            {credit(p)}
          </figure>
        ))}
      </div>
      {/* Móvil y tableta: tira con imán. */}
      <div
        ref={strip}
        className={'flex lg:hidden snap-x snap-mandatory overflow-x-auto ' + gap}
        style={{ scrollbarWidth: 'none' }}
        onPointerDown={() => setPaused(true)}
        onTouchStart={() => setPaused(true)}
      >
        {Children.toArray(list.map((p, i) => (
          <figure key={p.src + i} className="m-0 w-[82%] shrink-0 snap-center">
            <BrandPhoto src={p.src} alt={p.alt} className={'aspect-[4/5] w-full ' + round} />
            {credit(p)}
          </figure>
        )))}
      </div>
    </section>
  );
}

export default Gallery;
`;

const CARD_GRID = String.raw`import { Children, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef, type ReactNode } from 'react';

interface CardGridProps extends ComponentPropsWithoutRef<'div'> {
  children: ReactNode;
  /** Columnas en escritorio (2–4). Default 3. */
  columns?: 2 | 3 | 4;
  /**
   * Una tarjeta destacada (la primera) más grande. Sólo cuando la dirección lo
   * permite (Wyrd lo quita si no); se aplica con 3–7 tarjetas y si esa tarjeta
   * trae foto. Si no, rejilla igual.
   */
  feature?: boolean;
}

// Destacada por número de tarjetas (escritorio, 3 columnas): toda fila cierra.
const FEATURE: Record<number, string> = {
  3: 'lg:col-span-2 lg:row-span-2',
  4: 'lg:col-span-3',
  5: 'lg:row-span-2',
  6: 'lg:col-span-2 lg:row-span-2',
  7: 'lg:col-span-3',
};

const BASIS: Record<number, string> = {
  2: 'md:basis-[calc((100%-1.5rem)/2)] lg:basis-[calc((100%-1.5rem)/2)]',
  3: 'md:basis-[calc((100%-1.5rem)/2)] lg:basis-[calc((100%-3rem)/3)]',
  4: 'md:basis-[calc((100%-1.5rem)/2)] lg:basis-[calc((100%-4.5rem)/4)]',
};

/**
 * Rejilla de tarjetas sin huecos. Tarjetas iguales; la última fila se centra.
 * Una tarjeta CON foto en la última fila se ensancha para cerrarla.
 */
export function CardGrid({ children, columns = 3, feature = false, className = '', ...rest }: CardGridProps) {
  const items = Children.toArray(children);
  const n = items.length;
  const ref = useRef<HTMLDivElement>(null);
  const [photos, setPhotos] = useState<boolean[]>([]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const next = Array.from(el.children).map((c) => !!c.querySelector('img, picture, video'));
    setPhotos((prev) => (prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next));
  }, [children]);

  const featured = feature && columns === 3 && n >= 3 && n <= 7 && photos[0] === true;
  if (featured) {
    return (
      <div {...rest} ref={ref} className={'flex flex-wrap justify-center gap-6 lg:grid lg:grid-cols-3 lg:auto-rows-fr ' + className}>
        {items.map((child, i) => (
          <div key={i} className={'flex basis-full md:basis-[calc((100%-1.5rem)/2)] [&>*]:w-full ' + (i === 0 ? 'md:basis-full ' + FEATURE[n] : '')}>
            {child}
          </div>
        ))}
      </div>
    );
  }
  // Con 2 o 4 columnas, la destacada (con foto) ocupa la fila entera arriba y
  // las demás siguen iguales debajo (la IA ya no tiene que fingirla con tamaños).
  const wide = feature && columns !== 3 && n >= 3 && n <= 7 && photos[0] === true;
  const start = wide ? 1 : 0;
  const m = n - start;
  const lastRow = (cols: number) => (i: number) => i >= start && m % cols !== 0 && i - start >= m - (m % cols);
  const lgLast = lastRow(columns);
  const mdLast = lastRow(2);
  return (
    <div {...rest} ref={ref} className={'flex flex-wrap justify-center gap-6 ' + className}>
      {items.map((child, i) => (
        <div
          key={i}
          className={wide && i === 0 ? 'flex basis-full [&>*]:w-full' : 'flex basis-full ' + BASIS[columns] + ' [&>*]:w-full' +
            (photos[i] && mdLast(i) ? ' md:grow' : ' md:grow-0') + (photos[i] && lgLast(i) ? ' lg:grow' : ' lg:grow-0')}
        >
          {child}
        </div>
      ))}
    </div>
  );
}

export default CardGrid;
`;

export const REJILLA_PIECES = [
  {
    id: 'escena/Gallery', kit: 'escena', path: 'src/kits/escena/Gallery.tsx', importPath: '@/kits/escena/Gallery',
    version: '1.0.0', content: GALLERY, requires: ['escena/BrandPhoto', 'firma/usePrefersReducedMotion'],
    contract: {
      what: 'A gallery of PHOTOS ONLY (3 or more): the art direction\'s own layout on desktop (Wyrd sets `layout`), a snapping strip that auto-advances on mobile, lazy-loaded responsive images, theme radii, credit captions only for photos that are NOT from the Approved Image Pool (pool photos are credited once, in the footer block).',
      props: "<Gallery photos={[{ src: '…', alt: 'what is in the photo', credit?: { name: 'Ana López', url?: '…' } }]} creditLabel?='Foto' id?='galeria' />",
      where: 'A gallery section of photos (the client\'s Gallery photos first, then the approved pool). Always this piece for a photo gallery: never hand-written grids with col-span/row-span for photos.',
      whenNot: 'Cards with text (use CardGrid); fewer than 3 photos (no gallery: use the photos in other sections). Never fill it with photos unrelated to the business.',
    },
  },
  {
    id: 'escena/CardGrid', kit: 'escena', path: 'src/kits/escena/CardGrid.tsx', importPath: '@/kits/escena/CardGrid',
    version: '1.0.0', content: CARD_GRID, requires: [],
    contract: {
      what: 'A grid of CARDS WITH TEXT (products, services, features) with no holes: equal cards, the last row centered; a card with a photo widens to close its row.',
      props: '<CardGrid columns?={2|3|4} feature?={true}>{items.map((it) => <article key={it.id} className="…">…</article>)}</CardGrid>',
      where: 'Any set of 3+ same-kind cards. Every card has the SAME structure and the same photo aspect: never size a card by its position (index === 0 ? … : …) — that is what `feature` does. `feature` (first card larger; with 2 or 4 columns it takes the whole first row) ONLY when that card has a real photo and there are 3–7 cards; Wyrd removes it where the art direction does not allow it.',
      whenNot: '1–2 cards (just lay them out); photos only (use Gallery); a layout the art direction defines otherwise (e.g. a numbered list of services, a 12-column asymmetric layout). Never mix card sizes by hand with col-span/row-span.',
    },
  },
];

/** Piezas que se ofrecen siempre con dirección fijada (como BrandPhoto). */
export const REJILLA_ALWAYS = ['escena/Gallery', 'escena/CardGrid'];

/**
 * BrandPhoto 1.3.0 (2026-10-18, check 5f580031): la IA pasó `src={product.photo}`
 * con un objeto { src, alt } y la página se cayó (`src.includes is not a
 * function`). Principio de los kits: aceptar lo natural sin tronar. `src` puede
 * ser la dirección o { src, alt }; sin dirección, no pinta nada.
 */
export function brandPhotoV13(v12) {
  const steps = [
    ['  src: string;\n  /** Obligatorio: qué se ve en la foto. */\n  alt: string;',
      '  /** La dirección de la foto; también acepta { src, alt } (p. ej. la foto de un producto). */\n  src: string | { src: string; alt?: string } | null | undefined;\n  /** Qué se ve en la foto. */\n  alt?: string;'],
    ['export function BrandPhoto({ src, alt, className', 'export function BrandPhoto({ src: srcIn, alt: altIn, className'],
    ['  const srcSet = src.includes(',
      "  const src = typeof srcIn === 'string' ? srcIn : srcIn && typeof srcIn === 'object' && typeof srcIn.src === 'string' ? srcIn.src : '';\n" +
      "  const alt = altIn ?? (srcIn && typeof srcIn === 'object' ? srcIn.alt ?? '' : '');\n" +
      '  if (!src) return null;\n' +
      '  const srcSet = src.includes('],
  ];
  let out = v12;
  for (const [a, b] of steps) {
    if (!out.includes(a)) throw new Error('BrandPhoto 1.3.0: no se encontró ' + JSON.stringify(a.slice(0, 40)));
    out = out.replace(a, b);
  }
  return out;
}

const PRODUCT_PHOTO = String.raw`import type { ComponentPropsWithoutRef } from 'react';
import { BrandPhoto } from './BrandPhoto';

interface ProductPhotoProps extends Omit<ComponentPropsWithoutRef<'img'>, 'src' | 'alt' | 'className'> {
  /** El producto tal como lo da useCatalog(): basta pasarlo completo. */
  product: { name: string; photo: string | null; photoAlt?: string | null };
  /** Clases del contenedor (proporción, esquinas). */
  className?: string;
  veil?: 'none' | 'left' | 'right' | 'bottom' | 'top' | 'full';
}

/** La foto de un producto del catálogo (la suya o la ilustrativa). Sin foto, nada. */
export function ProductPhoto({ product, className = '', ...rest }: ProductPhotoProps) {
  if (!product.photo) return null;
  return <BrandPhoto src={product.photo} alt={product.photoAlt || product.name} className={className} {...rest} />;
}

export default ProductPhoto;
`;

REJILLA_PIECES.push({
  id: 'escena/ProductPhoto', kit: 'escena', path: 'src/kits/escena/ProductPhoto.tsx', importPath: '@/kits/escena/ProductPhoto',
  version: '1.0.0', content: PRODUCT_PHOTO, requires: ['escena/BrandPhoto'],
  contract: {
    what: 'The photo of a catalog product (its own or the illustrative one): pass the whole product from useCatalog().',
    props: "<ProductPhoto product={p} className='aspect-[4/3] w-full rounded-lg' />",
    where: 'Every product card of a products/menu section.',
    whenNot: 'Photos that are not a catalog product (use BrandPhoto).',
  },
});
REJILLA_ALWAYS.push('escena/ProductPhoto');
