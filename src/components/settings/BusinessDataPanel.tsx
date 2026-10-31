import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle, X } from 'lucide-react';
import { platformService, type ProjectAsset } from '../../services/PlatformService';
import LoadingSquares from '../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import type { ForgeKey } from '@/i18n/forge/en';
import { useBusy } from '@/utils/busyRegistry';
import { AssetUploadButton } from '../studio/AssetUploadButton';
import { ProductsEditor, rowsFromProducts, productsFromRows, type ProductRow } from './ProductsEditor';
import { CATALOG_TS } from '@/utils/catalog.js';
import {
  parseSiteData, pendingFields, cleanSiteData, validateFact, noContactLeft, hoursToWeek, weekToHours,
  weekdayNames, SITE_JSON, SOCIAL_NETWORKS, type SiteData, type WeekDay,
} from '@/utils/siteData.js';

/**
 * Datos del negocio (K3, 2026-10-17): el dueño llena sus pendientes SIN IA
 * (no gasta créditos). Guardar escribe site.json y regenera site.ts; la vista
 * previa se actualiza sola. "No aplica" quita el dato (y su línea) del sitio;
 * el nombre no se puede marcar así.
 */
const SECTIONS = ['name', 'phone', 'whatsapp', 'email', 'address', 'hours', 'social', 'logo', 'privacy'] as const;
type Section = (typeof SECTIONS)[number];
const LOGO_ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml';
const SOCIAL_LABEL: Record<string, string> = {
  instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', x: 'X', linkedin: 'LinkedIn', youtube: 'YouTube',
};
const INPUT = 'w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-40';

const digits = (s: string | null | undefined) => String(s ?? '').replace(/\D/g, '');

/** 'hoursDays' va en Horario; 'country' / 'waCode' (el enlace de WhatsApp), en WhatsApp. */
const sectionOf = (f: string) => (f === 'hoursDays' ? 'hours' : f === 'country' || f === 'waCode' ? 'whatsapp' : f);

const weekdaysEqual = (week: WeekDay[]) =>
  week.slice(1, 5).every((d) => d.closed === week[0].closed && d.open === week[0].open && d.close === week[0].close);

