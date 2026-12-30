import { AlertTriangle, CheckCircle, MessageSquare, Rocket } from 'lucide-react';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import type { ForgeKey } from '@/i18n/forge/en';
import type { SiteAudit, SiteAuditFinding } from '../../services/PlatformService';

const fmtBytes = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);

/** W3: el pedido que «Arreglar con el chat» deja escrito en la caja (no se envía). Sin los pesos: no son algo que arreglar. */
export function auditChatText(findings: SiteAuditFinding[], t: (k: ForgeKey, v?: Record<string, string>) => string): string {
  const line = (f: SiteAuditFinding) => `- ${t(`siteCheck.k.${f.tipo}` as ForgeKey, { where: f.donde, detail: f.detalle })}`;
  return [t('siteCheck.chatIntro'), ...findings.filter((f) => f.gravedad === 'antes').map(line), ...findings.filter((f) => f.gravedad === 'espera').map(line)].join('\n');
}

/** W3: informe de la revisión. Con `onPublishAnyway` sale desde Publicar; sin él, desde «Revisar sitio». */
export function SiteAuditReport({ audit, onPublishAnyway, onDraftInChat }: { audit: SiteAudit; onPublishAnyway?: () => void; onDraftInChat?: (text: string) => void }) {
  const { t } = useForgeLang();
  const label = (f: SiteAuditFinding) => t(`siteCheck.k.${f.tipo}` as ForgeKey, { where: f.donde, detail: f.detalle });
  const before = audit.findings.filter((f) => f.gravedad === 'antes');
  const later = audit.findings.filter((f) => f.gravedad === 'espera');
  const weight = t('siteCheck.weight', { total: fmtBytes(audit.peso.total), home: fmtBytes(audit.peso.inicio) });

  if (audit.findings.length === 0) {
    return (
      <div data-testid="site-audit-clean" className="flex items-center gap-2.5 p-3 bg-emerald-600/[0.08] dark:bg-[#4CC38A]/[0.08] border border-emerald-600/35 dark:border-[#4CC38A]/35 text-sm text-foreground">
        <CheckCircle size={15} className="text-emerald-700 dark:text-[#4CC38A] shrink-0" />
        <span>{t('siteCheck.clean')} <span className="text-muted-foreground">· {weight}</span></span>
      </div>
    );
  }
  return (
    <div data-testid="site-audit" className="p-4 bg-amber-500/[0.08] border border-amber-600/40 dark:border-amber-500/35 text-sm text-foreground space-y-3">
      <p className="flex items-start gap-2 font-semibold"><AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />{t('siteCheck.title')}</p>
      {[{ name: t('siteCheck.before'), list: before, strong: true }, { name: t('siteCheck.later'), list: later, strong: false }].filter((g) => g.list.length > 0).map((g) => (
        <div key={g.name}>
          <h4 className={g.strong ? 'text-xs font-semibold uppercase tracking-wider text-foreground' : 'text-xs font-medium uppercase tracking-wider text-muted-foreground'}>{g.name}</h4>
          <ul className="mt-1.5 list-disc pl-5 space-y-0.5 text-sm">{g.list.map((f, i) => <li key={i}>{label(f)}</li>)}</ul>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">{weight}</p>
      <div className="flex items-center gap-2 flex-wrap pt-1">
        {onDraftInChat && (
          <button type="button" onClick={() => onDraftInChat(auditChatText(audit.findings, t))} className="nebu-cta inline-flex items-center gap-2 h-8 px-3 text-xs font-semibold">
            <MessageSquare size={12} />{t('siteCheck.fixInChat')}
          </button>
        )}
        {onPublishAnyway && (
          <button type="button" onClick={onPublishAnyway} className="inline-flex items-center gap-2 h-8 px-3 bg-card hover:bg-accent text-foreground text-xs font-medium border border-border transition-colors">
            <Rocket size={12} />{t('siteCheck.publishAnyway')}
          </button>
        )}
      </div>
    </div>
  );
}
