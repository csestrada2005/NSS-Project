import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/Skeleton';
import { SupabaseService } from '@/services/SupabaseService';
import { EmptyNote } from '@/components/crm/EmptyNote';

// BX1 (2026-12-23): almacén BiuBox en el panel del cliente. Solo aparece si el sitio del grupo tiene la llave conectada (Ajustes en Wyrd).
// Solo lee: seis listas de BiuBox por el servidor de Wyrd. Las columnas conocidas van primero; si BiuBox manda otras, se muestran igual.
type Lang = 'en' | 'es';
type Row = Record<string, unknown>;
const POLL_MS = 30_000;
const SECTIONS = ['orders', 'inventory', 'inbound', 'returns', 'invoices', 'activity'] as const;
type Section = (typeof SECTIONS)[number];

const t = {
  title: { en: 'Warehouse', es: 'Almacén' },
  orders: { en: 'Orders', es: 'Pedidos' },
  inventory: { en: 'Inventory', es: 'Inventario' },
  inbound: { en: 'Shipments to the warehouse', es: 'Envíos al almacén' },
  returns: { en: 'Returns', es: 'Devoluciones' },
  invoices: { en: 'Invoices', es: 'Facturas' },
  activity: { en: 'Activity', es: 'Actividad' },
  ordersHint: { en: 'Last 30 days.', es: 'Últimos 30 días.' },
  empty: { en: 'Nothing here yet.', es: 'Aún no hay nada aquí.' },
  more: { en: 'Show more', es: 'Ver más' },
  busy: { en: 'The warehouse is busy. Try again in {n} s.', es: 'El almacén está ocupado. Intenta en {n} s.' },
  busySoon: { en: 'The warehouse is busy. Try again in a few seconds.', es: 'El almacén está ocupado. Intenta en unos segundos.' },
  no_permission: { en: 'Your warehouse account does not allow viewing this.', es: 'Tu cuenta del almacén no permite ver esto.' },
  unavailable: { en: 'This section is not enabled in your warehouse account.', es: 'Esta sección no está habilitada en tu cuenta del almacén.' },
  key_invalid: { en: 'The connection with the warehouse stopped working. Ask the team to renew it.', es: 'La conexión con el almacén dejó de funcionar. Pide al equipo que la renueve.' },
  unreachable: { en: 'The warehouse is not responding. Try again in a few seconds.', es: 'El almacén no responde. Intenta en unos segundos.' },
  retry: { en: 'Try again', es: 'Reintentar' },
};

const LABELS: Record<string, { en: string; es: string }> = {
  number: { en: 'Number', es: 'Número' }, status: { en: 'Status', es: 'Estado' }, ordered_at: { en: 'Date', es: 'Fecha' },
  created_at: { en: 'Date', es: 'Fecha' }, ship_by_date: { en: 'Ship by', es: 'Salida límite' }, total: { en: 'Total', es: 'Total' },
  quantity: { en: 'Pieces', es: 'Piezas' }, carrier: { en: 'Carrier', es: 'Paquetería' }, tracking_number: { en: 'Tracking', es: 'Guía' },
  expected_arrival_date: { en: 'Expected', es: 'Llegada esperada' }, package_count: { en: 'Packages', es: 'Bultos' }, sku: { en: 'SKU', es: 'SKU' },
  name: { en: 'Product', es: 'Producto' }, available_quantity: { en: 'Available', es: 'Disponibles' }, order_number: { en: 'Order', es: 'Pedido' },
  type: { en: 'Type', es: 'Tipo' }, occurred_at: { en: 'Date', es: 'Fecha' }, channel: { en: 'Channel', es: 'Medio' },
  description: { en: 'What happened', es: 'Qué pasó' }, object_type: { en: 'About', es: 'Sobre' },
};
const COLUMNS: Record<Section, string[]> = {
  orders: ['number', 'ordered_at', 'status', 'quantity', 'total', 'carrier', 'tracking_number'],
  inventory: ['sku', 'name', 'available_quantity'],
  inbound: ['number', 'status', 'expected_arrival_date', 'package_count', 'quantity'],
  returns: ['number', 'order_number', 'status', 'created_at'],
  invoices: ['number', 'type', 'created_at', 'total'],
  activity: ['occurred_at', 'description', 'object_type', 'number', 'channel'],   // BX1 check: lo que BiuBox manda de verdad
};
const OBJECT_TYPE: Record<string, string> = { order: 'Pedido', inbound_shipment: 'Envío al almacén', return: 'Devolución', product: 'Producto', invoice: 'Factura', lot: 'Lote' };
const STATUS: Record<string, string> = {
  pending: 'Pendiente', allocated: 'Con inventario', out_of_stock: 'Sin existencias', picked: 'Surtido', packed: 'Empacado', shipped: 'Enviado',
  in_transit: 'En camino', delivered: 'Entregado', canceled: 'Cancelado', created: 'Registrado', received: 'Recibido', closed: 'Cerrado',
  expected: 'Por llegar', in_inspection: 'En revisión', completed: 'Terminada',
};
const isScalar = (v: unknown) => v === null || ['string', 'number', 'boolean'].includes(typeof v) || isMoney(v);
const isMoney = (v: unknown): v is { amount: number; currency: string } => !!v && typeof v === 'object' && typeof (v as any).amount === 'number' && typeof (v as any).currency === 'string';

