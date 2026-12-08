import { useEffect, useMemo, useState } from 'react';
import { Search, Wrench } from 'lucide-react';
import { platformService } from '@/services/PlatformService';
import { auditSeo, SEO_WARN_ONLY } from '@/utils/seoAudit.js';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { Working } from '../Working';
import type { ForgeKey } from '@/i18n/forge/en';

/** B9a: Analíticas → Google (SEO). La revisión es local y gratis (archivos del editor); «Arreglar SEO» manda el pedido al chat. */
export function SeoPanel({ projectId, files, onFixInChat }: { projectId: string | null; files?: Map<string, string>; onFixInChat?: (message: string) => void }) {
  const { t } = useForgeLang();
  const [url, setUrl] = useState<string | null | undefined>(undefined);   // undefined = todavía leyendo la dirección publicada
  useEffect(() => {
    if (!projectId) return;
    let alive = true;
    platformService.getDeploymentStatus(projectId).then((s) => { if (alive) setUrl(s?.url ?? null); }).catch(() => { if (alive) setUrl(null); });
    return () => { alive = false; };
  }, [projectId]);
  const audit = useMemo(() => (files && url !== undefined ? auditSeo(files, url) : null), [files, url]);
  if (projectId && files && url === undefined) return <div className="flex justify-center py-6"><Working label={t('common.loading')} /></div>;
  if (!audit || audit.pages.length === 0) return null;

  const label = (k: string, imgs = 0, words = 0) => t(`seo.k.${k}` as ForgeKey, { count: String(k === 'thin_text' ? words : imgs) });
  const groups = [
    { name: t('seo.site'), issues: audit.site, imgs: 0, words: 0 },
    ...audit.pages.map((p) => ({ name: p.path, issues: p.issues, imgs: p.imgs, words: p.words ?? 0 })),
  ].filter((g) => g.issues.length > 0);

  return (
    <div className="bg-background/50 border border-border border-l-4 border-l-primary rounded-xl p-3 space-y-3">
      {groups.length === 0 && <p className="text-sm text-foreground">{t('seo.allGood')}</p>}
      <div className="grid gap-x-4 gap-y-3 md:grid-cols-2 xl:grid-cols-3">
      {groups.map((g) => {
        const fix = g.issues.filter((k) => !SEO_WARN_ONLY.includes(k));
        const warn = g.issues.filter((k) => SEO_WARN_ONLY.includes(k));
        return (
          <div key={g.name}>
            <h4 className="text-sm font-medium text-foreground">{g.name}</h4>
            <ul className="mt-1 list-disc pl-5 text-xs text-foreground space-y-0.5">
              {fix.map((k) => <li key={k} className={/^(noindex_home|robots_blocks_all)$/.test(k) ? 'text-red-500 font-medium' : ''}>{label(k, g.imgs, g.words)}</li>)}
            </ul>
            {warn.length > 0 && (
              <>
                <p className="mt-1 text-xs text-muted-foreground">{t('seo.warnOnly')}</p>
                <ul className="list-disc pl-5 text-xs text-muted-foreground space-y-0.5">{warn.map((k) => <li key={k}>{label(k, g.imgs, g.words)}</li>)}</ul>
              </>
            )}
          </div>
        );
      })}
      </div>
      {onFixInChat && (
        <div>
          <div className="flex flex-wrap gap-2">
            {audit.fixable > 0 && (
              <button
                type="button"
                onClick={() => onFixInChat(t('seo.fixMessage'))}
                className="nebu-cta px-4 py-1.5 bg-primary hover:bg-primary/90 text-white text-sm rounded-lg transition-colors flex items-center gap-2"
              >
                <Wrench size={16} /> {t('seo.fix')}
              </button>
            )}
            {/* SEO2: informe como el de un consultor; solo lee (el servidor lo corre en modo Chat). */}
            <button
              type="button"
              onClick={() => onFixInChat(t('seo.reviewMessage'))}
              className="px-4 py-1.5 border border-border hover:bg-accent text-foreground text-sm rounded-lg transition-colors flex items-center gap-2"
            >
              <Search size={16} /> {t('seo.review')}
            </button>
          </div>
          {audit.fixable > 0 && <p className="mt-2 text-xs text-muted-foreground">{t('seo.fixHint')}</p>}
          <p className="mt-1 text-xs text-muted-foreground">{t('seo.reviewHint')}</p>
        </div>
      )}
    </div>
  );
}
