import { AlertTriangle, MessageSquare, Rocket } from 'lucide-react';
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
    return <p data-testid="site-audit-clean" className="mb-4 text-sm text-foreground">{t('siteCheck.clean')} <span className="text-muted-foreground">{weight}</span></p>;
  }
  return (
    <div data-testid="site-audit" className="mb-4 p-3 bg-amber-950/40 border border-amber-700/40 rounded-lg text-sm text-amber-200 space-y-3">
      <p className="flex items-start gap-2 font-medium"><AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-400" />{t('siteCheck.title')}</p>
      {[{ name: t('siteCheck.before'), list: before, strong: true }, { name: t('siteCheck.later'), list: later, strong: false }].filter((g) => g.list.length > 0).map((g) => (
        <div key={g.name}>
          <h4 className={g.strong ? 'font-semibold text-amber-100' : 'font-medium'}>{g.name}</h4>
          <ul className="mt-1 list-disc pl-5 space-y-0.5">{g.list.map((f, i) => <li key={i}>{label(f)}</li>)}</ul>
        </div>
      ))}
      <p className="text-xs text-amber-200/80">{weight}</p>
      <div className="flex items-center gap-2 flex-wrap">
        {onPublishAnyway && (
          <button type="button" onClick={onPublishAnyway} className="inline-flex items-center gap-2 px-3 py-1.5 bg-muted hover:bg-accent text-foreground rounded text-xs font-medium border border-border">
            <Rocket size={12} />{t('siteCheck.publishAnyway')}
          </button>
        )}
        {onDraftInChat && (
          <button type="button" onClick={() => onDraftInChat(auditChatText(audit.findings, t))} className="nebu-cta inline-flex items-center gap-2 px-3 py-1.5 bg-primary hover:bg-primary/90 text-white rounded text-xs font-medium">
            <MessageSquare size={12} />{t('siteCheck.fixInChat')}
          </button>
        )}
      </div>
    </div>
  );
}
