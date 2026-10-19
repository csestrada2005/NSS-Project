import { useState } from 'react';
import { ArrowDown, ArrowUp, ImageIcon, Plus, Trash2, X } from 'lucide-react';
import type { ProjectAsset } from '../../services/PlatformService';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { AssetUploadButton } from '../studio/AssetUploadButton';
import type { CatalogProduct } from '@/utils/siteData.js';

/**
 * Productos del negocio (K4, 2026-10-18): sin IA. Lo que se escribe aquí es lo
 * que el sitio muestra con useCatalog() (src/data/catalog.ts): al guardar, la
 * vista previa cambia al instante y los productos de ejemplo desaparecen.
 * El precio se escribe como el dueño lo escribe ("$15", "15.50"); la moneda sale
 * del país. Sin foto propia, Wyrd pone una ilustrativa y la cuenta como pendiente.
 */
export interface ProductRow {
  id?: string;
  name: string;
  description: string;
  price: string;
  category: string;
  photo: string | null;
  illustration?: { src: string; alt: string };
  /** K5: tamaños o sabores (precio vacío = el del producto). */
  variants: { name: string; price: string }[];
}

export const rowsFromProducts = (list: CatalogProduct[] | undefined): ProductRow[] =>
  (list ?? []).map((p) => ({
    id: p.id, name: p.name, description: p.description ?? '', price: p.price === null ? '' : String(p.price),
    category: p.category ?? '', photo: p.photo, ...(p.illustration ? { illustration: p.illustration } : {}),
    variants: (p.variants ?? []).map((v) => ({ name: v.name, price: v.price === null ? '' : String(v.price) })),
  }));

/** Filas → lo que se guarda (site.json limpia y convierte el precio). */
export const productsFromRows = (rows: ProductRow[]) =>
  rows.map((r) => ({
    ...r, description: r.description || null, price: r.price || null, category: r.category || null,
    variants: r.variants.map((v) => ({ name: v.name, price: v.price || null })),
  }));

const INPUT = 'w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none';
const PHOTO_ACCEPT = 'image/png,image/jpeg,image/webp';

