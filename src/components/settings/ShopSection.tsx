import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { SupabaseService } from '@/services/SupabaseService';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';

const input = 'w-full bg-muted border border-border px-2.5 py-1.5 text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed';
const btn = 'inline-flex items-center justify-center gap-1.5 h-8 px-3 bg-secondary/40 hover:bg-accent text-foreground border border-border hover:border-foreground/50 text-xs font-medium transition-colors disabled:opacity-50';

type Product = { id: string; sku: string; name: string; price: string };
type Provider = 'mercadopago' | 'stripe';
type Delivery = 'biubox' | 'ninguno';
type Shop = { delivery?: Delivery; connected: boolean; nickname: string | null; userId: string | null; provider?: Provider; stripeConnected?: boolean; stripeAccount?: string | null; catalog: { id: string; sku: string; name: string; price: number }[]; shippingFee: number; maxQty?: number; rejected?: { id: string; number: string; error: string | null }[] };

/** BX3a/TG1 · Ajustes → Tienda: Wyrd cobra por el sitio con Mercado Pago o Stripe. Los precios de aquí son los que se cobran (nunca los del navegador). */
export function ShopSection({ projectId }: { projectId: string }) {
  const { t, lang } = useForgeLang();
  const [shop, setShop] = useState<Shop | null>(null);
  const [token, setToken] = useState('');
  const [editingKey, setEditingKey] = useState(false);
  const [pick, setPick] = useState<Provider>('mercadopago');   // qué llave se está viendo (no cambia con qué cobra hasta conectar o elegir)
  const [rows, setRows] = useState<Product[]>([]);
  const [fee, setFee] = useState('0');
  const [maxQty, setMaxQty] = useState('50');
  const [delivery, setDelivery] = useState<Delivery>('biubox');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  const [tokenNote, setTokenNote] = useState<{ text: string; ok: boolean } | null>(null);
  const url = `/api/projects/${projectId}/shop`;
  const auth = async () => (await SupabaseService.getInstance().getAuthHeader()).Authorization;
  const load = (s: Shop) => {
    setShop(s);
    setPick(s.provider ?? 'mercadopago');
    setRows(s.catalog.map((p) => ({ ...p, price: String(p.price) })));
    setFee(String(s.shippingFee));
    setMaxQty(String(s.maxQty ?? 50));
    setDelivery(s.delivery ?? 'biubox');
  };

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const r = await fetch(url, { headers: { Authorization: await auth() } });
        if (r.ok && live) load(await r.json());
      } catch { /* sin lectura: queda vacío */ }
    })();
    return () => { live = false; };
  }, [url]);

  const call = async (path: string, method: 'PUT' | 'DELETE', body?: unknown) => {
    const r = await fetch(url + path, { method, headers: { 'Content-Type': 'application/json', Authorization: await auth() }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { ok: r.ok, body: await r.json().catch(() => ({})) };
  };
  const saveToken = async (method: 'PUT' | 'DELETE') => {
    if (method === 'DELETE') {
      const ok = await wyrdConfirm({
        message: lang === 'es'
          ? `¿Quitar la llave de ${pick === 'stripe' ? 'Stripe' : 'Mercado Pago'}? El sitio dejará de cobrar con ella.`
          : `Remove the ${pick === 'stripe' ? 'Stripe' : 'Mercado Pago'} key? The site will stop charging with it.`,
        confirmLabel: t('shop.token.remove'),
        danger: true,
      });
      if (!ok) return;
    }
    setBusy(true); setTokenNote(null);
    try {
      const stripe = pick === 'stripe';
      const r = await call(stripe ? '/stripe' : '/token', method, method === 'PUT' ? (stripe ? { key: token } : { token }) : undefined);
      if (r.ok) { load(r.body); setToken(''); setEditingKey(false); setTokenNote({ text: t(method === 'PUT' ? 'shop.token.saved' : 'shop.token.removed'), ok: true }); }
      else setTokenNote({ text: t(r.body.error === 'token_invalid' ? (pick === 'stripe' ? 'shop.stripe.invalid' : 'shop.token.invalid') : r.body.error === 'not_mexico' ? 'shop.token.notMexico' : r.body.error === 'unreachable' ? 'shop.token.unreachable' : 'shop.error'), ok: false });
    } catch { setTokenNote({ text: t('shop.error'), ok: false }); }
    setBusy(false);
  };
  const usePick = async () => {
    setBusy(true); setTokenNote(null);
    try {
      const r = await call('/provider', 'PUT', { provider: pick });
      if (r.ok) { load(r.body); setTokenNote({ text: t('shop.provider.saved'), ok: true }); }
      else setTokenNote({ text: t('shop.error'), ok: false });
    } catch { setTokenNote({ text: t('shop.error'), ok: false }); }
    setBusy(false);
  };
  const saveCatalog = async () => {
    setBusy(true); setNote(null);
    try {
      const r = await call('', 'PUT', { catalog: rows.map((p) => ({ ...p, price: Number(p.price) })), shippingFee: Number(fee), maxQty: Number(maxQty), delivery });
      if (r.ok) { load(r.body); setNote({ text: t('shop.saved'), ok: true }); }
      else setNote({ text: t(r.body.error === 'invalid' ? 'shop.invalid' : 'shop.error'), ok: false });
    } catch { setNote({ text: t('shop.error'), ok: false }); }
    setBusy(false);
  };
  const retry = async (orderId: string) => {
    setBusy(true); setNote(null);
    try {
      const r = await fetch(`${url}/orders/${orderId}/fulfill`, { method: 'POST', headers: { Authorization: await auth() } });
      const body = await r.json().catch(() => ({}));
      if (r.ok) { load(body); setNote({ text: t('shop.rejected.done'), ok: true }); }
      else setNote({ text: t('shop.error'), ok: false });
    } catch { setNote({ text: t('shop.error'), ok: false }); }
    setBusy(false);
  };
  const edit = (i: number, k: keyof Product, v: string) => setRows((old) => old.map((p, j) => (j === i ? { ...p, [k]: v } : p)));

  const activeConnected = shop ? (shop.provider === 'stripe' ? Boolean(shop.stripeConnected) : shop.connected) : false;
  const hasPick = pick === 'stripe' ? Boolean(shop?.stripeConnected) : Boolean(shop?.connected);
  const pickAccount = pick === 'stripe' ? (shop?.stripeAccount ?? '—') : (shop?.nickname ?? shop?.userId ?? '—');

  return (
    <div className="space-y-5" data-testid="shop-section">
      {/* Tarjeta 1: Cobro y llaves */}
      <div className="bg-card p-5 border border-border space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-border">
          <div>
            <h3 className="text-sm font-semibold text-foreground">{t('shop.title')}</h3>
            <p className="text-xs text-muted-foreground mt-0.5">{t('shop.hint')}</p>
          </div>
          {shop && (
            <p className={`inline-flex items-center gap-2 text-xs font-medium shrink-0 ${activeConnected ? 'text-emerald-700 dark:text-[#4CC38A]' : 'text-muted-foreground'}`} role="status" data-testid="shop-status">
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${activeConnected ? 'bg-[#4CC38A]' : 'bg-muted-foreground/40'}`} aria-hidden="true" />
              <span>
                {shop.provider === 'stripe'
                  ? (shop.stripeConnected ? t('shop.stripe.on', { name: shop.stripeAccount ?? '—' }) : t('shop.off'))
                  : (shop.connected ? t('shop.on', { name: shop.nickname ?? shop.userId ?? '—' }) : t('shop.off'))}
              </span>
            </p>
          )}
        </div>

        {/* Selector de pasarela */}
        <div className="flex gap-1 border-b border-border pb-px" role="radiogroup" aria-label={t('shop.provider.label')}>
          {(['mercadopago', 'stripe'] as const).map((p) => {
            const pConnected = p === 'stripe' ? Boolean(shop?.stripeConnected) : Boolean(shop?.connected);
            return (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={pick === p}
                onClick={() => { setPick(p); setToken(''); setEditingKey(false); setTokenNote(null); }}
                className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-medium border-b-2 -mb-px transition-colors ${
                  pick === p ? 'border-primary text-foreground font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
                data-testid={`shop-pick-${p}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${pConnected ? 'bg-[#4CC38A]' : 'bg-muted-foreground/30'}`} aria-hidden="true" />
                {p === 'stripe' ? 'Stripe' : 'Mercado Pago'}
              </button>
            );
          })}
        </div>

        {/* Indicador de llave guardada (oculta el campo y deja botón + para cambiarla) */}
        {hasPick && !editingKey ? (
          <div className="flex items-center justify-between gap-3 flex-wrap border border-border bg-muted/40 px-3.5 py-2.5">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-[#4CC38A]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#4CC38A] shrink-0" aria-hidden="true" />
                <span>{lang === 'es' ? 'Llave guardada' : 'Key saved'}</span>
                <span className="text-muted-foreground font-mono font-normal">••••••••</span>
              </div>
              <p className="text-xs text-muted-foreground truncate">
                {pick === 'stripe' ? 'Stripe' : 'Mercado Pago'} · {pickAccount}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {shop?.provider !== pick && (
                <button type="button" onClick={usePick} disabled={busy} className="nebu-cta h-8 px-3 text-xs font-semibold disabled:opacity-50" data-testid="shop-use">
                  {t('shop.provider.use', { name: pick === 'stripe' ? 'Stripe' : 'Mercado Pago' })}
                </button>
              )}
              <button
                type="button"
                onClick={() => { setEditingKey(true); setToken(''); setTokenNote(null); }}
                disabled={busy}
                className={btn}
                title={t('shop.token.replace')}
                aria-label={t('shop.token.replace')}
                data-testid="shop-token-add"
              >
                <Plus size={14} />
              </button>
              <button
                type="button"
                onClick={() => void saveToken('DELETE')}
                disabled={busy}
                className="inline-flex items-center h-8 px-2.5 text-xs text-muted-foreground hover:text-destructive border border-border hover:border-destructive/50 transition-colors disabled:opacity-50"
              >
                {t('shop.token.remove')}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">{t(pick === 'stripe' ? 'shop.stripe.label' : 'shop.token.label')}</span>
              <input type="password" autoComplete="off" spellCheck={false} placeholder={pick === 'stripe' ? 'sk_live_… / sk_test_…' : 'APP_USR-… / TEST-…'} className={input} value={token} onChange={(e) => setToken(e.target.value)} data-testid="shop-token" />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void saveToken('PUT')} disabled={busy || !token.trim()} className="nebu-cta h-8 px-3.5 text-xs font-semibold disabled:opacity-50" data-testid="shop-token-save">
                {t(hasPick ? 'shop.token.replace' : 'shop.token.connect')}
              </button>
              {hasPick && editingKey && (
                <button type="button" onClick={() => { setEditingKey(false); setToken(''); }} disabled={busy} className={btn}>
                  {t('common.cancel')}
                </button>
              )}
              {hasPick && shop?.provider !== pick && (
                <button type="button" onClick={usePick} disabled={busy} className={btn} data-testid="shop-use">
                  {t('shop.provider.use', { name: pick === 'stripe' ? 'Stripe' : 'Mercado Pago' })}
                </button>
              )}
            </div>
          </div>
        )}

        {tokenNote && (
          <p role="status" className={`text-xs ${tokenNote.ok ? 'text-emerald-700 dark:text-[#4CC38A]' : 'text-red-700 dark:text-red-400'}`}>
            {tokenNote.text}
          </p>
        )}
      </div>

      {/* Tarjeta 2: Catálogo y envíos */}
      <div className="bg-card p-5 border border-border space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{t('shop.products')}</h3>
          <p className="text-xs text-muted-foreground mt-0.5">{t('shop.productsHint')}</p>
        </div>

        {rows.length === 0 ? (
          <p className="border border-dashed border-border p-3 text-xs text-muted-foreground text-center">
            {lang === 'es' ? 'Aún no hay productos cargados. Agrega el primero abajo.' : 'No products yet. Add the first one below.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-muted-foreground border-b border-border">
                  <th className="py-1.5 pr-2 w-[22%]">{t('shop.col.id')}</th>
                  <th className="py-1.5 pr-2 w-[20%]">SKU</th>
                  <th className="py-1.5 pr-2 w-[38%]">{t('shop.col.name')}</th>
                  <th className="py-1.5 pr-2 w-[16%]">{t('shop.col.price')}</th>
                  <th className="w-9" />
                </tr>
              </thead>
              <tbody>
                {rows.map((p, i) => (
                  <tr key={i}>
                    {(['id', 'sku', 'name', 'price'] as const).map((k) => (
                      <td key={k} className="py-1.5 pr-2">
                        <input
                          aria-label={`${k} ${i + 1}`}
                          className={`${input} ${k === 'price' ? 'text-right tabular-nums' : ''}`}
                          inputMode={k === 'price' ? 'decimal' : undefined}
                          value={p[k]}
                          onChange={(e) => edit(i, k, e.target.value)}
                        />
                      </td>
                    ))}
                    <td className="py-1.5">
                      <button
                        type="button"
                        aria-label={t('shop.removeRow')}
                        className="inline-flex items-center justify-center w-8 h-8 text-muted-foreground hover:text-destructive border border-border hover:border-destructive/50 transition-colors"
                        onClick={() => setRows((old) => old.filter((_, j) => j !== i))}
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div>
          <button type="button" className={btn} onClick={() => setRows((old) => [...old, { id: '', sku: '', name: '', price: '' }])} data-testid="shop-add">
            <Plus size={13} />
            {t('shop.addRow')}
          </button>
        </div>

        <div className="space-y-2 pt-3 border-t border-border" data-testid="shop-delivery">
          <span className="block text-xs font-medium text-muted-foreground">{t('shop.delivery.label')}</span>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('shop.delivery.label')}>
            {(['biubox', 'ninguno'] as const).map((d) => (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={delivery === d}
                onClick={() => setDelivery(d)}
                className={`h-8 px-3 text-xs font-medium border transition-colors ${
                  delivery === d ? 'border-primary bg-primary/10 text-foreground font-semibold' : 'border-border bg-secondary/40 text-muted-foreground hover:text-foreground'
                }`}
                data-testid={`shop-delivery-${d}`}
              >
                {t(`shop.delivery.${d}`)}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{t(`shop.delivery.${delivery}Hint`)}</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md">
          <label className={`block space-y-1 ${delivery === 'ninguno' ? 'opacity-50' : ''}`}>
            <span className="text-xs font-medium text-muted-foreground">{t('shop.fee')}</span>
            <input
              inputMode="decimal"
              disabled={delivery === 'ninguno'}
              className={`${input} tabular-nums`}
              value={fee}
              onChange={(e) => setFee(e.target.value)}
              data-testid="shop-fee"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">{t('shop.maxQty')}</span>
            <input
              inputMode="numeric"
              className={`${input} tabular-nums`}
              value={maxQty}
              onChange={(e) => setMaxQty(e.target.value)}
              data-testid="shop-max-qty"
            />
          </label>
        </div>

        <div className="flex items-center gap-3 flex-wrap pt-1">
          <button type="button" onClick={saveCatalog} disabled={busy} className="nebu-cta h-9 px-4 text-sm font-semibold disabled:opacity-50" data-testid="shop-save">
            {t('common.save')}
          </button>
          {note && (
            <p role="status" className={`text-xs ${note.ok ? 'text-emerald-700 dark:text-[#4CC38A]' : 'text-red-700 dark:text-red-400'}`}>
              {note.text}
            </p>
          )}
        </div>
      </div>

      {/* Tarjeta 3 (condicional): Pedidos rechazados por el almacén */}
      {!!shop?.rejected?.length && (
        <div className="bg-card p-5 border border-destructive/40 space-y-3" data-testid="shop-rejected">
          <div>
            <p className="text-sm font-semibold text-foreground">{t('shop.rejected.title')}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{t('shop.rejected.hint')}</p>
          </div>
          <div className="divide-y divide-border">
            {shop.rejected.map((o) => (
              <div key={o.id} className="flex flex-wrap items-center gap-2 py-2 text-xs">
                <span className="font-mono font-semibold text-foreground">{o.number}</span>
                <span className="text-muted-foreground flex-1 min-w-[10rem]">{o.error ?? '—'}</span>
                <button type="button" className={btn} disabled={busy} onClick={() => retry(o.id)}>{t('shop.rejected.retry')}</button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