/** La lista de una respuesta de BiuBox: la primera propiedad que es arreglo (orders, products, returns…). */
export function rowsOf(body: unknown): Row[] {
  if (!body || typeof body !== 'object') return [];
  const list = Object.values(body as Row).find(Array.isArray) as unknown[] | undefined;
  return (list ?? []).filter((r): r is Row => !!r && typeof r === 'object' && !Array.isArray(r));
}

/** Columnas: las conocidas que vienen en alguna fila; si ninguna, los primeros 6 datos simples de la primera fila. */
export function columnsFor(section: Section, rows: Row[]): string[] {
  const known = COLUMNS[section].filter((c) => rows.some((r) => r[c] !== undefined));
  if (known.length) return known;
  return Object.keys(rows[0] ?? {}).filter((k) => isScalar(rows[0][k])).slice(0, 6);
}

export function cellText(key: string, v: unknown, lang: Lang): string {
  if (v === null || v === undefined || v === '') return '—';
  if (isMoney(v)) return v.amount.toLocaleString(lang === 'es' ? 'es-MX' : 'en-US', { style: 'currency', currency: v.currency });
  if (typeof v === 'string' && key.endsWith('_at') && !Number.isNaN(Date.parse(v))) return new Date(v).toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' });
  if (key === 'status' && typeof v === 'string' && lang === 'es') return STATUS[v] ?? v;
  if (key === 'object_type' && typeof v === 'string' && lang === 'es') return OBJECT_TYPE[v] ?? v;
  if (typeof v === 'object') return '…';
  return String(v);
}

type Page = { rows: Row[]; next: string | null; wait: number };
type Fail = { error: string; retryAfter?: number | null };

async function getSection(groupId: string, section: Section, cursor?: string): Promise<Page | Fail> {
  const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
  const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  const res = await fetch(`/api/client/groups/${groupId}/biubox/${section}${q}`, { headers: { Authorization } });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) return { error: typeof j.error === 'string' ? j.error : 'unreachable', retryAfter: j.retryAfter ?? null };
  return { rows: rowsOf(j), next: typeof j.next_cursor === 'string' ? j.next_cursor : null, wait: Number(j.wait_seconds) || 0 };
}

function failText(f: Fail, lang: Lang) {
  if (f.error === 'busy') return f.retryAfter ? t.busy[lang].replace('{n}', String(f.retryAfter)) : t.busySoon[lang];
  const k = (['no_permission', 'unavailable', 'key_invalid'] as const).find((x) => x === f.error) ?? 'unreachable';
  return t[k][lang];
}

