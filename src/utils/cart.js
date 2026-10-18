/**
 * K5 (2026-10-18, Samuel): carrito de pedidos por WhatsApp, sin base de datos.
 *
 *  - Se ofrece UNA vez por proyecto al final de una generación (pregunta en el
 *    texto; un "sí" escrito la contesta) cuando hay productos reales con precio.
 *    También se instala si el usuario lo pide en el chat.
 *  - Wyrd escribe dos archivos (como SiteFact.tsx: no se editan ni con IA):
 *      src/components/Cart.tsx  — <AddToCart product={p} /> + la bolsita (se monta sola)
 *      src/data/checkout.ts     — el DESTINO del botón final. Hoy WhatsApp; con el
 *                                 módulo de tienda cambia sólo este archivo ("Pagar").
 *  - Ese "sí" es la evidencia de "pedidos" (nivel 1) en los textos del sitio.
 *  - Variantes y envío viven en site.json (formulario o chat con candado).
 */

export const CART_TSX_PATH = 'src/components/Cart.tsx';
export const CHECKOUT_PATH = 'src/data/checkout.ts';

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

/** "Agrega un carrito para pedidos por WhatsApp" (o el "sí" a la pregunta, que llega con ese texto). */
export function cartRequested(message) {
  const m = norm(message);
  return /\b(carrito|cart)\b/.test(m) && /whats\s?app|wasap|guasap/.test(m) &&
    !/\b(quita|quitar|elimina|eliminar|borra|borrar|sin|remove|delete)\b.{0,25}\b(carrito|cart)\b/.test(m);
}

/** ¿Se pregunta por el carrito? Nunca preguntado y con algún producto real con precio. */
export function cartOfferApplies(data) {
  if (!data || data.cart) return false;
  return (data.products ?? []).some((p) => p.price !== null || (p.variants ?? []).some((v) => v.price !== null));
}

export const CHECKOUT_TS = `// GENERADO POR WYRD — no se edita (ni a mano ni con IA).
// El DESTINO del carrito: qué pasa al pulsar el botón final. Hoy el pedido armado
// va al WhatsApp del negocio, que lo confirma y cobra por fuera (sin base de datos).
// Con el módulo de tienda cambia sólo este archivo; el carrito sigue igual.
import { siteLang, siteLinks } from '@/data/site';
import { formatPrice } from '@/data/catalog';
import type { Order } from '@/components/Cart';

const T = {
  es: {
    label: 'Enviar pedido por WhatsApp',
    missing: 'Falta tu WhatsApp (y tu país) para recibir pedidos',
    note: 'El negocio confirma tu pedido y la forma de pago por WhatsApp.',
    hello: 'Hola, quiero hacer este pedido:',
    subtotal: 'Subtotal', shipping: 'Envío', free: 'gratis', confirm: 'por confirmar', total: 'Total',
    noPrice: 'precio por confirmar', plus: '(más lo que está por confirmar)',
  },
  en: {
    label: 'Send order on WhatsApp',
    missing: 'Your WhatsApp (and country) is missing to receive orders',
    note: 'The business confirms your order and payment on WhatsApp.',
    hello: 'Hi, I would like to place this order:',
    subtotal: 'Subtotal', shipping: 'Delivery', free: 'free', confirm: 'to be confirmed', total: 'Total',
    noPrice: 'price to be confirmed', plus: '(plus what is to be confirmed)',
  },
}[siteLang];

const money = (n: number) => formatPrice(n) ?? String(n);

/** El mensaje que le llega al negocio. */
export function orderMessage(order: Order): string {
  const out = [T.hello];
  for (const i of order.items) {
    const price = i.unitPrice === null ? T.noPrice : money(i.unitPrice * i.qty);
    out.push('• ' + i.qty + ' × ' + i.name + (i.variant ? ' (' + i.variant + ')' : '') + ' — ' + price);
  }
  if (order.shipping.kind !== 'none') {
    out.push(T.subtotal + ': ' + money(order.subtotal));
    const s = order.shipping;
    out.push(T.shipping + ': ' + (s.kind === 'free' ? T.free : s.kind === 'confirm' ? T.confirm : money(s.cost)));
  }
  const open = order.unpriced || order.shipping.kind === 'confirm';
  out.push(T.total + ': ' + money(order.total) + (open ? ' ' + T.plus : ''));
  return out.join('\\n');
}

export const checkout = {
  label: T.label,
  /** null = listo. Con texto: en la vista previa se ve el aviso; publicado, el carrito no aparece. */
  missing: siteLinks.whatsapp ? null : T.missing,
  note: T.note,
  submit(order: Order): void {
    if (!siteLinks.whatsapp) return;
    window.open(siteLinks.whatsapp + '?text=' + encodeURIComponent(orderMessage(order)), '_blank', 'noopener,noreferrer');
  },
};
`;