export function ProductsEditor({ rows, onChange, projectId, images, onUploaded, onError }: {
  rows: ProductRow[];
  onChange: (rows: ProductRow[]) => void;
  projectId?: string | null;
  images: ProjectAsset[];
  onUploaded: (asset: ProjectAsset) => void;
  onError: (message: string) => void;
}) {
  const { t, tn } = useForgeLang();
  const [picking, setPicking] = useState<number | null>(null);
  const set = (i: number, patch: Partial<ProductRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const categories = [...new Set(rows.map((r) => r.category.trim()).filter(Boolean))];
  const withoutPhoto = rows.filter((r) => r.name.trim() && !r.photo).length;

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">{t('business.productsIntro')}</p>
      {rows.length === 0 && <p className="text-xs text-muted-foreground">{t('business.productsEmpty')}</p>}
      <datalist id="product-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
      {rows.map((r, i) => {
        const shown = r.photo ?? r.illustration?.src ?? null;
        return (
          <div key={r.id ?? `new-${i}`} data-product={i} className="rounded-lg border border-border p-3 space-y-2">
            <div className="flex gap-3">
              <div className="w-20 h-20 shrink-0 rounded border border-border bg-muted overflow-hidden flex items-center justify-center relative">
                {shown ? <img src={shown} alt="" className="w-full h-full object-cover" /> : <ImageIcon size={18} className="text-muted-foreground" />}
                {!r.photo && shown && (
                  <span className="absolute bottom-0 inset-x-0 bg-black/60 text-[9px] text-white text-center py-0.5">{t('business.productIllustrative')}</span>
                )}
              </div>
              <div className="flex-1 grid gap-2 sm:grid-cols-3">
                <input className={`${INPUT} sm:col-span-2`} placeholder={t('business.productName')} value={r.name}
                  aria-label={t('business.productName')} onChange={(e) => set(i, { name: e.target.value })} />
                <input className={INPUT} placeholder={t('business.productPrice')} inputMode="decimal" value={r.price}
                  aria-label={t('business.productPrice')} onChange={(e) => set(i, { price: e.target.value })} />
                <input className={`${INPUT} sm:col-span-3`} placeholder={t('business.productCategory')} list="product-categories" value={r.category}
                  aria-label={t('business.productCategory')} onChange={(e) => set(i, { category: e.target.value })} />
              </div>
            </div>
            <textarea className={`${INPUT} min-h-[3.5rem]`} placeholder={t('business.productDescription')} value={r.description}
              aria-label={t('business.productDescription')} onChange={(e) => set(i, { description: e.target.value })} />
            <div className="space-y-1.5" data-variants={i}>
              <p className="text-xs text-muted-foreground">{t('business.productVariants')}</p>
              {r.variants.map((v, k) => {
                const setV = (patch: Partial<{ name: string; price: string }>) =>
                  set(i, { variants: r.variants.map((x, j) => (j === k ? { ...x, ...patch } : x)) });
                return (
                  <div key={k} className="flex gap-2">
                    <input className={INPUT} placeholder={t('business.variantName')} value={v.name}
                      aria-label={t('business.productVariants')} onChange={(e) => setV({ name: e.target.value })} />
                    <input className={`${INPUT} max-w-[9rem]`} placeholder={t('business.variantPrice')} inputMode="decimal" value={v.price}
                      aria-label={t('business.variantPrice')} onChange={(e) => setV({ price: e.target.value })} />
                    <button type="button" aria-label={t('business.variantRemove')} title={t('business.variantRemove')}
                      onClick={() => set(i, { variants: r.variants.filter((_, j) => j !== k) })}
                      className="p-1.5 rounded border border-border text-muted-foreground hover:text-red-400"><X size={13} /></button>
                  </div>
                );
              })}
              <button type="button" onClick={() => set(i, { variants: [...r.variants, { name: '', price: '' }] })}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-muted hover:bg-accent text-foreground text-xs rounded border border-border">
                <Plus size={13} />{t('business.variantAdd')}
              </button>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <AssetUploadButton
                projectId={projectId}
                accept={PHOTO_ACCEPT}
                multiple={false}
                label={t('business.productPhotoUpload')}
                onStart={() => undefined}
                onUploaded={(asset) => { onUploaded(asset); set(i, { photo: asset.public_url }); }}
                onError={onError}
              />
              {images.length > 0 && (
                <button type="button" onClick={() => setPicking(picking === i ? null : i)}
                  className="px-3 py-1.5 bg-muted hover:bg-accent text-muted-foreground hover:text-foreground text-xs rounded border border-border">
                  {t('business.productPhotoPick')}
                </button>
              )}
              {r.photo && (
                <button type="button" onClick={() => set(i, { photo: null })}
                  className="flex items-center gap-1 px-3 py-1.5 bg-muted hover:bg-accent text-muted-foreground hover:text-foreground text-xs rounded border border-border">
                  <X size={12} />{t('business.productPhotoRemove')}
                </button>
              )}
              <span className="flex-1" />
              <button type="button" aria-label={t('business.productUp')} title={t('business.productUp')} disabled={i === 0} onClick={() => move(i, -1)}
                className="p-1.5 rounded border border-border text-muted-foreground hover:text-foreground disabled:opacity-30"><ArrowUp size={13} /></button>
              <button type="button" aria-label={t('business.productDown')} title={t('business.productDown')} disabled={i === rows.length - 1} onClick={() => move(i, 1)}
                className="p-1.5 rounded border border-border text-muted-foreground hover:text-foreground disabled:opacity-30"><ArrowDown size={13} /></button>
              <button type="button" aria-label={t('business.productRemove')} title={t('business.productRemove')} onClick={() => onChange(rows.filter((_, j) => j !== i))}
                className="p-1.5 rounded border border-border text-muted-foreground hover:text-red-400"><Trash2 size={13} /></button>
            </div>
            {picking === i && (
              <div className="flex gap-2 flex-wrap">
                {images.slice(0, 18).map((a) => (
                  <button key={a.id} type="button" title={a.original_name} onClick={() => { set(i, { photo: a.public_url }); setPicking(null); }}
                    className="w-14 h-14 rounded border border-border hover:border-primary/60 bg-muted overflow-hidden">
                    <img src={a.public_url} alt="" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      <div className="flex items-center gap-3 flex-wrap">
        <button type="button" onClick={() => onChange([...rows, { name: '', description: '', price: '', category: '', photo: null, variants: [] }])}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-muted hover:bg-accent text-foreground text-xs rounded border border-border">
          <Plus size={13} />{t('business.productAdd')}
        </button>
        {withoutPhoto > 0 && <p className="text-xs text-amber-400">{tn('business.productsWithoutPhoto', withoutPhoto)}</p>}
      </div>
    </div>
  );
}
