import { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import { X, Paperclip } from 'lucide-react';
import { toast } from 'sonner';
import { SupabaseService } from '@/services/SupabaseService';
import { platformService, type ProjectAsset } from '@/services/PlatformService';
import { readAsBase64, formatBytes } from '@/components/studio/AssetsPanel';
import { MATERIAL_ACCEPT, addMaterial, type MaterialRejection } from '@/utils/materialFiles.js';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { suggestPalettes, type SuggestedPalette } from '@/utils/colorPaletteSuggest.js';
import { decideBusinessTypes } from '@/services/DesignContextService';
import { hexToHslString } from '@/utils/colorConversion.js';
import type { DesignHints, BrandColor } from '@/services/DesignBriefService';
import { modalBackdropMotion, modalPanelMotion } from '@/components/ui/modalMotion';
import LoadingSquares from '../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import type { ForgeKey } from '@/i18n/forge/en';

interface NewProjectModalProps {
  onClose: () => void;
  /** `material`: los archivos de la marca que el usuario adjuntó, ya subidos al proyecto (6D-1). */
  onCreated: (projectId: string, projectName: string, initialPrompt: string, designHints?: DesignHints, material?: ProjectAsset[]) => void;
}

// 2b (2026-10-14): sin "vibe" (prometía estilos que no existen y repetía la
// elección de las miniaturas). Tres preguntas de un clic, opcionales.
const PRICES = ['accessible', 'premium'] as const;
const VISITORS = ['understand', 'explore', 'compare', 'contact'] as const;

/**
 * Onboarding de proyecto (bucket 5, ítem 2, mockup D confirmado con Samuel):
 * la paleta elegida en modo "Sugerido por el prompt" viene de una fila real
 * de `colors` (DB principal de Wyrd) en hex — DesignBrief.palette exige HSL
 * sin wrapper, así que esto convierte y ordena en el orden exacto que
 * REQUIRED_BRAND_VARS espera (DesignBriefService.ts). Exportada para poder
 * testear el mapeo sin depender de la UI.
 */
export function toPinnedPalette(colors: SuggestedPalette['colors']): BrandColor[] {
  return [
    { var: '--brand-bg', hsl: hexToHslString(colors.background) ?? '0 0% 100%' },
    { var: '--brand-fg', hsl: hexToHslString(colors.foreground) ?? '0 0% 10%' },
    { var: '--brand-primary', hsl: hexToHslString(colors.primary) ?? '0 0% 30%' },
    { var: '--brand-accent', hsl: hexToHslString(colors.accent) ?? '0 0% 50%' },
    { var: '--brand-muted', hsl: hexToHslString(colors.muted) ?? '0 0% 90%' },
  ];
}

export default function NewProjectModal({ onClose, onCreated }: NewProjectModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [projectName, setProjectName] = useState('');
  const [initialPrompt, setInitialPrompt] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const { t } = useForgeLang();

  // Paso 2 — material de la marca (6D-1): PDF e imágenes. Se suben al crear el proyecto (los archivos viven en el proyecto).
  const [material, setMaterial] = useState<File[]>([]);
  const [rejected, setRejected] = useState<{ name: string; reason: MaterialRejection }[]>([]);
  const [uploading, setUploading] = useState(false);
  const pickMaterial = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const r = addMaterial(material, [...list]);
    setMaterial(r.accepted);
    setRejected(r.rejected);
  };

  // Paso 3 — posicionamiento + color
  const [price, setPrice] = useState<(typeof PRICES)[number] | null>(null);
  const [visitor, setVisitor] = useState<(typeof VISITORS)[number] | null>(null);
  const [hasMaterial, setHasMaterial] = useState<boolean | null>(null);
  // Sin pregunta de colores (Samuel, 2026-10-15): salen del pedido y, si no,
  // de la base de paletas para el giro.
  // Paletas de la base para el giro: no se enseñan; la primera es el último
  // recurso si ni el usuario ni el pedido dan colores.
  const [suggestedPalettes, setSuggestedPalettes] = useState<SuggestedPalette[]>([]);
  const [palettesLoaded, setPalettesLoaded] = useState(false);
  // Giro decidido por la IA (K1, 2026-10-12): primera paleta sugerida y se
  // guarda en forge_projects.design_types al crear el proyecto (C1).
  const [businessTypes, setBusinessTypes] = useState<{ product: string | null; ui: string | null } | null>(null);

  useEffect(() => {
    nameInputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (step !== 3 || palettesLoaded) return;
    setPalettesLoaded(true);
    (async () => {
      try {
        const supabase = SupabaseService.getInstance().client;
        const [{ data: products }, { data: colors }, decided] = await Promise.all([
          supabase.from('products').select('product_type, keywords'),
          supabase
            .from('colors')
            .select('product_type, primary_color, secondary_color, accent, background, foreground, muted, notes'),
          decideBusinessTypes(initialPrompt),
        ]);
        setBusinessTypes(decided);
        console.log('[NewProjectModal] giro decidido:', decided);
        const results = suggestPalettes(initialPrompt, products ?? [], colors ?? [], 3, { preferredType: decided?.product ?? null });
        setSuggestedPalettes(results);
      } catch (e) {
        console.warn('[NewProjectModal] palette suggestion failed (the brief picks colors alone):', e);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const handleNextFromName = () => {
    if (!projectName.trim()) return;
    setStep(2);
  };

  const handleNextFromPrompt = () => {
    if (!initialPrompt.trim()) return;
    setStep(3);
  };

  const handleSubmit = async () => {
    setIsCreating(true);
    setError(null);
    try {
      const supabase = SupabaseService.getInstance().client;
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error(t('dashboard.notAuthenticated'));

      const { data, error: insertError } = await supabase
        .from('forge_projects')
        .insert({
          user_id: user.id,
          name: projectName.trim(),
          initial_prompt: initialPrompt.trim(),
          ...(businessTypes ? { design_types: businessTypes } : {}),
        })
        .select('id')
        .single();

      if (insertError || !data) throw insertError ?? new Error(t('newProject.createFailed'));

      // Material de la marca: se sube ya con el proyecto creado (subir no gasta créditos; leerlo, sí, junto con la generación).
      // Un archivo que no sube no frena el proyecto: se avisa y sigue sin él.
      const uploaded: ProjectAsset[] = [];
      if (material.length > 0) {
        setUploading(true);
        const failed: string[] = [];
        const results = await Promise.allSettled(material.map(async (file) =>
          platformService.uploadAsset(data.id, { name: file.name, type: file.type, data: await readAsBase64(file) })));
        results.forEach((r, i) => { if (r.status === 'fulfilled') uploaded.push(r.value); else failed.push(material[i].name); });
        setUploading(false);
        if (failed.length > 0) toast.error(t('newProject.files.uploadFailed', { names: failed.join(', ') }));
      }

      const fallback = suggestedPalettes[0];
      const designHints: DesignHints = {
        ...(price || visitor || hasMaterial !== null
          ? { positioning: {
              ...(price ? { price } : {}),
              ...(visitor ? { visitor } : {}),
              ...(hasMaterial !== null ? { hasMaterial } : {}),
            } }
          : {}),
        ...(fallback ? { fallbackPalette: toPinnedPalette(fallback.colors) } : {}),
        // Para retomar una espera guardada o un "Empezar de nuevo": se sabe qué archivos son el material.
        ...(uploaded.length > 0 ? { material: { assetIds: uploaded.map((a) => a.id) } } : {}),
      };

      onCreated(data.id, projectName.trim(), initialPrompt.trim(), designHints, uploaded);
    } catch (e: any) {
      setError(e?.message ?? t('newProject.createFailed'));
      setIsCreating(false);
    }
  };

  const pillClass = (active: boolean) =>
    `px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
      active
        ? 'border-primary bg-primary/10 text-primary'
        : 'border-border bg-muted text-muted-foreground hover:text-foreground'
    }`;


  return (
    <motion.div
      {...modalBackdropMotion}
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
    >
      <motion.div
        {...modalPanelMotion}
        className="nebu-modal bg-card border border-border rounded-2xl shadow-2xl w-full max-w-lg p-6 flex flex-col gap-5"
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-foreground">
              {step === 1 ? t('dashboard.newProject') : step === 2 ? t('newProject.step2.title') : t('newProject.step3.title')}
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">{t('newProject.stepOf', { step, total: 3 })}</p>
          </div>
          <button
            onClick={onClose}
            disabled={isCreating}
            className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-accent rounded-full transition-colors disabled:opacity-50"
            aria-label={t('common.close')}
          >
            <X size={18} />
          </button>
        </div>

        {step === 1 && (
          <>
            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium text-foreground">{t('newProject.nameLabel')}</label>
              <Input
                ref={nameInputRef}
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder={t('newProject.namePlaceholder')}
                onKeyDown={(e) => { if (e.key === 'Enter') handleNextFromName(); }}
              />
            </div>
            <div className="flex justify-end">
              <Button onClick={handleNextFromName} disabled={!projectName.trim()}>
                {t('newProject.next')} →
              </Button>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted-foreground">{t('newProject.promptHint')}</p>
              <textarea
                value={initialPrompt}
                onChange={(e) => setInitialPrompt(e.target.value)}
                placeholder={t('newProject.promptPlaceholder')}
                rows={6}
                autoFocus
                className="w-full resize-none rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div className="flex flex-col gap-2" data-testid="material-section">
              <span className="text-sm font-medium text-foreground">
                {t('newProject.files.title')} <span className="text-xs font-normal text-muted-foreground">· {t('newProject.optional')}</span>
              </span>
              <p className="text-xs text-muted-foreground">{t('newProject.files.hint')}</p>
              <label className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent">
                <Paperclip size={14} aria-hidden="true" />
                {t('newProject.files.add')}
                <input
                  type="file"
                  multiple
                  accept={MATERIAL_ACCEPT}
                  className="sr-only"
                  data-testid="material-input"
                  onChange={(e) => { pickMaterial(e.target.files); e.target.value = ''; }}
                />
              </label>
              {material.length > 0 && (
                <ul className="flex flex-col gap-1">
                  {material.map((f) => (
                    <li key={`${f.name}:${f.size}`} className="flex items-center justify-between gap-2 rounded-md border border-border bg-background/60 px-2 py-1 text-xs text-foreground">
                      <span className="truncate">{f.name} <span className="text-muted-foreground">· {formatBytes(f.size)}</span></span>
                      <button
                        type="button"
                        onClick={() => setMaterial(material.filter((x) => x !== f))}
                        className="p-0.5 text-muted-foreground hover:text-foreground"
                        aria-label={t('newProject.files.remove', { name: f.name })}
                      >
                        <X size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {rejected.length > 0 && (
                <ul className="flex flex-col gap-0.5" role="alert">
                  {rejected.map((r) => (
                    <li key={`${r.name}:${r.reason}`} className="text-xs text-destructive">
                      {t(`newProject.files.rejected.${r.reason}` as ForgeKey, { name: r.name })}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex justify-between">
              <Button variant="ghost" onClick={() => setStep(1)}>
                ← {t('common.back')}
              </Button>
              <Button onClick={handleNextFromPrompt} disabled={!initialPrompt.trim()}>
                {t('newProject.next')} →
              </Button>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <div className="rounded-lg border border-border bg-background/60 px-3 py-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">
                {t('newProject.yourDescription')}
              </div>
              <p className="text-xs text-muted-foreground line-clamp-2">{initialPrompt}</p>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-foreground">
                {t('newProject.price')} <span className="text-xs font-normal text-muted-foreground">· {t('newProject.optional')}</span>
              </span>
              <div className="flex flex-wrap gap-2">
                {PRICES.map((v) => (
                  <button key={v} type="button" className={pillClass(price === v)} onClick={() => setPrice(price === v ? null : v)}>
                    {t(`newProject.price.${v}` as ForgeKey)}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-foreground">
                {t('newProject.visitor')} <span className="text-xs font-normal text-muted-foreground">· {t('newProject.optional')}</span>
              </span>
              <div className="flex flex-wrap gap-2">
                {VISITORS.map((v) => (
                  <button key={v} type="button" className={pillClass(visitor === v)} onClick={() => setVisitor(visitor === v ? null : v)}>
                    {t(`newProject.visitor.${v}` as ForgeKey)}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-foreground">
                {t('newProject.material')} <span className="text-xs font-normal text-muted-foreground">· {t('newProject.optional')}</span>
              </span>
              <div className="flex flex-wrap gap-2">
                {([true, false] as const).map((v) => (
                  <button key={String(v)} type="button" className={pillClass(hasMaterial === v)} onClick={() => setHasMaterial(hasMaterial === v ? null : v)}>
                    {t(v ? 'newProject.material.yes' : 'newProject.material.no')}
                  </button>
                ))}
              </div>
            </div>

            {error && <p className="text-destructive text-sm">{error}</p>}
            <div className="flex justify-between">
              <Button variant="ghost" onClick={() => setStep(2)} disabled={isCreating}>
                ← {t('common.back')}
              </Button>
              <Button onClick={handleSubmit} disabled={isCreating} className="nebu-cta">
                {isCreating && <LoadingSquares size={14} className="mr-1" />}
                {uploading ? t('newProject.files.uploading') : <>{t('newProject.start')} →</>}
              </Button>
            </div>
          </>
        )}
      </motion.div>
    </motion.div>
  );
}
