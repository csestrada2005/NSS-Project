import { useState, useEffect, useCallback } from 'react';
import type { ForgeKey } from '@/i18n/forge/en';
import { Plus, Trash2, Cloud } from 'lucide-react';
import { platformService, type ProjectSecretsResult } from '@/services/PlatformService';
import { wyrdToast as toast } from '@/utils/wyrdToast';
import LoadingSquares from '../../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { SecretValueForm } from './SecretValueForm';
import { AccountEmailService } from '@/services/AccountEmailService';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';

interface SecretsPanelProps {
  projectId: string | null | undefined;
}

/**
 * Llaves "como Lovable" (2026-10-08, decisiones de Samuel): viven SÓLO en el
 * servidor del proyecto. Qué llaves faltan lo dice el código de sus funciones
 * (server/projectSecrets.js), no una lista fija. Nunca se muestra un valor:
 * se guarda, se reemplaza o se borra. La tabla vieja forge_secrets ya no se
 * usa (estaba vacía: 0 llaves, consulta de Samuel 2026-10-08).
 */
const NAME_RE = /^[A-Z][A-Z0-9_]{0,99}$/;

// Sin marcas de infraestructura (Samuel, 2026-10-05): sólo se nombra al
// proveedor cuando el usuario conecta SU propia cuenta (GitHub, Stripe).
const PLATFORM_LABELS: Record<string, ForgeKey> = {
  anthropic: 'platform.ai',
  googlePsi: 'platform.speed',
  cloudflare: 'platform.domains',
  sites: 'platform.publish',
  resend: 'platform.email',
  supabase: 'platform.db',
};

const STATUS_STYLE: Record<string, string> = {
  missing: 'text-amber-800 dark:text-amber-300 border-amber-600/40 dark:border-amber-500/35 bg-amber-500/[0.08]',
  set: 'text-emerald-700 dark:text-[#4CC38A] border-emerald-600/35 dark:border-[#4CC38A]/35 bg-emerald-600/[0.07] dark:bg-[#4CC38A]/[0.07]',
  unused: 'text-muted-foreground border-border bg-muted/60',
};