export function ClientWarehouse({ groupId, lang }: { groupId: string; lang: Lang }) {
  const [on, setOn] = useState(false);
  const [section, setSection] = useState<Section>('orders');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [fail, setFail] = useState<Fail | null>(null);
  const [loading, setLoading] = useState(false);
  const [waitUntil, setWaitUntil] = useState(0);
  const [, tick] = useState(0);
  const [reload, setReload] = useState(0);

  // BX2: cada 30 s (con la pestaña visible) pregunta a Wyrd —no a BiuBox— si llegó un aviso; si sí, recarga la lista abierta.
  const lastEvent = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const check = async () => {
      try {
        const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
        const res = await fetch(`/api/client/groups/${groupId}/biubox`, { headers: { Authorization } });
        const j = res.ok ? await res.json() : null;
        if (!live || !j) return;
        setOn(Boolean(j.linked && j.connected));
        const at = j.lastEventAt ?? null;
        if (lastEvent.current !== undefined && at !== lastEvent.current) setReload((n) => n + 1);
        lastEvent.current = at;
      } catch { /* sin almacén: la tarjeta no aparece; en el siguiente intento se vuelve a preguntar */ }
    };
    void check();
    const id = setInterval(() => { if (document.visibilityState === 'visible') void check(); }, POLL_MS);
    return () => { live = false; clearInterval(id); };
  }, [groupId]);

  useEffect(() => {
    if (!on) return;
    let live = true;
    setRows(null); setNext(null); setFail(null); setLoading(true);
    void getSection(groupId, section).then((r) => {
      if (!live) return;
      if ('error' in r) setFail(r); else { setRows(r.rows); setNext(r.next); setWaitUntil(Date.now() + r.wait * 1000); }
    }).catch(() => { if (live) setFail({ error: 'unreachable' }); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [on, groupId, section, reload]);

  // «Ver más» espera los segundos que pide BiuBox entre páginas.
  useEffect(() => {
    const ms = waitUntil - Date.now();
    if (ms <= 0) return;
    const id = setTimeout(() => tick((n) => n + 1), ms);
    return () => clearTimeout(id);
  }, [waitUntil]);

  const more = async () => {
    if (!next) return;
    setLoading(true); setFail(null);
    try {
      const r = await getSection(groupId, section, next);
      if ('error' in r) setFail(r); else { setRows((old) => [...(old ?? []), ...r.rows]); setNext(r.next); setWaitUntil(Date.now() + r.wait * 1000); }
    } catch { setFail({ error: 'unreachable' }); }
    setLoading(false);
  };

  if (!on) return null;
  const cols = columnsFor(section, rows ?? []);
  return (
    <div className="space-y-3" data-testid="client-warehouse">
      <h3 className="text-sm font-semibold text-foreground">{t.title[lang]}</h3>
      <div className="flex flex-wrap gap-2" role="tablist">
        {SECTIONS.map((s) => (
          <Button key={s} size="sm" role="tab" aria-selected={s === section} variant={s === section ? 'default' : 'outline'} onClick={() => setSection(s)}>{t[s][lang]}</Button>
        ))}
      </div>
      {section === 'orders' && <p className="text-xs text-muted-foreground">{t.ordersHint[lang]}</p>}
      {rows === null && !fail ? <Skeleton lines={3} />
        : rows && rows.length === 0 && !fail ? <EmptyNote>{t.empty[lang]}</EmptyNote>
        : rows && rows.length > 0 && (
          <div className="overflow-x-auto border border-border rounded-xl">
            <table className="w-full text-xs">
              <thead><tr className="text-left text-muted-foreground border-b border-border">{cols.map((c) => <th key={c} className="px-3 py-2 font-medium whitespace-nowrap">{LABELS[c]?.[lang] ?? c}</th>)}</tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={String(r.order_key ?? r.number ?? r.sku ?? i) + ':' + i} className="border-b border-border last:border-0">
                    {cols.map((c) => <td key={c} className="px-3 py-2 text-foreground whitespace-nowrap">{cellText(c, r[c], lang)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      {fail && (
        <div className="flex flex-wrap items-center gap-2">
          <EmptyNote>{failText(fail, lang)}</EmptyNote>
          {(fail.error === 'busy' || fail.error === 'unreachable') && <Button size="sm" variant="outline" onClick={() => (rows === null ? setReload((n) => n + 1) : void more())}>{t.retry[lang]}</Button>}
        </div>
      )}
      {next && !fail && <Button size="sm" variant="outline" onClick={more} loading={loading} disabled={Date.now() < waitUntil}>{t.more[lang]}</Button>}
    </div>
  );
}
