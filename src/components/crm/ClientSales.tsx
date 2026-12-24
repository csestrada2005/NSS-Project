import { useEffect, useState } from 'react';
import { SupabaseService } from '@/services/SupabaseService';
import { EmptyNote } from '@/components/crm/EmptyNote';

// BX3a (2026-12-23): ventas que Wyrd cobró por el sitio (Mercado Pago). Solo leer. Aparece si la tienda tiene Mercado Pago o ya hay ventas.
type Lang = 'en' | 'es';
type Order = { number: string; createdAt: string; status: 'pendiente' | 'pagado'; total: number; items: { name: string; qty: number }[]; buyer: { name: string | null; city: string | null; state: string | null };
  delivery?: 'biubox' | 'ninguno' | null;
  warehouse?: { status: 'pendiente' | 'enviado' | 'rechazado' | 'cancelado'; error: string | null } | null };

const t = {
  title: { en: 'Sales', es: 'Ventas' },
  empty: { en: 'No sales yet. They will appear here when someone buys on your site.', es: 'Aún no hay ventas. Aparecerán aquí cuando alguien compre en tu sitio.' },
  error: { en: 'Could not load your sales.', es: 'No se pudieron cargar tus ventas.' },
  paid: { en: 'Paid', es: 'Pagado' },
  pending: { en: 'Payment pending', es: 'Pago pendiente' },
  number: { en: 'Order', es: 'Pedido' }, date: { en: 'Date', es: 'Fecha' }, buyer: { en: 'Buyer', es: 'Comprador' },
  products: { en: 'Products', es: 'Productos' }, total: { en: 'Total', es: 'Total' }, status: { en: 'Status', es: 'Estado' },
  warehouse: { en: 'Warehouse', es: 'Almacén' },
  whPending: { en: 'Sending to the warehouse', es: 'Enviando al almacén' }, whSent: { en: 'In the warehouse', es: 'En almacén' },
  whCanceled: { en: 'Canceled at the warehouse', es: 'Cancelado en el almacén' },
  noShipping: { en: 'No shipping', es: 'Sin envío' },
  whRejected: { en: 'Not accepted', es: 'No lo aceptó' },
  last: { en: 'Last 50.', es: 'Últimas 50.' },
};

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
  return (
    <div className="space-y-3" data-testid="client-sales">
      <h3 className="text-sm font-semibold text-foreground">{t.title[lang]}</h3>
      {data === 'error' ? <EmptyNote>{t.error[lang]}</EmptyNote>
        : data.orders.length === 0 ? <EmptyNote>{t.empty[lang]}</EmptyNote>
        : (
          <>
            <p className="text-xs text-muted-foreground">{t.last[lang]}</p>
            <div className="overflow-x-auto border border-border rounded-xl">
              <table className="w-full text-xs">
                <thead><tr className="text-left text-muted-foreground border-b border-border">
                  {(['number', 'date', 'buyer', 'products', 'total', 'status', 'warehouse'] as const).map((k) => <th key={k} className="px-3 py-2 font-medium whitespace-nowrap">{t[k][lang]}</th>)}
                </tr></thead>
                <tbody>
                  {data.orders.map((o) => (
                    <tr key={o.number} className="border-b border-border last:border-0">
                      <td className="px-3 py-2 whitespace-nowrap">{o.number}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{new Date(o.createdAt).toLocaleDateString(loc, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                      <td className="px-3 py-2">{[o.buyer.name, [o.buyer.city, o.buyer.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || '—'}</td>
                      <td className="px-3 py-2">{o.items.map((i) => `${i.qty} × ${i.name}`).join(', ')}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{money(o.total)}</td>
                      <td className={`px-3 py-2 whitespace-nowrap ${o.status === 'pagado' ? 'text-emerald-500' : 'text-amber-500'}`}>{o.status === 'pagado' ? t.paid[lang] : t.pending[lang]}</td>
                      <td className={`px-3 py-2 ${o.warehouse?.status === 'rechazado' ? 'text-red-500' : ''}`}>{!o.warehouse ? (o.delivery === 'ninguno' ? t.noShipping[lang] : '—')
                        : o.warehouse.status === 'enviado' ? t.whSent[lang]
                        : o.warehouse.status === 'pendiente' ? t.whPending[lang]
                        : o.warehouse.status === 'cancelado' ? t.whCanceled[lang]
                        : `${t.whRejected[lang]}${o.warehouse.error ? `: ${o.warehouse.error}` : ''}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
    </div>
  );
}
