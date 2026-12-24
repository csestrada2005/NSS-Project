import { useEffect, useState, type ReactNode } from 'react';
import { Globe, Package, ShoppingBag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SupabaseService } from '@/services/SupabaseService';

// CP1 (2026-12-24, Samuel: opción A + pestañas): «General» del panel del cliente. Una tarjeta por lo que el proyecto TIENE
// (página siempre; tienda y almacén solo si existen) con una frase y verde/naranja. Lee lo mismo que ya pide el panel.
type Lang = 'en' | 'es';
export type Tab = 'general' | 'page' | 'shop' | 'box';
export type ShopOrder = { number: string; createdAt: string; status: 'pendiente' | 'pagado'; total: number; items: { name: string; qty: number }[];
  warehouse?: { status: string } | null };
export type ShopData = { enabled: boolean; orders: ShopOrder[] };

const WEEK = 7 * 86_400_000;
const LOW_STOCK = 10;   // el mismo umbral que la tienda (server/shopStock.js)

const t = {
  page: { en: 'Your site', es: 'Tu página' },
  shop: { en: 'Your shop', es: 'Tu tienda' },
  box: { en: 'Your warehouse', es: 'Tu almacén' },
  live: { en: 'Working', es: 'Funcionando' },
  selling: { en: 'Selling', es: 'Vendiendo' },
  check: { en: 'Check this', es: 'Revisa esto' },
  ok: { en: 'All good', es: 'Todo bien' },
  waiting: { en: 'In progress', es: 'En preparación' },
  published: { en: 'Your site is published', es: 'Tu página está publicada' },
  notYet: { en: 'Your site is being prepared', es: 'Tu página se está preparando' },
  notYetHint: { en: 'You will see it here when the team publishes it.', es: 'La verás aquí cuando el equipo la publique.' },
  visits: { en: '{n} visits in the last 7 days.', es: '{n} visitas en los últimos 7 días.' },
  sold: { en: 'You sold {money} this week', es: 'Esta semana vendiste {money}' },
  orders: { en: '{n} paid orders', es: '{n} pedidos pagados' },
  order1: { en: '1 paid order', es: '1 pedido pagado' },
  pending: { en: '{n} waiting for payment', es: '{n} esperando pago' },
  last: { en: 'Last: {n} · {items} · {money}, {when}.', es: 'Último: {n} · {items} · {money}, {when}.' },
  low: { en: '{n} products are running out', es: '{n} productos se están acabando' },
  low1: { en: '1 product is running out', es: '1 producto se está acabando' },
  left: { en: '{name}: {n} left', es: '{name}: quedan {n}' },
  stockOk: { en: 'Your stock is fine', es: 'Tu inventario está bien' },
  products: { en: '{n} products in the warehouse.', es: '{n} productos en el almacén.' },
  sent: { en: '{n} orders shipped by the warehouse this week.', es: '{n} pedidos enviados por el almacén esta semana.' },
  sent1: { en: '1 order shipped by the warehouse this week.', es: '1 pedido enviado por el almacén esta semana.' },
  boxFail: { en: 'The warehouse did not answer', es: 'El almacén no respondió' },
  boxFailHint: { en: 'Try again in a few seconds.', es: 'Intenta en unos segundos.' },
  openSite: { en: 'Open my site', es: 'Abrir mi página' },
  seePage: { en: 'See my site', es: 'Ver mi página' },
  seeSales: { en: 'See my sales', es: 'Ver mis ventas' },
  seeStock: { en: 'See inventory', es: 'Ver inventario' },
};
const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));

