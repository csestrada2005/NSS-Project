// GENERADO POR WYRD desde src/data/site.json — no se edita a mano ni con IA.
// Los productos se cambian en "Datos del negocio" o pidiéndolo en el chat.
// Las secciones leen el catálogo SIEMPRE con useCatalog(): mañana puede venir
// de una base de datos sin que la sección cambie.
import { useMemo, useState } from 'react';
import { exampleProducts } from './catalog.examples';

export interface Product {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  category: string | null;
  /** Dirección de la foto (úsala tal cual: <ProductPhoto product={p} /> o src={p.photo}). */
  photo: string | null;
  photoAlt: string;
  /** La foto es ilustrativa (de banco), no la del producto real. */
  illustrative: boolean;
  /** Producto de ejemplo (el negocio aún no dio los suyos). */
  example: boolean;
  /** Tamaños o sabores; `price` null = el del producto. */
  variants: { name: string; price: number | null }[];
}

const REAL: Product[] = [];

const CURRENCY: { symbol: string; locale: string } | null = null;

/** "$15" con la moneda del país del negocio; sin país, sólo el número. null si no hay precio. */
export function formatPrice(price: number | null): string | null {
  if (price === null || price === undefined) return null;
  const n = price.toLocaleString(CURRENCY?.locale ?? 'es', { minimumFractionDigits: Number.isInteger(price) ? 0 : 2, maximumFractionDigits: 2 });
  return CURRENCY ? CURRENCY.symbol + n : n;
}

const EXAMPLES: Product[] = exampleProducts.slice(0, 4).map((p, i) => ({
  id: 'ejemplo-' + (i + 1), name: p.name, description: p.description ?? null, price: null,
  category: p.category ?? null, photo: typeof p.photo === 'string' ? p.photo : null, photoAlt: p.photoAlt ?? p.name,
  illustrative: !!p.photo, example: true, variants: [],
}));

/** El envío que definió el negocio (null = no dijo nada; cost y freeFrom null = se confirma). */
export const SHIPPING: { cost: number | null; freeFrom: number | null } | null = null;

/** Un producto del negocio por su id (el carrito guarda ids, nunca precios). */
export function productById(id: string): Product | undefined {
  return REAL.find((p) => p.id === id);
}

/** Precio de un producto con la variante elegida (la variante sin precio usa el del producto). */
export function unitPrice(p: Product, variant: string | null): number | null {
  const v = variant ? p.variants.find((x) => x.name === variant) : undefined;
  return v && v.price !== null ? v.price : p.price;
}

/** De dónde salen los productos que se ven: los del negocio o los de ejemplo. */
export const catalogSource: 'site' | 'examples' = REAL.length > 0 ? 'site' : 'examples';

/**
 * El catálogo para una sección: `products` (los visibles), `groups` por categoría
 * (una sola sin nombre si no hay categorías), y "Ver todos" a partir de `limit`.
 */
export function useCatalog(opts: { limit?: number } = {}) {
  const limit = opts.limit ?? 8;
  const all = REAL.length > 0 ? REAL : EXAMPLES;
  const [showAll, setShowAll] = useState(false);
  return useMemo(() => {
    const products = showAll ? all : all.slice(0, limit);
    const categories = [...new Set(all.map((p) => p.category).filter((c): c is string => !!c))];
    const groups = categories.length === 0
      ? [{ name: null as string | null, products }]
      : [...categories.map((c) => ({ name: c as string | null, products: products.filter((p) => p.category === c) })),
          { name: null as string | null, products: products.filter((p) => !p.category) }].filter((g) => g.products.length > 0);
    return { products, all, categories, groups, hiddenCount: all.length - products.length, showAll, setShowAll, loading: false, formatPrice };
  }, [all, limit, showAll]);
}
