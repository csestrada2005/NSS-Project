import { useEffect, useState } from 'react';
import { SupabaseService } from '@/services/SupabaseService';
import { EmptyNote } from '@/components/crm/EmptyNote';
import { StatusPill, type Tone } from '@/components/crm/StatusPill';
import { isRecentPending } from '@/components/crm/ClientOverview';

// BX3a (2026-12-23): ventas que Wyrd cobró por el sitio (Mercado Pago). Solo leer. Aparece si la tienda tiene Mercado Pago o ya hay ventas.
type Lang = 'en' | 'es';
type Order = { number: string; createdAt: string; status: 'pendiente' | 'pagado'; total: number; items: { name: string; qty: number }[]; buyer: { name: string | null; city: string | null; state: string | null };
  delivery?: 'biubox' | 'ninguno' | null; tracking?: string | null;
  warehouse?: { status: 'pendiente' | 'enviado' | 'rechazado' | 'cancelado'; error: string | null } | null };

const t = {
  title: { en: 'Sales', es: 'Ventas' },
  empty: { en: 'No sales yet. They will appear here when someone buys on your site.', es: 'Aún no hay ventas. Aparecerán aquí cuando alguien compre en tu sitio.' },
  error: { en: 'Could not load your sales.', es: 'No se pudieron cargar tus ventas.' },
  paid: { en: 'Paid', es: 'Pagado' },
  pending: { en: 'Payment pending', es: 'Pago pendiente' },
  whPending: { en: 'Sending to the warehouse', es: 'Enviando al almacén' }, whSent: { en: 'In the warehouse', es: 'En almacén' },
  whCanceled: { en: 'Canceled at the warehouse', es: 'Cancelado en el almacén' },
  noShipping: { en: 'No shipping', es: 'Sin envío' },
  track: { en: 'See tracking', es: 'Ver rastreo' },
  whRejected: { en: 'Not accepted', es: 'No lo aceptó' },
  last: { en: 'Last 50.', es: 'Últimas 50.' },
};

/** En qué va el envío de una venta; null si va al almacén y aún no hay nada que decir. */
function shipping(o: Order, lang: Lang): { tone: Tone; text: string } | null {
  if (!o.warehouse) return o.delivery === 'ninguno' ? { tone: 'idle', text: t.noShipping[lang] } : null;
  const w = o.warehouse.status;
  if (w === 'enviado') return { tone: 'ok', text: t.whSent[lang] };
  if (w === 'pendiente') return { tone: 'idle', text: t.whPending[lang] };
  if (w === 'cancelado') return { tone: 'bad', text: t.whCanceled[lang] };
  return { tone: 'bad', text: `${t.whRejected[lang]}${o.warehouse.error ? `: ${o.warehouse.error}` : ''}` };
}

export function ClientSales({ groupId, lang }: { groupId: string; lang: Lang }) {
  const [data, setData] = useState<{ enabled: boolean; orders: Order[] } | null | 'error'>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
        const res = await fetch(`/api/client/groups/${groupId}/shop/orders`, { headers: { Authorization } });
        if (!res.ok) throw new Error(String(res.status));
        const j = await res.json();
        if (live) setData(j);
      } catch { if (live) setData('error'); }
    })();
    return () => { live = false; };
  }, [groupId]);

  if (data === null) return null;   // sin parpadeo: casi ningún cliente tiene tienda
  if (data !== 'error' && !data.enabled) return null;
  const loc = lang === 'es' ? 'es-MX' : 'en-US';
  const money = (n: number) => n.toLocaleString(loc, { style: 'currency', currency: 'MXN' });
  // Intentos sin pagar de más de 24 h son carritos abandonados: no ensucian la lista de Ventas.
  const visibleOrders = data !== 'error' ? data.orders.filter((o) => o.status === 'pagado' || isRecentPending(o)) : [];
  return (
    <div className="space-y-3" data-testid="client-sales">
      <h3 className="text-sm font-semibold text-foreground">{t.title[lang]}</h3>
      {data === 'error' ? <EmptyNote>{t.error[lang]}</EmptyNote>
        : visibleOrders.length === 0 ? <EmptyNote>{t.empty[lang]}</EmptyNote>
        : (
          <>
            <p className="text-[13px] text-muted-foreground">{t.last[lang]}</p>
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {visibleOrders.map((o) => {
                const wh = shipping(o, lang);
                return (
                  <li key={o.number} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-base font-semibold text-foreground">{o.items.map((i) => `${i.qty} × ${i.name}`).join(', ') || '—'}</p>
                      <p className="text-[13px] text-muted-foreground">{[o.number, new Date(o.createdAt).toLocaleDateString(loc, { day: 'numeric', month: 'short', year: 'numeric' }),
                        o.buyer?.name, [o.buyer?.city, o.buyer?.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      <span className="text-base font-semibold text-foreground">{money(o.total)}</span>
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <StatusPill tone={o.status === 'pagado' ? 'ok' : 'warn'}>{o.status === 'pagado' ? t.paid[lang] : t.pending[lang]}</StatusPill>
                        {wh && <StatusPill tone={wh.tone}>{wh.text}</StatusPill>}
                      </div>
                      {o.tracking && /^https:\/\//.test(o.tracking) && <a href={o.tracking} target="_blank" rel="noopener noreferrer" className="text-[13px] font-semibold text-foreground underline underline-offset-4">{t.track[lang]}</a>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
    </div>
  );
}
