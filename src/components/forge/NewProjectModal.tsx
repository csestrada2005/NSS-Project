import { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import { X, Paperclip, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { SupabaseService } from '@/services/SupabaseService';
import { platformService, type ProjectAsset } from '@/services/PlatformService';
import { readAsBase64, formatBytes } from '@/components/studio/AssetsPanel';
import { MATERIAL_ACCEPT, MAX_MATERIAL_FILES, addMaterial, type MaterialRejection } from '@/utils/materialFiles.js';
import { createForgeProjectFromGroup } from '@/services/data/supabaseData';
import { readStaticZip, uploadStaticSite, abortStaticImport, type StaticZipPlan } from '@/services/StaticImportService';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { WyrdSelect } from '@/components/ui/WyrdSelect';
import { imageHasLightBackground } from '@/utils/imageCorners';
import { SVG_MAX_BYTES } from '@/utils/svgSignature.js';
import { pngHasAlpha, readerFileHint, MATERIAL_ROLE_CHOICES, type MaterialChoice } from '@/utils/materialRoles.js';
import type { SuggestedPalette } from '@/utils/colorPaletteSuggest.js';
import { suggestTastePalettes } from '@/utils/tastePalettes.js';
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
  /** Viene de la tarjeta de un cliente del CRM: nombre y archivos prellenados, y el proyecto nace ligado a ese grupo. */
  crm?: { groupId: string; name: string; files: File[] };
  /** Un sitio importado desde un zip quedó listo (A1: sólo guardado; sin generación). Sin esto, la opción «Subir zip» no aparece. */
  onImported?: (projectId: string) => void;
}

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

/** N5: miniatura de una imagen (dirección temporal del navegador, liberada al quitarla); un PDF lleva su ícono. */
function FileThumb({ file }: { file: File }) {
  const isImage = file.type.startsWith('image/');
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!isImage || typeof URL.createObjectURL !== 'function') return;
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file, isImage]);
  return (
    <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-muted">
      {isImage && url ? (
        <img src={url} alt="" data-testid="file-thumb" className="h-full w-full object-cover" />
      ) : (
        <FileText size={20} className="text-muted-foreground" aria-hidden="true" />
      )}
    </span>
  );
}