export function SecretsPanel({ projectId }: SecretsPanelProps) {
  const { t } = useForgeLang();
  const [result, setResult] = useState<ProjectSecretsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [newName, setNewName] = useState('');
  const [platformServices, setPlatformServices] = useState<Record<string, boolean> | null>(null);
  const [loadingPlatform, setLoadingPlatform] = useState(true);
  const [mailKey, setMailKey] = useState<{ on: boolean; since: string | null }>({ on: false, since: null });

  const load = useCallback(async () => {
    if (!projectId) { setResult(null); return; }
    setLoading(true);
    try {
      setResult(await platformService.listProjectSecrets(projectId));
    } catch {
      setResult({ server: 'error', secrets: [] });
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
    if (projectId) void AccountEmailService.details(projectId).then((d) => setMailKey({ on: d.state === 'active', since: d.keyCreated }));
    platformService.checkPlatformServices()
      .then(setPlatformServices)
      .catch(() => setPlatformServices({}))
      .finally(() => setLoadingPlatform(false));
  }, [load]);

  const save = async (name: string, value: string) => {
    if (!projectId) return;
    try {
      await platformService.setProjectSecret(projectId, name, value);
      toast.success(t('secrets.saved', { key: name }));
      await load();
    } catch (e) {
      toast.error(t('secrets.saveFailed', { key: name }));
      throw e;
    }
  };

  const remove = async (name: string) => {
    if (!projectId || !(await wyrdConfirm({ message: t('secrets.confirmRemove', { key: name }), confirmLabel: t('dialog.erase'), danger: true }))) return;
    try {
      await platformService.deleteProjectSecret(projectId, name);
      toast.success(t('secrets.deleted', { key: name }));
      await load();
    } catch {
      toast.error(t('secrets.deleteFailed', { key: name }));
    }
  };

  const nameTrimmed = newName.trim();
  const nameInvalid = nameTrimmed.length > 0 && (!NAME_RE.test(nameTrimmed) || nameTrimmed.startsWith('SUPABASE_'));
  const canWrite = result?.server === 'ready';

  return (
    <div className="space-y-5">
      {!projectId && (
        <div className="bg-amber-500/[0.08] border border-amber-600/40 dark:border-amber-500/35 p-4 text-sm text-amber-900 dark:text-amber-200 flex items-center gap-2">
          <Cloud size={16} className="shrink-0" />
          {t('secrets.openProject')}
        </div>
      )}

      {/* Llaves del proyecto primero (lo accionable arriba) */}
      {projectId && (
        <div className="bg-card p-5 border border-border space-y-4">
          <p className="text-sm text-muted-foreground">{t('secrets.projectIntro')}</p>

          {(mailKey.on || result?.server === 'ready') && (
            <div className="space-y-1.5 text-xs text-muted-foreground">
              {mailKey.on && (
                <p className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#4CC38A] shrink-0" aria-hidden="true" />
                  {t('secrets.mailKey')}{mailKey.since ? ` · ${new Date(mailKey.since).toLocaleDateString()}` : ''}
                </p>
              )}
              {result?.server === 'ready' && (
                <p className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#4CC38A] shrink-0" aria-hidden="true" />
                  {t('secrets.databaseKeys')}
                </p>
              )}
            </div>
          )}

          {result?.server === 'none' && (
            <p className="text-xs text-amber-800 dark:text-amber-300">{t('secrets.noServer')}</p>
          )}
          {(result?.server === 'unavailable' || result?.server === 'error') && (
            <p role="alert" className="text-xs text-red-700 dark:text-red-400">{t('secrets.unavailable')}</p>
          )}

          {loading && !result ? (
            <LoadingSquares size={16} />
          ) : (result?.secrets.length ?? 0) === 0 ? (
            <p className="text-sm text-muted-foreground">{t('secrets.empty')}</p>
          ) : (
            <ul className="divide-y divide-border border-t border-b border-border">
              {result!.secrets.map((s) => (
                <li key={s.name} className="py-3.5 space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-sm font-medium text-foreground break-all">{s.name}</span>
                    <span className={`text-[11px] px-2 py-0.5 border ${STATUS_STYLE[s.status]}`}>
                      {t(`secrets.status.${s.status}` as ForgeKey)}
                    </span>
                    {s.usedBy.length > 0 && (
                      <span className="text-xs text-muted-foreground">{t('secrets.usedBy', { names: s.usedBy.join(', ') })}</span>
                    )}
                    {s.status !== 'missing' && canWrite && (
                      <button
                        type="button"
                        onClick={() => remove(s.name)}
                        className="ml-auto p-1.5 text-muted-foreground hover:text-destructive transition-colors"
                        aria-label={t('secrets.remove', { key: s.name })}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                  {canWrite && (
                    <SecretValueForm
                      compact
                      label={s.name}
                      locked={s.status !== 'missing'}
                      confirmMessage={s.usedBy.length > 0
                        ? t('secrets.confirmReplace', { key: s.name, names: s.usedBy.join(', ') })
                        : t('secrets.confirmReplaceUnused', { key: s.name })}
                      onSave={(value) => save(s.name, value)}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}

          {canWrite && (
            <div className="space-y-2.5 pt-2">
              <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5"><Plus size={12} />{t('secrets.add')}</p>
              <div className="flex gap-2 flex-wrap">
                <input
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={t('secrets.keyPlaceholder')}
                  placeholder={t('secrets.keyPlaceholder')}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value.toUpperCase())}
                  className="flex-1 min-w-[12rem] bg-muted border border-border px-3 py-2 text-sm text-foreground font-mono focus:border-primary focus:outline-none"
                />
                <SecretValueForm
                  label={nameTrimmed || t('secrets.valuePlaceholder')}
                  disabled={!nameTrimmed || nameInvalid}
                  onSave={async (value) => { await save(nameTrimmed, value); setNewName(''); }}
                />
              </div>
              {nameInvalid && <p role="alert" className="text-xs text-red-700 dark:text-red-400">{t('secrets.badName')}</p>}
            </div>
          )}
        </div>
      )}

      {/* Servicios de la plataforma (informativo, abajo) */}
      <div className="bg-card p-5 border border-border space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t('secrets.platform')}</h3>
        {loadingPlatform ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <LoadingSquares size={12} />
            {t('secrets.checking')}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {Object.entries(PLATFORM_LABELS).map(([key, label]) => {
              const connected = platformServices?.[key] ?? false;
              return (
                <div key={key} className="flex items-center gap-2 text-xs">
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${connected ? 'bg-[#4CC38A]' : 'bg-muted-foreground/35'}`} aria-hidden="true" />
                  <span className={connected ? 'text-foreground' : 'text-muted-foreground'}>{t(label)}</span>
                </div>
              );
            })}
          </div>
        )}
        <p className="text-xs text-muted-foreground">{t('secrets.platformNote')}</p>
      </div>
    </div>
  );
}