export const CART_TSX = `// GENERADO POR WYRD — no se edita (ni a mano ni con IA).
// El carrito: <AddToCart product={p} /> en cada tarjeta de producto; la bolsita
// flotante se monta sola. Guarda ids y cantidades (los precios salen siempre del
// catálogo). Qué pasa al pulsar el botón final vive en @/data/checkout.
import { useEffect, useState, useSyncExternalStore, type ComponentPropsWithoutRef } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Plus, ShoppingBag, X } from 'lucide-react';
import { productById, unitPrice, formatPrice, SHIPPING, type Product } from '@/data/catalog';
import { siteLang } from '@/data/site';
import { checkout } from '@/data/checkout';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface OrderItem { id: string; name: string; variant: string | null; qty: number; unitPrice: number | null }
export interface Order {
  items: OrderItem[];
  subtotal: number;
  shipping: { kind: 'none' | 'free' | 'fixed' | 'confirm'; cost: number };
  total: number;
  /** Algún producto sin precio: el total no lo incluye. */
  unpriced: boolean;
}
interface Line { id: string; variant: string | null; qty: number }

const T = {
  es: {
    add: 'Agregar', added: 'Agregado', option: 'Opción', title: 'Tu pedido', close: 'Cerrar', less: 'Quitar uno',
    more: 'Agregar uno', subtotal: 'Subtotal', shipping: 'Envío', free: 'Gratis', confirm: 'Por confirmar',
    freeFrom: 'Envío gratis desde', total: 'Total', noPrice: 'Precio por confirmar', clear: 'Vaciar',
    open: (n: number) => 'Ver tu pedido (' + n + ')',
  },
  en: {
    add: 'Add', added: 'Added', option: 'Option', title: 'Your order', close: 'Close', less: 'Remove one',
    more: 'Add one', subtotal: 'Subtotal', shipping: 'Delivery', free: 'Free', confirm: 'To be confirmed',
    freeFrom: 'Free delivery from', total: 'Total', noPrice: 'Price to be confirmed', clear: 'Empty',
    open: (n: number) => 'See your order (' + n + ')',
  },
}[siteLang];

/** La vista previa de Wyrd (iframe srcdoc); el sitio publicado no. */
const IN_PREVIEW = typeof window !== 'undefined' && window.location.protocol === 'about:';
const KEY = 'wyrd-cart';
const round = (n: number) => Math.round(n * 100) / 100;
const money = (n: number) => formatPrice(n) ?? String(n);

function readLines(): Line[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((l): l is Line => !!l && typeof l.id === 'string' && Number.isInteger(l.qty) && l.qty > 0 && !!productById(l.id))
      .map((l) => ({ id: l.id, variant: typeof l.variant === 'string' ? l.variant : null, qty: Math.min(99, l.qty) }));
  } catch {
    return [];
  }
}

let lines: Line[] = readLines();
let owners: number[] = [];
let nextOwner = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

function setLines(next: Line[]) {
  lines = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* sin almacenamiento: vive en memoria */ }
  emit();
}

function changeQty(id: string, variant: string | null, delta: number) {
  const i = lines.findIndex((l) => l.id === id && l.variant === variant);
  if (i === -1) {
    if (delta > 0) setLines([...lines, { id, variant, qty: Math.min(99, delta) }]);
    return;
  }
  const qty = Math.min(99, lines[i].qty + delta);
  setLines(qty <= 0 ? lines.filter((_, j) => j !== i) : lines.map((l, j) => (j === i ? { ...l, qty } : l)));
}

/** El pedido con los precios de HOY del catálogo y el envío del negocio. */
export function buildOrder(list: Line[]): Order {
  const items: OrderItem[] = [];
  for (const l of list) {
    const p = productById(l.id);
    if (p) items.push({ id: p.id, name: p.name, variant: l.variant, qty: l.qty, unitPrice: unitPrice(p, l.variant) });
  }
  const subtotal = round(items.reduce((s, i) => s + (i.unitPrice ?? 0) * i.qty, 0));
  const shipping: Order['shipping'] = !SHIPPING ? { kind: 'none', cost: 0 }
    : SHIPPING.freeFrom !== null && subtotal >= SHIPPING.freeFrom ? { kind: 'free', cost: 0 }
    : SHIPPING.cost !== null ? { kind: SHIPPING.cost === 0 ? 'free' : 'fixed', cost: SHIPPING.cost }
    : { kind: 'confirm', cost: 0 };
  return { items, subtotal, shipping, total: round(subtotal + shipping.cost), unpriced: items.some((i) => i.unitPrice === null) };
}

/** Una sola bolsita aunque haya muchos botones: la pinta el primero montado. */
function useBagOwner(active: boolean): boolean {
  const [id] = useState(() => ++nextOwner);
  useEffect(() => {
    if (!active) return;
    owners = [...owners, id];
    emit();
    return () => { owners = owners.filter((o) => o !== id); emit(); };
  }, [active, id]);
  return useSyncExternalStore(subscribe, () => owners[0] === id, () => false);
}

export type AddToCartProps = { product: Product } & Omit<ComponentPropsWithoutRef<'button'>, 'onClick' | 'children'>;

/** Botón "Agregar" de una tarjeta de producto (con selector si tiene tamaños o sabores). */
export function AddToCart({ product, className, ...rest }: AddToCartProps) {
  // Los de ejemplo no se piden; sin destino listo, publicado no aparece (en la vista previa sí, con su aviso).
  const enabled = !product.example && (IN_PREVIEW || !checkout.missing);
  const owner = useBagOwner(enabled);
  const [variant, setVariant] = useState<string | null>(product.variants[0]?.name ?? null);
  const [added, setAdded] = useState(false);
  useEffect(() => {
    if (!added) return;
    const t = setTimeout(() => setAdded(false), 1400);
    return () => clearTimeout(t);
  }, [added]);
  if (!enabled) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {product.variants.length > 0 && (
        <select
          aria-label={T.option}
          value={variant ?? ''}
          onChange={(e) => setVariant(e.target.value)}
          className="h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground"
        >
          {product.variants.map((v) => (
            <option key={v.name} value={v.name}>
              {v.name}{v.price !== null && v.price !== product.price ? ' · ' + money(v.price) : ''}
            </option>
          ))}
        </select>
      )}
      <button
        type="button"
        {...rest}
        className={cn(buttonVariants({ size: 'sm' }), 'gap-1.5', className)}
        onClick={() => { changeQty(product.id, variant, 1); setAdded(true); }}
      >
        {added ? T.added : <><Plus size={14} aria-hidden="true" />{T.add}</>}
      </button>
      {owner && typeof document !== 'undefined' && createPortal(<CartBag />, document.body)}
    </div>
  );
}

function CartBag() {
  const list = useSyncExternalStore(subscribe, () => lines, () => lines);
  const [open, setOpen] = useState(false);
  const order = buildOrder(list);
  const count = list.reduce((s, l) => s + l.qty, 0);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  useEffect(() => { if (count === 0) setOpen(false); }, [count]);
  if (count === 0) return null;
  const s = order.shipping;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={T.open(count)}
        className="fixed bottom-24 right-5 z-50 flex h-14 items-center gap-2 rounded-full bg-primary px-5 text-primary-foreground shadow-lg transition-transform hover:scale-105"
      >
        <ShoppingBag size={20} aria-hidden="true" />
        <span aria-live="polite" className="text-sm font-semibold">{count}</span>
      </button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label={T.title} className="fixed inset-0 z-[60] flex justify-end bg-black/40" onClick={() => setOpen(false)}>
          <div className="flex h-full w-full max-w-sm flex-col bg-background text-foreground shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <p className="text-lg font-semibold">{T.title}</p>
              <button type="button" onClick={() => setOpen(false)} aria-label={T.close} className="rounded p-1 hover:bg-muted"><X size={18} /></button>
            </div>
            <ul className="flex-1 divide-y divide-border overflow-y-auto px-5">
              {order.items.map((i) => (
                <li key={i.id + '|' + (i.variant ?? '')} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{i.name}</p>
                    {i.variant && <p className="text-xs text-muted-foreground">{i.variant}</p>}
                    <p className="text-xs text-muted-foreground">{i.unitPrice === null ? T.noPrice : money(i.unitPrice)}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" aria-label={T.less} onClick={() => changeQty(i.id, i.variant, -1)} className="grid h-8 w-8 place-items-center rounded border border-border hover:bg-muted"><Minus size={14} /></button>
                    <span className="w-6 text-center text-sm tabular-nums">{i.qty}</span>
                    <button type="button" aria-label={T.more} onClick={() => changeQty(i.id, i.variant, 1)} className="grid h-8 w-8 place-items-center rounded border border-border hover:bg-muted"><Plus size={14} /></button>
                  </div>
                </li>
              ))}
            </ul>
            <div className="space-y-2 border-t border-border px-5 py-4 text-sm">
              {s.kind !== 'none' && (
                <>
                  <div className="flex justify-between"><span>{T.subtotal}</span><span>{money(order.subtotal)}</span></div>
                  <div className="flex justify-between">
                    <span>{T.shipping}</span>
                    <span>{s.kind === 'free' ? T.free : s.kind === 'confirm' ? T.confirm : money(s.cost)}</span>
                  </div>
                  {s.kind !== 'free' && SHIPPING?.freeFrom != null && (
                    <p className="text-xs text-muted-foreground">{T.freeFrom} {money(SHIPPING.freeFrom)}</p>
                  )}
                </>
              )}
              <div className="flex justify-between text-base font-semibold"><span>{T.total}</span><span>{money(order.total)}</span></div>
              {order.unpriced && <p className="text-xs text-muted-foreground">{T.noPrice}</p>}
              <p className="text-xs text-muted-foreground">{checkout.note}</p>
              <button
                type="button"
                disabled={!!checkout.missing}
                onClick={() => checkout.submit(order)}
                className={cn(buttonVariants({}), 'w-full')}
                style={checkout.missing ? { outline: '1.5px dashed currentColor', outlineOffset: -5, cursor: 'help' } : undefined}
                title={checkout.missing ?? undefined}
              >
                {checkout.label}
              </button>
              {checkout.missing && <p className="text-xs text-muted-foreground">{checkout.missing}</p>}
              <button type="button" onClick={() => setLines([])} className="w-full text-xs text-muted-foreground underline">{T.clear}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
`;