export function BusinessDataPanel({ files, projectId, onSave }: {
  files?: Map<string, string>;
  projectId?: string | null;
  /** Escribe el site.json (y lo que se genera de él). Sin IA. */
  onSave?: (data: SiteData) => Promise<void>;
}) {
  const { t } = useForgeLang();
  const stored = useMemo(() => parseSiteData(files?.get(SITE_JSON)), [files]);
  const [draft, setDraft] = useState<SiteData | null>(stored);
  // Los pendientes primero, en el orden de cuando se abrió (no salta mientras se escribe).
  const [order] = useState<Section[]>(() => {
    const pending = new Set(pendingFields(stored).map(sectionOf));
    return [...SECTIONS.filter((s) => pending.has(s)), ...SECTIONS.filter((s) => !pending.has(s))];
  });
  const [week, setWeek] = useState<WeekDay[] | null>(() => hoursToWeek(stored?.hours ?? null));
  const [hoursTouched, setHoursTouched] = useState(false);
  const [sameWeekdays, setSameWeekdays] = useState(() => {
    const w = hoursToWeek(stored?.hours ?? null);
    return !!w && weekdaysEqual(w);
  });
  const [sameAsPhone, setSameAsPhone] = useState(() => !!stored?.whatsapp && digits(stored.whatsapp) === digits(stored.phone));
  const [dirty, setDirty] = useState(false);
  // "Cambios sin guardar" sólo si lo de la pantalla es distinto de lo guardado
  // (2026-10-19, Samuel: 40 → 4 → 40 avisaba sin haber cambios).
  const [changed, setChanged] = useState(false);
  useBusy('business', changed);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [images, setImages] = useState<ProjectAsset[]>([]);
  // El campo País de la sección WhatsApp no desaparece a media escritura ("M"
  // aún no es un país): una vez visible, se queda hasta guardar.
  const [countryShown, setCountryShown] = useState(false);
  // K4: productos (sólo proyectos que nacieron con catálogo; sin migrar los viejos).
  const hasCatalog = !!files?.has(CATALOG_TS);
  const [productRows, setProductRows] = useState<ProductRow[]>(() => rowsFromProducts(stored?.products));
  // Al guardar, Wyrd asigna las fotos ilustrativas: las filas se vuelven a leer de lo guardado.
  // K5: envío (lo usa el carrito). Texto tal cual lo escribe el dueño; site.json lo convierte.
  const shipFrom = (d: SiteData | null | undefined) => ({
    cost: d?.shipping?.cost == null ? '' : String(d.shipping.cost),
    freeFrom: d?.shipping?.freeFrom == null ? '' : String(d.shipping.freeFrom),
    confirm: !!d?.shipping && d.shipping.cost === null && d.shipping.freeFrom === null,
  });
  const [ship, setShip] = useState(() => shipFrom(stored));
  useEffect(() => {
    if (!dirty) {
      setProductRows(rowsFromProducts(stored?.products));
      setShip(shipFrom(stored));
    }
  }, [stored, dirty]);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    platformService.listAssets(projectId)
      .then((list) => { if (!cancelled) setImages(list.filter((a) => a.kind === 'image')); })
      .catch(() => { /* sin lista: queda "Subir logo" */ });
    return () => { cancelled = true; };
  }, [projectId]);

  if (!draft) {
    return (
      <div className="bg-background/50 rounded-lg p-4 border border-border text-sm text-muted-foreground">
        {t('business.legacy')}
      </div>
    );
  }

  const lang = draft.lang;
  const change = (next: Partial<SiteData>) => {
    setDraft((d) => (d ? { ...d, ...next } : d));
    setDirty(true);
    setStatus('idle');
  };
  const na = (field: string) => draft.notApplicable.includes(field);
  const toggleNa = (field: string) =>
    change({ notApplicable: na(field) ? draft.notApplicable.filter((f) => f !== field) : [...draft.notApplicable, field] });

  const effectiveWeek = (w: WeekDay[]) => (sameWeekdays ? w.map((d, i) => (i >= 1 && i <= 4 ? { ...w[0] } : d)) : w);
  // Sin ningún día abierto NO se guarda "cerrado todos los días" (sería falso):
  // el horario se queda como estaba, pendiente (2026-10-17, Samuel).
  const editedHours = hoursTouched && week ? weekToHours(effectiveWeek(week), lang) : null;
  const noOpenDay = hoursTouched && !!week && !editedHours && !na('hours');
  const compose = (): SiteData => cleanSiteData({
    ...draft,
    whatsapp: sameAsPhone ? draft.phone : draft.whatsapp,
    hours: editedHours ?? draft.hours,
    ...(hasCatalog ? { products: productsFromRows(productRows) } : {}),
    shipping: ship.cost.trim() || ship.freeFrom.trim() || ship.confirm
      ? { cost: ship.cost.trim() || null, freeFrom: ship.freeFrom.trim() || null } : null,
  } as SiteData);
  const composed = compose();
  const saved = stored ? cleanSiteData(stored) : null;
  // Sin productos guardados, la lista vacía del formulario es lo mismo.
  const differs = dirty && JSON.stringify(composed) !== JSON.stringify(saved && hasCatalog && !saved.products ? cleanSiteData({ ...saved, products: [] }) : saved);
  if (differs !== changed) setChanged(differs);
  const pendingList = pendingFields(composed);
  const pending = new Set(pendingList.map(sectionOf));
  const countryPending = pendingList.includes('country');
  const waCodePending = pendingList.includes('waCode');
  if ((countryPending || waCodePending) && !countryShown) setCountryShown(true);
  const errors: Record<string, string | null> = {
    phone: na('phone') ? null : validateFact('phone', draft.phone),
    whatsapp: na('whatsapp') || sameAsPhone ? null : validateFact('phone', draft.whatsapp),
    email: na('email') ? null : validateFact('email', draft.email),
    ...Object.fromEntries(SOCIAL_NETWORKS.map((n) => [n, na('social') ? null : validateFact('social', draft.social[n])])),
  };
  const hasErrors = Object.values(errors).some(Boolean);

  const save = async () => {
    if (!onSave || hasErrors) return;
    setStatus('saving');
    setMessage(null);
    try {
      await onSave(composed);
      setDraft(composed);
      setDirty(false);
      setCountryShown(false);
      setStatus('saved');
    } catch (e) {
      setStatus('error');
      setMessage(t('business.saveFailed', { message: e instanceof Error ? e.message : String(e) }));
    }
  };

  const setDay = (i: number, patch: Partial<WeekDay>) => {
    const base = week ?? hoursToWeek(null)!;
    setWeek(base.map((d, j) => (j === i ? { ...d, ...patch } : d)));
    setHoursTouched(true);
    setDirty(true);
    setStatus('idle');
  };

  const errorText = (field: string) => errors[field]
    ? <p className="mt-1 text-xs text-red-400">{t(`business.error.${errors[field]}` as ForgeKey)}</p>
    : null;

  const section = (id: Section, label: string, body: ReactNode, canBeNa = true) => (
    <div key={id} data-section={id} className="bg-background/50 rounded-lg p-4 border border-border">
      <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
        <p className="text-sm font-semibold text-foreground flex items-center gap-2">
          {label}
          {pending.has(id) && (
            <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30">
              {t('business.pending')}
            </span>
          )}
        </p>
        {canBeNa && (
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
            <input type="checkbox" checked={na(id)} onChange={() => toggleNa(id)} />
            {t('business.notApplicable')}
          </label>
        )}
      </div>
      <fieldset disabled={canBeNa && na(id)} className="disabled:opacity-40 space-y-2">{body}</fieldset>
    </div>
  );

  const names = weekdayNames(lang);
  const dayRow = (i: number, label: string) => {
    const d = (week ?? hoursToWeek(null)!)[i];
    return (
      <div key={i} className="flex items-center gap-2 flex-wrap text-sm">
        <span className="w-36 text-foreground">{label}</span>
        <label className="flex items-center gap-1 text-xs text-muted-foreground">
          <input type="checkbox" checked={d.closed} onChange={(e) => setDay(i, { closed: e.target.checked })} />
          {t('business.closed')}
        </label>
        <input type="time" value={d.open} disabled={d.closed} onChange={(e) => setDay(i, { open: e.target.value })}
          className="bg-muted border border-border rounded px-2 py-1 text-sm text-foreground disabled:opacity-40" />
        <span className="text-muted-foreground">–</span>
        <input type="time" value={d.close} disabled={d.closed} onChange={(e) => setDay(i, { close: e.target.value })}
          className="bg-muted border border-border rounded px-2 py-1 text-sm text-foreground disabled:opacity-40" />
      </div>
    );
  };

  const bodies: Record<Section, () => ReactNode> = {
    name: () => section('name', t('business.name'), (
      <input className={INPUT} value={draft.name ?? ''} onChange={(e) => change({ name: e.target.value })} />
    ), false),
    phone: () => section('phone', t('business.phone'), (
      <>
        <input className={INPUT} inputMode="tel" placeholder="222 123 4567" value={draft.phone ?? ''}
          onChange={(e) => change({ phone: e.target.value })} />
        {errorText('phone')}
      </>
    )),
    whatsapp: () => section('whatsapp', t('business.whatsapp'), (
      <>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
          <input type="checkbox" checked={sameAsPhone} onChange={(e) => { setSameAsPhone(e.target.checked); setDirty(true); setStatus('idle'); }} />
          {t('business.sameAsPhone')}
        </label>
        <input className={INPUT} inputMode="tel" placeholder="33 1234 5678" disabled={sameAsPhone}
          value={(sameAsPhone ? draft.phone : draft.whatsapp) ?? ''} onChange={(e) => change({ whatsapp: e.target.value })} />
        {errorText('whatsapp')}
        {(countryPending || waCodePending || countryShown) && (
          // El país con nombre propio (2026-10-17, Samuel): el mismo dato que País en Dirección.
          <div data-field="wa-country">
            <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground mt-2 mb-1">
              {t('business.country')}
              {countryPending && (
                <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30">{t('business.pending')}</span>
              )}
            </label>
            <input className={INPUT} placeholder={t('business.country')} value={draft.address.country ?? ''}
              onChange={(e) => change({ address: { ...draft.address, country: e.target.value } })} />
            {countryPending && <p className="mt-1 text-xs text-amber-400">{t('business.countryMissing')}</p>}
            {waCodePending && (
              <p className="mt-1 text-xs text-amber-400">{t('business.waCodeMissing', { country: draft.address.country ?? '' })}</p>
            )}
          </div>
        )}
      </>
    )),
    email: () => section('email', t('business.email'), (
      <>
        <input className={INPUT} type="email" placeholder="hola@tunegocio.mx" value={draft.email ?? ''}
          onChange={(e) => change({ email: e.target.value })} />
        {errorText('email')}
      </>
    )),
    address: () => section('address', t('business.address'), (
      <div className="grid gap-2 sm:grid-cols-3">
        <input className={`${INPUT} sm:col-span-3`} placeholder={t('business.street')} value={draft.address.street ?? ''}
          onChange={(e) => change({ address: { ...draft.address, street: e.target.value } })} />
        <input className={INPUT} placeholder={t('business.city')} value={draft.address.city ?? ''}
          onChange={(e) => change({ address: { ...draft.address, city: e.target.value } })} />
        <input className={`${INPUT} ${countryPending ? 'border-amber-500/60' : ''}`} placeholder={t('business.country')} value={draft.address.country ?? ''}
          onChange={(e) => change({ address: { ...draft.address, country: e.target.value } })} />
      </div>
    )),
    hours: () => section('hours', t('business.hours'), (
      <>
        {pendingList.includes('hoursDays') && !noOpenDay && <p className="text-xs text-amber-400">{t('business.missingDays')}</p>}
        {noOpenDay && <p className="text-xs text-amber-400">{t('business.noOpenDay')}</p>}
        {!week && !hoursTouched && draft.hours && (
          <p className="text-xs text-muted-foreground">
            {t('business.hoursCurrent', { hours: draft.hours.map((h) => `${h.days ? `${h.days} ` : ''}${h.open}–${h.close}`).join('; ') })}
          </p>
        )}
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
          <input type="checkbox" checked={sameWeekdays} onChange={(e) => { setSameWeekdays(e.target.checked); setHoursTouched(true); setDirty(true); setStatus('idle'); }} />
          {t('business.sameWeekdays')}
        </label>
        {sameWeekdays
          ? [dayRow(0, t('business.weekdays')), dayRow(5, names[5]), dayRow(6, names[6])]
          : names.map((n, i) => dayRow(i, n))}
      </>
    )),
    social: () => section('social', t('business.social'), (
      <div className="grid gap-2 sm:grid-cols-2">
        {SOCIAL_NETWORKS.map((n) => (
          <div key={n}>
            <label className="block text-xs font-medium text-muted-foreground mb-1">{SOCIAL_LABEL[n]}</label>
            <input className={INPUT} placeholder={t('business.socialHint')} value={draft.social[n] ?? ''}
              onChange={(e) => change({ social: { ...draft.social, [n]: e.target.value } })} />
            {errorText(n)}
          </div>
        ))}
      </div>
    )),
    privacy: () => section('privacy', t('business.privacy'), (
      <>
        <input type="url" inputMode="url" placeholder="https://" aria-label={t('business.privacy')} value={draft.privacyUrl ?? ''}
          onChange={(e) => change({ privacyUrl: e.target.value })}
          className="w-full bg-background border border-border rounded px-3 py-2 text-sm text-foreground" />
        <div className="flex items-center gap-2 flex-wrap">
          <AssetUploadButton
            projectId={projectId}
            accept="application/pdf"
            multiple={false}
            label={t('business.privacyUpload')}
            onStart={() => setMessage(null)}
            onUploaded={async (asset) => {
              // Un PDF subido es privado; el aviso tiene que poderse abrir desde el sitio publicado, así que se hace público (solo este archivo).
              try {
                const pub = await platformService.setAssetVisibility(projectId as string, asset.id, 'public');
                if (!pub.public_url) throw new Error('sin dirección pública');
                change({ privacyUrl: pub.public_url });
              } catch {
                setMessage(t('business.privacyPublicFailed'));
              }
            }}
            onError={(m) => setMessage(t('assets.uploadFailed', { message: m }))}
          />
          {draft.privacyUrl && (
            <>
              <a href={draft.privacyUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline">{t('business.privacyOpen')}</a>
              <button type="button" onClick={() => change({ privacyUrl: null })}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-muted hover:bg-accent text-muted-foreground hover:text-foreground text-xs rounded border border-border">
                <X size={13} />
                {t('business.logoRemove')}
              </button>
            </>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{t('business.privacyHint')}</p>
        <p className="text-xs text-muted-foreground">{t('business.privacyPublicNote')}</p>
      </>
    ), false),
    logo: () => section('logo', t('business.logo'), (
      <>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="w-16 h-16 rounded border border-border bg-muted flex items-center justify-center overflow-hidden shrink-0">
            {draft.logo && <img src={draft.logo} alt="" className="max-w-full max-h-full object-contain" />}
          </div>
          {!draft.logo && <p className="text-xs text-muted-foreground flex-1 min-w-[12rem]">{t('business.logoNone')}</p>}
          <AssetUploadButton
            projectId={projectId}
            accept={LOGO_ACCEPT}
            multiple={false}
            label={t('business.logoUpload')}
            onStart={() => setMessage(null)}
            onUploaded={(asset) => { setImages((prev) => [asset, ...prev]); change({ logo: asset.public_url }); }}
            onError={(m) => setMessage(t('assets.uploadFailed', { message: m }))}
          />
          {draft.logo && (
            <button type="button" onClick={() => change({ logo: null })}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-muted hover:bg-accent text-muted-foreground hover:text-foreground text-xs rounded border border-border">
              <X size={13} />
              {t('business.logoRemove')}
            </button>
          )}
        </div>
        {images.length > 0 && (
          <>
            <p className="text-xs text-muted-foreground">{t('business.logoPick')}</p>
            <div className="flex gap-2 flex-wrap">
              {images.slice(0, 18).map((a) => (
                <button key={a.id} type="button" title={a.original_name} onClick={() => change({ logo: a.public_url })}
                  className={`w-14 h-14 rounded border bg-muted overflow-hidden flex items-center justify-center ${draft.logo === a.public_url ? 'border-primary ring-2 ring-primary' : 'border-border hover:border-primary/60'}`}>
                  <img src={a.public_url} alt="" className="max-w-full max-h-full object-contain" />
                </button>
              ))}
            </div>
          </>
        )}
      </>
    )),
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t('business.intro')}</p>
      {order.map((s) => bodies[s]())}
      {hasCatalog && (
        <div data-section="products" className="bg-background/50 rounded-lg p-4 border border-border">
          <p className="text-sm font-semibold text-foreground mb-3">{t('business.products')}</p>
          <ProductsEditor
            rows={productRows}
            onChange={(rows) => { setProductRows(rows); setDirty(true); setStatus('idle'); }}
            projectId={projectId}
            images={images}
            onUploaded={(asset) => setImages((prev) => [asset, ...prev])}
            onError={(m) => setMessage(t('assets.uploadFailed', { message: m }))}
          />
          <div data-section="currency" className="mt-4 pt-4 border-t border-border space-y-2">
            <p className="text-sm font-semibold text-foreground">{t('business.currency')}</p>
            <p className="text-xs text-muted-foreground">{t('business.currencyIntro')}</p>
            <input className="w-28 bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              placeholder={t('business.currencyPlaceholder')} aria-label={t('business.currency')} maxLength={4} value={draft.currency ?? ''}
              onChange={(e) => change({ currency: e.target.value || undefined })} />
          </div>
          <div data-section="shipping" className="mt-4 pt-4 border-t border-border space-y-2">
            <p className="text-sm font-semibold text-foreground">{t('business.shipping')}</p>
            <p className="text-xs text-muted-foreground">{t('business.shippingIntro')}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <input className="w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                placeholder={t('business.shippingCost')} aria-label={t('business.shippingCost')} inputMode="decimal" value={ship.cost}
                onChange={(e) => { setShip((x) => ({ ...x, cost: e.target.value })); setDirty(true); setStatus('idle'); }} />
              <input className="w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                placeholder={t('business.shippingFreeFrom')} aria-label={t('business.shippingFreeFrom')} inputMode="decimal" value={ship.freeFrom}
                onChange={(e) => { setShip((x) => ({ ...x, freeFrom: e.target.value })); setDirty(true); setStatus('idle'); }} />
            </div>
            {!ship.cost.trim() && !ship.freeFrom.trim() && (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" checked={ship.confirm}
                  onChange={(e) => { setShip((x) => ({ ...x, confirm: e.target.checked })); setDirty(true); setStatus('idle'); }} />
                {t('business.shippingConfirm')}
              </label>
            )}
          </div>
        </div>
      )}
      {noContactLeft(composed) && (
        <div className="flex items-start gap-2 p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-sm text-amber-300">
          <AlertTriangle size={16} className="shrink-0 mt-0.5" />
          {t('business.noContact')}
        </div>
      )}
      <div className="flex items-center gap-3 flex-wrap">
        <button type="button" onClick={save} disabled={!onSave || hasErrors || status === 'saving' || !differs}
          className="nebu-cta px-4 py-2 bg-primary hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg text-sm font-medium flex items-center gap-2">
          {status === 'saving' && <LoadingSquares size={14} />}
          {status === 'saving' ? t('business.saving') : t('business.save')}
        </button>
        {status === 'saved' && (
          <span className="flex items-center gap-1.5 text-sm text-emerald-400"><CheckCircle size={14} />{t('business.saved')}</span>
        )}
        {message && <span className="text-sm text-red-400">{message}</span>}
      </div>
    </div>
  );
}
