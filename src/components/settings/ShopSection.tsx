import { useEffect, useState } from 'react';
import { CreditCard, Trash2 } from 'lucide-react';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { SupabaseService } from '@/services/SupabaseService';

const input = 'w-full bg-muted border border-border rounded px-2 py-1.5 text-sm text-foreground focus:border-primary focus:outline-none';
const btn = 'px-3 py-1.5 bg-secondary hover:bg-accent text-foreground border border-border rounded text-sm transition-colors disabled:opacity-50';

type Product = { id: string; sku: string; name: string; price: string };
type Provider = 'mercadopago' | 'stripe';
type Delivery = 'biubox' | 'ninguno';
type Shop = { delivery?: Delivery; connected: boolean; nickname: string | null; userId: string | null; provider?: Provider; stripeConnected?: boolean; stripeAccount?: string | null; catalog: { id: string; sku: string; name: string; price: number }[]; shippingFee: number; maxQty?: number; rejected?: { id: string; number: string; error: string | null }[] };

/** BX3a/TG1 · Ajustes → Tienda: Wyrd cobra por el sitio con Mercado Pago o Stripe. Los precios de aquí son los que se cobran (nunca los del navegador). */
export function ShopSection({ projectId }: { projectId: string }) {
  const { t } = useForgeLang();
  const [shop, setShop] = useState<Shop | null>(null);
  const [token, setToken] = useState('');
  const [pick, setPick] = useState<Provider>('mercadopago');   // qué llave se está viendo (no cambia con qué cobra hasta conectar o elegir)
  const [rows, setRows] = useState<Product[]>([]);
  const [fee, setFee] = useState('0');
  const [maxQty, setMaxQty] = useState('50');
  const [delivery, setDelivery] = useState<Delivery>('biubox');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [tokenNote, setTokenNote] = useState<string | null>(null);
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
    setBusy(true); setTokenNote(null);
    try {
      const stripe = pick === 'stripe';
      const r = await call(stripe ? '/stripe' : '/token', method, method === 'PUT' ? (stripe ? { key: token } : { token }) : undefined);
      if (r.ok) { load(r.body); setToken(''); setTokenNote(t(method === 'PUT' ? 'shop.token.saved' : 'shop.token.removed')); }
      else setTokenNote(t(r.body.error === 'token_invalid' ? (pick === 'stripe' ? 'shop.stripe.invalid' : 'shop.token.invalid') : r.body.error === 'not_mexico' ? 'shop.token.notMexico' : r.body.error === 'unreachable' ? 'shop.token.unreachable' : 'shop.error'));
    } catch { setTokenNote(t('shop.error')); }
    setBusy(false);
  };
  const usePick = async () => {
    setBusy(true); setTokenNote(null);
    try {
      const r = await call('/provider', 'PUT', { provider: pick });
      if (r.ok) { load(r.body); setTokenNote(t('shop.provider.saved')); } else setTokenNote(t('shop.error'));
    } catch { setTokenNote(t('shop.error')); }
    setBusy(false);
  };
  const saveCatalog = async () => {
    setBusy(true); setNote(null);
    try {
      const r = await call('', 'PUT', { catalog: rows.map((p) => ({ ...p, price: Number(p.price) })), shippingFee: Number(fee), maxQty: Number(maxQty), delivery });
      if (r.ok) { load(r.body); setNote(t('shop.saved')); } else setNote(t(r.body.error === 'invalid' ? 'shop.invalid' : 'shop.error'));
    } catch { setNote(t('shop.error')); }
    setBusy(false);
  };
  const retry = async (orderId: string) => {
    setBusy(true); setNote(null);
    try {
      const r = await fetch(`${url}/orders/${orderId}/fulfill`, { method: 'POST', headers: { Authorization: await auth() } });
      const body = await r.json().catch(() => ({}));
      if (r.ok) { load(body); setNote(t('shop.rejected.done')); } else setNote(t('shop.error'));
    } catch { setNote(t('shop.error')); }
    setBusy(false);
  };
  const edit = (i: number, k: keyof Product, v: string) => setRows((old) => old.map((p, j) => (j === i ? { ...p, [k]: v } : p)));

  return (
    <div className="bg-background/50 rounded-lg p-4 border border-border space-y-3" data-testid="shop-section">
      <h3 className="text-lg font-semibold text-foreground flex items-center gap-2"><CreditCard size={20} />{t('shop.title')}</h3>
      <p className="text-sm text-muted-foreground">{t('shop.hint')}</p>
      {shop && <p className="text-sm text-foreground" role="status" data-testid="shop-status">{shop.provider === 'stripe'
        ? (shop.stripeConnected ? t('shop.stripe.on', { name: shop.stripeAccount ?? '—' }) : t('shop.off'))
        : (shop.connected ? t('shop.on', { name: shop.nickname ?? shop.userId ?? '—' }) : t('shop.off'))}</p>}
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('shop.provider.label')}>
        {(['mercadopago', 'stripe'] as const).map((p) => (
          <button key={p} role="radio" aria-checked={pick === p} onClick={() => { setPick(p); setToken(''); setTokenNote(null); }}
            className={`${btn} ${pick === p ? 'border-primary text-primary' : ''}`} data-testid={`shop-pick-${p}`}>{p === 'stripe' ? 'Stripe' : 'Mercado Pago'}</button>
        ))}
      </div>
      {(() => {
        const has = pick === 'stripe' ? shop?.stripeConnected : shop?.connected;
        return (
          <>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">{t(pick === 'stripe' ? 'shop.stripe.label' : 'shop.token.label')}</span>
              <input type="password" autoComplete="off" spellCheck={false} placeholder={pick === 'stripe' ? 'sk_live_… / sk_test_…' : 'APP_USR-… / TEST-…'} className={input} value={token} onChange={(e) => setToken(e.target.value)} data-testid="shop-token" />
            </label>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => saveToken('PUT')} disabled={busy || !token.trim()} className={btn} data-testid="shop-token-save">{t(has ? 'shop.token.replace' : 'shop.token.connect')}</button>
              {has && shop?.provider !== pick && <button onClick={usePick} disabled={busy} className={btn} data-testid="shop-use">{t('shop.provider.use', { name: pick === 'stripe' ? 'Stripe' : 'Mercado Pago' })}</button>}
              {has && <button onClick={() => saveToken('DELETE')} disabled={busy} className={btn}>{t('shop.token.remove')}</button>}
            </div>
          </>
        );
      })()}
      {tokenNote && <p role="status" className="text-xs text-muted-foreground">{tokenNote}</p>}

      <div className="space-y-2 pt-3 border-t border-border">
        <p className="text-sm font-medium text-foreground">{t('shop.products')}</p>
        <p className="text-xs text-muted-foreground">{t('shop.productsHint')}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-2">{t('shop.col.id')}</th><th className="py-1 pr-2">SKU</th><th className="py-1 pr-2">{t('shop.col.name')}</th><th className="py-1 pr-2">{t('shop.col.price')}</th><th /></tr></thead>
            <tbody>
              {rows.map((p, i) => (
                <tr key={i}>
                  {(['id', 'sku', 'name', 'price'] as const).map((k) => (
                    <td key={k} className="py-1 pr-2"><input aria-label={`${k} ${i + 1}`} className={input} inputMode={k === 'price' ? 'decimal' : undefined} value={p[k]} onChange={(e) => edit(i, k, e.target.value)} /></td>
                  ))}
                  <td className="py-1"><button aria-label={t('shop.removeRow')} className={btn} onClick={() => setRows((old) => old.filter((_, j) => j !== i))}><Trash2 size={14} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button className={btn} onClick={() => setRows((old) => [...old, { id: '', sku: '', name: '', price: '' }])} data-testid="shop-add">{t('shop.addRow')}</button>
        <div className="space-y-1" data-testid="shop-delivery">
          <span className="text-xs font-medium text-muted-foreground">{t('shop.delivery.label')}</span>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('shop.delivery.label')}>
            {(['biubox', 'ninguno'] as const).map((d) => (
              <button key={d} role="radio" aria-checked={delivery === d} onClick={() => setDelivery(d)}
                className={`${btn} ${delivery === d ? 'border-primary text-primary' : ''}`} data-testid={`shop-delivery-${d}`}>{t(`shop.delivery.${d}`)}</button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{t(`shop.delivery.${delivery}Hint`)}</p>
        </div>
        <label className={`block space-y-1 max-w-xs ${delivery === 'ninguno' ? 'opacity-50' : ''}`}>
          <span className="text-xs font-medium text-muted-foreground">{t('shop.fee')}</span>
          <input inputMode="decimal" className={input} value={fee} onChange={(e) => setFee(e.target.value)} data-testid="shop-fee" />
        </label>
        <label className="block space-y-1 max-w-xs">
          <span className="text-xs font-medium text-muted-foreground">{t('shop.maxQty')}</span>
          <input inputMode="numeric" className={input} value={maxQty} onChange={(e) => setMaxQty(e.target.value)} data-testid="shop-max-qty" />
        </label>
        <button onClick={saveCatalog} disabled={busy} className={btn} data-testid="shop-save">{t('common.save')}</button>
        {note && <p role="status" className="text-xs text-muted-foreground">{note}</p>}
      </div>

      {!!shop?.rejected?.length && (
        <div className="space-y-2 pt-3 border-t border-border" data-testid="shop-rejected">
          <p className="text-sm font-medium text-foreground">{t('shop.rejected.title')}</p>
          <p className="text-xs text-muted-foreground">{t('shop.rejected.hint')}</p>
          {shop.rejected.map((o) => (
            <div key={o.id} className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium text-foreground">{o.number}</span>
              <span className="text-muted-foreground flex-1 min-w-[10rem]">{o.error ?? '—'}</span>
              <button className={btn} disabled={busy} onClick={() => retry(o.id)}>{t('shop.rejected.retry')}</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