export default function NewProjectModal({ onClose, onCreated, onImported, crm }: NewProjectModalProps) {
  const [projectName, setProjectName] = useState(crm?.name ?? '');
  // Carril estático (A1): «Subir zip» sólo aparece si el servidor tiene el interruptor encendido. Apagado = el modal de siempre.
  const [zipEnabled, setZipEnabled] = useState(false);
  const [mode, setMode] = useState<'ai' | 'zip'>('ai');
  const [zip, setZip] = useState<{ name: string; plan: StaticZipPlan } | null>(null);
  const [zipError, setZipError] = useState<string | null>(null);
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(null);
  const [initialPrompt, setInitialPrompt] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const { t } = useForgeLang();

  // Material de la marca (6D-1): PDF e imágenes. Se suben al crear el proyecto (los archivos viven en el proyecto).
  // Con `crm`, los archivos del cliente entran por el mismo filtro de siempre: los que no caben se avisan en «rejected».
  const prefilled = crm ? addMaterial([], crm.files) : null;
  const [material, setMaterial] = useState<File[]>(() => prefilled?.accepted ?? []);
  const [rejected, setRejected] = useState<{ name: string; reason: MaterialRejection }[]>(() => prefilled?.rejected ?? []);
  const [uploading, setUploading] = useState(false);
  // Z2: el papel de cada archivo (clave nombre:tamaño) y si el PNG trae transparencia. Sin elegir = «Que Wyrd decida».
  const [choices, setChoices] = useState<Record<string, MaterialChoice>>({});
  const [alpha, setAlpha] = useState<Record<string, boolean>>({});
  // E-B: imágenes con fondo claro y opaco (se miden las 4 esquinas en el navegador; sin llamadas).
  const [lightBg, setLightBg] = useState<Record<string, boolean>>({});
  // E-D: el texto de los SVG (la firma con trazos necesita el dibujo dentro de la página; el navegador lo lee aquí, sin llamadas).
  const [svgText, setSvgText] = useState<Record<string, string>>({});
  const fileKey = (f: File) => `${f.name}:${f.size}`;
  const pickMaterial = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const r = addMaterial(material, [...list]);
    setMaterial(r.accepted);
    setRejected(r.rejected);
    for (const f of r.accepted) {
      if (f.type === 'image/svg+xml' && f.size <= SVG_MAX_BYTES && !(fileKey(f) in svgText)) {
        void f.text().then((txt) => setSvgText((prev) => ({ ...prev, [fileKey(f)]: txt }))).catch(() => {});
      }
      if (f.type.startsWith('image/') && f.type !== 'image/svg+xml' && !(fileKey(f) in lightBg)) {
        void imageHasLightBackground(f).then((light) => setLightBg((prev) => ({ ...prev, [fileKey(f)]: light })));
      }
      if (f.type !== 'image/png' || fileKey(f) in alpha) continue;
      void f.slice(0, 1024).arrayBuffer().then((b) => setAlpha((prev) => ({ ...prev, [fileKey(f)]: pngHasAlpha(new Uint8Array(b)) }))).catch(() => {});
    }
  };
  const setChoice = (f: File, c: MaterialChoice) => setChoices((prev) => ({ ...prev, [fileKey(f)]: c }));

  // Sin pregunta de colores (Samuel, 2026-10-15): salen del pedido y, si no,
  // de la base de paletas para el giro.
  useEffect(() => {
    nameInputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!onImported) return;
    let alive = true;
    void platformService.staticImportEnabled().then((on) => { if (alive) setZipEnabled(on); });
    return () => { alive = false; };
  }, [onImported]);

  const pickZip = async (file: File | undefined) => {
    setZip(null);
    setZipError(null);
    if (!file) return;
    const r = await readStaticZip(file);
    if (r.ok) setZip({ name: file.name, plan: r.plan });
    else setZipError(r.error === 'readFailed' ? t('newProject.zip.readFailed') : r.error);
  };

  // Importar: el zip ya se validó al elegirlo. Orden: crear la fila (con la sesión del usuario) → subir → terminar.
  // Si algo falla después de crear la fila: se limpia lo subido y se borra el proyecto.
  const handleImport = async () => {
    if (!zip) return;
    setIsCreating(true);
    setError(null);
    let created: string | null = null;
    const supabase = SupabaseService.getInstance().client;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error(t('dashboard.notAuthenticated'));
      if (crm) {
        const made = await createForgeProjectFromGroup(crm.groupId, projectName.trim(), '');
        if ('error' in made) throw new Error(made.error.includes('ALREADY_LINKED') ? t('newProject.alreadyLinked') : t('newProject.createFailed'));
        created = made.id;
      } else {
        const { data: row, error: insertError } = await supabase
          .from('forge_projects')
          .insert({ user_id: user.id, name: projectName.trim(), initial_prompt: '' })
          .select('id')
          .single();
        if (insertError || !row) throw insertError ?? new Error(t('newProject.createFailed'));
        created = row.id;
      }
    } catch (e: any) {
      setError(e?.message ?? t('newProject.createFailed'));
      setIsCreating(false);
      return;
    }
    if (!created) return;
    const projectId = created;
    try {
      await uploadStaticSite(projectId, zip.plan, (done, total) => setZipProgress({ done, total }));
      onImported?.(projectId);
    } catch (e: any) {
      await abortStaticImport(projectId);
      // El vínculo con el cliente (CRM) no cae solo al borrar el proyecto: se quita primero; si no se pudo, el proyecto vacío se queda.
      let gone = true;
      if (crm) {
        const { data: link } = await supabase.from('crm_project_links').delete().eq('forge_project_id', projectId).select('forge_project_id');
        gone = (link ?? []).length > 0;
      }
      if (gone) await supabase.from('forge_projects').delete().eq('id', projectId);
      setError(t('newProject.zip.failed', { reason: e?.message ?? '' }));
      setZipProgress(null);
      setIsCreating(false);
    }
  };

  const handleSubmit = async () => {
    setIsCreating(true);
    setError(null);
    try {
      const supabase = SupabaseService.getInstance().client;
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error(t('dashboard.notAuthenticated'));

      let data: { id: string } | null = null;
      if (crm) {
        // Desde el CRM el proyecto lo crea la base y queda ligado al grupo en el mismo paso.
        const made = await createForgeProjectFromGroup(crm.groupId, projectName.trim(), initialPrompt.trim());
        if ('error' in made) throw new Error(made.error.includes('ALREADY_LINKED') ? t('newProject.alreadyLinked') : t('newProject.createFailed'));
        data = made;
      } else {
        const { data: row, error: insertError } = await supabase
          .from('forge_projects')
          .insert({
            user_id: user.id,
            name: projectName.trim(),
            initial_prompt: initialPrompt.trim(),
          })
          .select('id')
          .single();
        if (insertError || !row) throw insertError ?? new Error(t('newProject.createFailed'));
        data = row;
      }

      // Material de la marca: se sube ya con el proyecto creado (subir no gasta créditos; leerlo, sí, junto con la generación).
      // Un archivo que no sube no frena el proyecto: se avisa y sigue sin él.
      const uploaded: ProjectAsset[] = [];
      let materialPapers: { choices: Record<string, MaterialChoice>; hints: Record<string, string> } = { choices: {}, hints: {} };
      if (material.length > 0) {
        setUploading(true);
        const failed: string[] = [];
        const results = await Promise.allSettled(material.map(async (file) =>
          platformService.uploadAsset(data.id, { name: file.name, type: file.type, data: await readAsBase64(file) })));
        const chosen: Record<string, MaterialChoice> = {};
        const hints: Record<string, string> = {};
        results.forEach((r, i) => {
          if (r.status !== 'fulfilled') { failed.push(material[i].name); return; }
          uploaded.push(r.value);
          const f = material[i];
          const c = choices[fileKey(f)];
          const light = r.value.kind === 'image' && lightBg[fileKey(f)] === true;
          const svg = r.value.kind === 'image' ? svgText[fileKey(f)] : undefined;
          if ((c && c.role !== 'auto') || light || svg) chosen[r.value.id] = { ...(c ?? { role: 'auto' }), ...(light ? { lightBg: true } : {}), ...(svg ? { svg } : {}) };
          if (r.value.kind === 'image') hints[r.value.id] = readerFileHint({ name: f.name, mime: f.type, alpha: alpha[fileKey(f)] });
        });
        materialPapers = { choices: chosen, hints };
        setUploading(false);
        if (failed.length > 0) toast.error(t('newProject.files.uploadFailed', { names: failed.join(', ') }));
      }

      const designHints: DesignHints = {
        // Las fotos propias ya no se preguntan: si subió una imagen, hay material propio.
        ...(uploaded.some((a) => a.kind === 'image') ? { positioning: { hasMaterial: true } } : {}),
        // Sin paso de colores: una paleta de Taste por ánimo del pedido queda de respaldo; el brief la usa si no hay colores de marca.
        fallbackPalette: toPinnedPalette(suggestTastePalettes(initialPrompt, 1)[0]?.colors ?? { primary: '', secondary: '', accent: '', background: '', foreground: '', muted: '' }),
        // Para retomar una espera guardada o un "Empezar de nuevo": se sabe qué archivos son el material.
        ...(uploaded.length > 0 ? { material: { assetIds: uploaded.map((a) => a.id), ...(Object.keys(materialPapers.choices).length ? { choices: materialPapers.choices } : {}), ...(Object.keys(materialPapers.hints).length ? { hints: materialPapers.hints } : {}) } } : {}),
      };

      onCreated(data.id, projectName.trim(), initialPrompt.trim(), designHints, uploaded);
    } catch (e: any) {
      setError(e?.message ?? t('newProject.createFailed'));
      setIsCreating(false);
    }
  };

  // N5: una sola tarjeta (nombre, texto y archivos). Tres zonas: cabecera fija, centro con su propio desplazamiento y barra de
  // botones fija — con muchos archivos «Empezar a construir» siempre queda a la vista.
  return (
    <motion.div
      {...modalBackdropMotion}
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
    >
      <motion.div
        {...modalPanelMotion}
        data-testid="new-project-card"
        className="nebu-modal bg-card border border-border rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        <div className="flex shrink-0 items-center justify-between px-6 pt-5 pb-3">
          <h2 className="text-lg font-semibold text-foreground">{t('dashboard.newProject')}</h2>
          <button
            onClick={onClose}
            disabled={isCreating}
            className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-accent rounded-full transition-colors disabled:opacity-50"
            aria-label={t('common.close')}
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pb-4" data-testid="new-project-body">
          <div className="flex flex-col gap-2">
            <label htmlFor="new-project-name" className="text-sm font-medium text-foreground">{t('newProject.nameLabel')}</label>
            <Input
              id="new-project-name"
              ref={nameInputRef}
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder={t('newProject.namePlaceholder')}
              onKeyDown={(e) => { if (e.key === 'Enter') promptRef.current?.focus(); }}
            />
          </div>

          {zipEnabled && (
            <div className="flex gap-2" role="tablist" data-testid="new-project-mode">
              {(['ai', 'zip'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  disabled={isCreating}
                  onClick={() => { setMode(m); setError(null); }}
                  className={`rounded-md border px-3 py-1.5 text-sm font-medium transition-colors ${mode === m ? 'border-foreground bg-accent text-foreground' : 'border-border text-muted-foreground hover:text-foreground'}`}
                >
                  {t(m === 'ai' ? 'newProject.mode.ai' : 'newProject.mode.zip')}
                </button>
              ))}
            </div>
          )}

          {mode === 'zip' && zipEnabled && (
            <div className="flex flex-col gap-2" data-testid="zip-section">
              <p className="text-sm text-muted-foreground">{t('newProject.zip.hint')}</p>
              <label className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent">
                <Paperclip size={14} aria-hidden="true" />
                {t('newProject.zip.pick')}
                <input
                  type="file"
                  accept=".zip,application/zip"
                  className="sr-only"
                  data-testid="zip-input"
                  disabled={isCreating}
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void pickZip(f); }}
                />
              </label>
              {zip && (
                <div className="flex flex-col gap-1 text-xs text-muted-foreground" data-testid="zip-summary">
                  <span className="font-medium text-foreground">{t('newProject.zip.summary', { name: zip.name, count: zip.plan.files.length, size: formatBytes(zip.plan.totalBytes) })}</span>
                  {zip.plan.discarded.length > 0 && (
                    <span>{t('newProject.zip.skipped', { names: zip.plan.discarded.slice(0, 5).map((d) => d.path).join(', ') + (zip.plan.discarded.length > 5 ? ` +${zip.plan.discarded.length - 5}` : '') })}</span>
                  )}
                </div>
              )}
              {zipError && <p className="text-xs text-destructive" role="alert" data-testid="zip-error">{zipError}</p>}
            </div>
          )}

          {mode === 'ai' && (<>
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">{t('newProject.promptHint')}</p>
            <div className="rounded-xl border border-border bg-background focus-within:ring-2 focus-within:ring-ring">
              {material.length > 0 && (
                <ul className="grid max-h-[35vh] grid-cols-1 gap-2 overflow-y-auto p-3 pb-1 sm:grid-cols-2" data-testid="material-list">
                  {material.map((f) => (
                    <li key={fileKey(f)} className="flex min-w-0 items-start gap-2 rounded-lg border border-border bg-card/60 p-2 text-xs text-foreground">
                      <FileThumb file={f} />
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="truncate font-medium" title={f.name}>{f.name}</span>
                        <span className="text-muted-foreground">{formatBytes(f.size)}</span>
                        {f.type === 'application/pdf' ? (
                          <span className="text-muted-foreground" data-testid="material-role-fixed">{t('newProject.files.role.document')}</span>
                        ) : (
                          <WyrdSelect
                            size="sm"
                            ariaLabel={t('newProject.files.role.label', { name: f.name })}
                            value={choices[fileKey(f)]?.role ?? 'auto'}
                            options={MATERIAL_ROLE_CHOICES.map((r) => ({ value: r, label: t(`newProject.files.role.${r}` as ForgeKey) }))}
                            onChange={(v) => setChoice(f, { role: v as MaterialChoice['role'] })}
                          />
                        )}
                      </div>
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
              <textarea
                ref={promptRef}
                value={initialPrompt}
                onChange={(e) => setInitialPrompt(e.target.value)}
                placeholder={t('newProject.promptPlaceholder')}
                rows={5}
                className="w-full resize-none bg-transparent px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              <div className="flex items-center gap-2 px-3 pb-2">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground">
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
                <span className="text-xs text-muted-foreground" data-testid="material-count">{material.length}/{MAX_MATERIAL_FILES}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1" data-testid="material-section">
            <span className="text-sm font-medium text-foreground">
              {t('newProject.files.title')} <span className="text-xs font-normal text-muted-foreground">· {t('newProject.optional')}</span>
            </span>
            <p className="text-xs text-muted-foreground">{t('newProject.files.hint')}</p>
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
          </>)}
          {error && <p className="text-destructive text-sm">{error}</p>}
        </div>

        <div className="flex shrink-0 items-center justify-between border-t border-border px-6 py-4" data-testid="new-project-footer">
          <Button variant="ghost" onClick={onClose} disabled={isCreating}>
            {t('common.cancel')}
          </Button>
          {mode === 'zip' && zipEnabled ? (
            <Button onClick={handleImport} disabled={!projectName.trim() || !zip || isCreating} className="nebu-cta" data-testid="zip-import">
              {isCreating && <LoadingSquares size={14} className="mr-1" />}
              {zipProgress ? t('newProject.zip.uploading', { done: zipProgress.done, total: zipProgress.total }) : <>{t('newProject.zip.start')} →</>}
            </Button>
          ) : (
            <Button onClick={handleSubmit} disabled={!projectName.trim() || !initialPrompt.trim() || isCreating} className="nebu-cta">
              {isCreating && <LoadingSquares size={14} className="mr-1" />}
              {uploading ? t('newProject.files.uploading') : <>{t('newProject.start')} →</>}
            </Button>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
