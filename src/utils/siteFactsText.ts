/**
 * Textos de los datos del negocio (K3, 2026-10-17): qué guardó Wyrd desde el
 * chat ("Guardé tu teléfono: 222 123 4567") y qué falta ("teléfono, correo y
 * redes"). En el idioma de la interfaz; los valores, tal cual se guardaron.
 */
import { t, getForgeLang } from '../i18n/forge/lang';
import type { ForgeKey } from '../i18n/forge/en';
import type { SavedFact, SiteHours, Shipping } from './siteData.js';
import { formatMoney } from './catalog.js';

export function joinList(items: string[]): string {
  if (items.length <= 1) return items.join('');
  const and = getForgeLang() === 'en' ? ' and ' : ' y ';
  return `${items.slice(0, -1).join(', ')}${and}${items[items.length - 1]}`;
}

/**
 * El horario como se interpretó, explícito: "lunes a viernes, 9:00 a 18:00";
 * sin días: "9:00 a 18:00 (falta qué días abres)" (2026-10-17, Samuel).
 */
function formatHours(rows: SiteHours[]): string {
  const es = getForgeLang() !== 'en';
  return rows.map((h) => {
    const range = t('facts.hoursRange', { open: h.open, close: h.close });
    if (!h.days) return `${range} ${t('facts.hoursNoDays')}`;
    const days = es ? h.days.charAt(0).toLowerCase() + h.days.slice(1) : h.days;
    return `${days}, ${range}`;
  }).join('; ');
}

/** K5: "$40, gratis desde $300" / "gratis" / "se confirma por WhatsApp" — con la moneda del país de site.json. */
export function formatShipping(s: Shipping, country: string | null | undefined, currency?: string | null): string {
  const amount = (n: number) => formatMoney(n, country, currency);
  const parts: string[] = [];
  if (s.cost !== null) parts.push(s.cost === 0 ? t('facts.shippingFree') : t('facts.shippingCost', { cost: amount(s.cost) }));
  if (s.freeFrom !== null) parts.push(t('facts.shippingFreeFrom', { amount: amount(s.freeFrom) }));
  return parts.length > 0 ? parts.join(', ') : t('facts.shippingConfirm');
}

function formatValue(value: SavedFact['value'] | null): string {
  if (Array.isArray(value)) return formatHours(value as SiteHours[]);
  if (value && typeof value === 'object') return formatShipping(value as Shipping, null);
  return String(value ?? '');
}

/** "tu teléfono: 222 123 4567 y tu WhatsApp: 222 123 4567 (el mismo que tu teléfono)". */
export function savedFactsList(saved: SavedFact[]): string {
  return joinList(saved.map((s) => {
    // K4b: los productos traen su resumen ya redactado.
    if (s.field === 'products') return s.summary ?? t('facts.your.products');
    // K5: el envío trae su texto ya con la moneda del país (se arma al guardarlo).
    if (s.summary) return s.summary;
    const item = `${t(`facts.your.${s.field}` as ForgeKey)}: ${formatValue(s.value as SavedFact['value'])}`;
    return s.copiedFrom ? `${item} ${t('facts.sameAs', { source: t(`facts.your.${s.copiedFrom}` as ForgeKey) })}` : item;
  }));
}

/** "No guardé nada: aún no tengo tu teléfono…" (copia pedida sin el dato de origen). */
export function copyMissingReply(source: string): string {
  return t('facts.copyMissing', { source: t(`facts.your.${source}` as ForgeKey) });
}

/** "teléfono, correo y redes" — los pendientes de site.json, por nombre. */
export function pendingFieldsList(fields: string[]): string {
  return joinList(fields.map((f) => t(`facts.field.${f}` as ForgeKey)));
}

/** La respuesta del chat cuando el mensaje sólo daba datos. */
export function savedFactsReply(saved: SavedFact[], stillPending: string[]): string {
  const base = t('facts.saved', { list: savedFactsList(saved) });
  return stillPending.length > 0 ? `${base} ${t('facts.stillPending', { list: pendingFieldsList(stillPending) })}` : base;
}
