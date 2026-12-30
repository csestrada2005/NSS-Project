import { useEffect, useMemo, useState } from 'react';
import { Search, Wrench } from 'lucide-react';
import { platformService } from '@/services/PlatformService';
import { auditSeo, SEO_WARN_ONLY } from '@/utils/seoAudit.js';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { Working } from '../Working';
import type { ForgeKey } from '@/i18n/forge/en';

/** B9a: Analíticas → Google (SEO). La revisión es local y gratis (archivos del editor); «Arreglar SEO» manda el pedido al chat. */
export function SeoPanel({ projectId, files, onFixInChat }: { projectId: string | null; files?: Map<string, string>; onFixInChat?: (message: string) => void }) {
  const { t, lang } = useForgeLang();
  const [url, setUrl] = useState<string | null | undefined>(undefined);   // undefined = todavía leyendo la dirección publicada
  useEffect(() => {
    if (!projectId) return;
    let alive = true;
    platformService.getDeploymentStatus(projectId).then((s) => { if (alive) setUrl(s?.url ?? null); }).catch(() => { if (alive) setUrl(null); });
    return () => { alive = false; };
  }, [projectId]);
  const audit = useMemo(() => (files && url !== undefined ? auditSeo(files, url) : null), [files, url]);
  if (projectId && files && url === undefined) return <div className="bg-card border border-border p-5 flex justify-center"><Working label={t('common.loading')} /></div>;
  if (!audit || audit.pages.length === 0) {
    return (
      <div className="bg-card border border-border p-5 text-sm text-muted-foreground">
        {lang === 'es' ? 'Aún no hay páginas HTML cargadas para revisar el SEO.' : 'No HTML pages loaded yet to audit SEO.'}
      </div>
    );
  }

  const label = (k: string, imgs = 0, words = 0) => t(`seo.k.${k}` as ForgeKey, { count: String(k === 'thin_text' ? words : imgs) });
  const groups = [
    { name: t('seo.site'), issues: audit.site, imgs: 0, words: 0 },
    ...audit.pages.map((p) => ({ name: p.path, issues: p.issues, imgs: p.imgs, words: p.words ?? 0 })),
  ].filter((g) => g.issues.length > 0);

  return (
    <div className="bg-card border border-border p-5 space-y-4">
      {groups.length === 0 ? (
        <p className="flex items-center gap-2 text-sm font-medium text-emerald-700 dark:text-[#4CC38A]">
          <span className="w-1.5 h-1.5 rounded-full bg-[#4CC38A]" aria-hidden="true" />
          {t('seo.allGood')}
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {groups.map((g) => {
            const fix = g.issues.filter((k) => !SEO_WARN_ONLY.includes(k));
            const warn = g.issues.filter((k) => SEO_WARN_ONLY.includes(k));
            return (
              <div key={g.name} className="border-t border-border pt-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-foreground truncate">{g.name}</h4>
                  <span className="text-xs text-muted-foreground tabular-nums shrink-0">{g.issues.length}</span>
                </div>
                {fix.length > 0 && (
                  <ul className="list-disc pl-5 text-xs text-foreground space-y-0.5">
                    {fix.map((k) => (
                      <li key={k} className={/^(noindex_home|robots_blocks_all)$/.test(k) ? 'text-red-700 dark:text-red-400 font-semibold' : ''}>
                        {label(k, g.imgs, g.words)}
                      </li>
                    ))}
                  </ul>
                )}
                {warn.length > 0 && (
                  <div className="pt-1">
                    <p className="text-[11px] font-medium text-muted-foreground">{t('seo.warnOnly')}</p>
                    <ul className="list-disc pl-5 text-xs text-muted-foreground space-y-0.5 mt-0.5">{warn.map((k) => <li key={k}>{label(k, g.imgs, g.words)}</li>)}</ul>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {onFixInChat && (
        <div className="pt-3 border-t border-border space-y-2.5">
          <div className="flex flex-wrap gap-2.5">
            {audit.fixable > 0 && (
              <button
                type="button"
                onClick={() => onFixInChat(t('seo.fixMessage'))}
                className="nebu-cta h-9 px-4 text-sm font-semibold transition-colors inline-flex items-center gap-2"
              >
                <Wrench size={14} /> {t('seo.fix')}
              </button>
            )}
            <button
              type="button"
              onClick={() => onFixInChat(t('seo.reviewMessage'))}
              className="inline-flex items-center gap-2 h-9 px-3.5 border border-border bg-secondary/40 hover:border-foreground/50 hover:bg-accent text-foreground text-sm font-medium transition-colors"
            >
              <Search size={14} /> {t('seo.review')}
            </button>
          </div>
          <div className="space-y-0.5 text-xs text-muted-foreground">
            {audit.fixable > 0 && <p>{t('seo.fixHint')}</p>}
            <p>{t('seo.reviewHint')}</p>
          </div>
        </div>
      )}
    </div>
  );
}