async function getJson(path: string) {
  const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
  const res = await fetch(path, { headers: { Authorization } });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

/** Qué tiene el proyecto: tienda (con sus pedidos) y almacén conectado. Sin respuesta = no se muestra. */
export function useClientFeatures(groupId: string) {
  const [shop, setShop] = useState<ShopData | null>(null);
  const [box, setBox] = useState(false);
  useEffect(() => {
    let live = true;
    getJson(`/api/client/groups/${groupId}/shop/orders`).then((j) => { if (live && j?.enabled) setShop(j); }).catch(() => undefined);
    getJson(`/api/client/groups/${groupId}/biubox`).then((j) => { if (live) setBox(Boolean(j?.linked && j?.connected)); }).catch(() => undefined);
    return () => { live = false; };
  }, [groupId]);
  return { shop, box };
}

/** Ventas de los últimos 7 días: solo pagadas y no canceladas en el almacén. */
// shortcut: el servidor da los últimos 50 pedidos; con más de 50 por semana la suma se queda corta, entonces pedir un resumen al servidor.
export function weekSales(orders: ShopOrder[], now = Date.now()) {
  const week = orders.filter((o) => now - Date.parse(o.createdAt) <= WEEK);
  const paid = week.filter((o) => o.status === 'pagado' && o.warehouse?.status !== 'cancelado');
  return {
    total: paid.reduce((s, o) => s + o.total, 0),
    paid: paid.length,
    pending: week.filter((o) => o.status === 'pendiente').length,
    sent: paid.filter((o) => o.warehouse?.status === 'enviado').length,
    last: orders.find((o) => o.status === 'pagado') ?? null,
  };
}

/** Productos del almacén con 10 piezas o menos, el que menos tiene primero. */
export function lowStock(rows: Record<string, unknown>[]) {
  return rows
    .map((r) => ({ name: String(r.name ?? r.sku ?? ''), qty: Number(r.available_quantity) }))
    .filter((p) => p.name && Number.isFinite(p.qty) && p.qty <= LOW_STOCK)
    .sort((a, b) => a.qty - b.qty);
}

const Pill = ({ tone, children }: { tone: 'ok' | 'warn' | 'idle'; children: ReactNode }) => (
  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${tone === 'ok' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : tone === 'warn' ? 'bg-amber-500/15 text-amber-800 dark:text-amber-400' : 'bg-muted text-muted-foreground'}`}>
    <span className={`h-2 w-2 rounded-full ${tone === 'ok' ? 'bg-emerald-600' : tone === 'warn' ? 'bg-amber-600' : 'bg-muted-foreground'}`} />{children}
  </span>
);

const Card = ({ icon, title, pill, headline, detail, children, testId }: { icon: ReactNode; title: string; pill: ReactNode; headline: string; detail?: string; children: ReactNode; testId: string }) => (
  <section data-testid={testId} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5">
    <div className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-2 text-sm font-semibold text-foreground">{icon}{title}</span>
      {pill}
    </div>
    <p className="text-lg font-semibold leading-snug text-foreground">{headline}</p>
    {detail && <p className="text-sm text-muted-foreground">{detail}</p>}
    <div className="mt-auto flex flex-wrap gap-2 pt-1">{children}</div>
  </section>
);

type Props = {
  groupId: string; lang: Lang; shop: ShopData | null; box: boolean;
  published: boolean | undefined; siteUrl: string | null; onTab: (t: Tab) => void; tabs: boolean;
};

export function ClientOverview({ groupId, lang, shop, box, published, siteUrl, onTab, tabs }: Props) {
  const [visits, setVisits] = useState<number | null>(null);
  const [stock, setStock] = useState<{ low: { name: string; qty: number }[]; count: number } | 'error' | null>(null);
  const loc = lang === 'es' ? 'es-MX' : 'en-US';
  const money = (n: number) => n.toLocaleString(loc, { style: 'currency', currency: 'MXN' });

  useEffect(() => {
    let live = true;
    const day = (ago: number) => new Date(Date.now() - ago).toISOString().slice(0, 10);
    getJson(`/api/client/groups/${groupId}/visits?from=${day(6 * 86_400_000)}&to=${day(0)}`)
      .then((j) => { if (live && j?.countOn && j?.published) setVisits(Number(j.totals?.visits) || 0); }).catch(() => undefined);
    return () => { live = false; };
  }, [groupId]);

  useEffect(() => {
    if (!box) return;
    let live = true;
    // shortcut: solo la primera página del inventario de BiuBox; con catálogos muy grandes, pedir el resto con next_cursor.
    getJson(`/api/client/groups/${groupId}/biubox/inventory`).then((j) => {
      if (!live) return;
      const rows = (Object.values(j ?? {}).find(Array.isArray) ?? []) as Record<string, unknown>[];
      setStock({ low: lowStock(rows), count: rows.length });
    }).catch(() => { if (live) setStock('error'); });
    return () => { live = false; };
  }, [groupId, box]);

  const sales = shop ? weekSales(shop.orders) : null;
  const ago = (iso: string) => new Date(iso).toLocaleString(loc, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const go = (tab: Tab, label: string) => tabs && <Button size="sm" variant="outline" onClick={() => onTab(tab)}>{label}</Button>;

  return (
    <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(260px,1fr))]">
      <Card testId="overview-page" icon={<Globe size={18} aria-hidden="true" />} title={t.page[lang]}
        pill={published ? <Pill tone="ok">{t.live[lang]}</Pill> : <Pill tone="idle">{t.waiting[lang]}</Pill>}
        headline={published ? t.published[lang] : t.notYet[lang]}
        detail={published ? (visits !== null ? fill(t.visits[lang], { n: visits.toLocaleString(loc) }) : undefined) : t.notYetHint[lang]}>
        {published && siteUrl && <Button size="sm" asChild><a href={siteUrl} target="_blank" rel="noopener noreferrer">{t.openSite[lang]}</a></Button>}
        {go('page', t.seePage[lang])}
      </Card>

      {shop && sales && (
        <Card testId="overview-shop" icon={<ShoppingBag size={18} aria-hidden="true" />} title={t.shop[lang]}
          pill={<Pill tone="ok">{t.selling[lang]}</Pill>}
          headline={fill(t.sold[lang], { money: money(sales.total) })}
          detail={[
            sales.paid === 1 ? t.order1[lang] : fill(t.orders[lang], { n: sales.paid }),
            sales.pending ? fill(t.pending[lang], { n: sales.pending }) : '',
          ].filter(Boolean).join(' · ') + '.' + (sales.last ? ' ' + fill(t.last[lang], {
            n: sales.last.number, items: sales.last.items.map((i) => `${i.name} × ${i.qty}`).join(', '), money: money(sales.last.total), when: ago(sales.last.createdAt),
          }) : '')}>
          {go('shop', t.seeSales[lang])}
        </Card>
      )}

      {box && (
        <Card testId="overview-box" icon={<Package size={18} aria-hidden="true" />} title={t.box[lang]}
          pill={stock === 'error' || (stock && stock.low.length) ? <Pill tone="warn">{t.check[lang]}</Pill> : stock ? <Pill tone="ok">{t.ok[lang]}</Pill> : <Pill tone="idle">…</Pill>}
          headline={stock === 'error' ? t.boxFail[lang] : !stock ? '…' : stock.low.length === 1 ? t.low1[lang] : stock.low.length ? fill(t.low[lang], { n: stock.low.length }) : t.stockOk[lang]}
          detail={stock === 'error' ? t.boxFailHint[lang] : !stock ? undefined : [
            stock.low.length ? stock.low.slice(0, 3).map((p) => fill(t.left[lang], { name: p.name, n: p.qty })).join(' · ') + '.' : fill(t.products[lang], { n: stock.count }),
            sales?.sent === 1 ? t.sent1[lang] : sales?.sent ? fill(t.sent[lang], { n: sales.sent }) : '',
          ].filter(Boolean).join(' ')}>
          {go('box', t.seeStock[lang])}
        </Card>
      )}
    </div>
  );
}
