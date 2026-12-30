import { useState, useEffect, useRef } from 'react';
import { Globe, Plus, Trash2, Info, Search, ShoppingCart, Copy, Check, ExternalLink } from 'lucide-react';
import { SupabaseService } from '@/services/SupabaseService';
import LoadingSquares from '../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { wyrdConfirm } from '@/components/ui/wyrdDialog';
import type { ForgeKey } from '@/i18n/forge/en';
import { platformService } from '@/services/PlatformService';

interface Domain {
  id: string;
  domain: string;
  status: 'pending' | 'active' | 'error';
  created_at: string;
  /** Dominio traído de otro proveedor y aún sin apuntar a Cloudflare: los nameservers que el dueño debe poner. */
  nameServers?: string[] | null;
}

interface DomainsPanelProps {
  projectId: string | null;
  /** CF2: «Ir a Publicar» cuando el dominio ya está y el sitio aún no se publica. */
  onOpenPublish?: () => void;
}

async function getAuthHeader() {
  const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
  return { 'Content-Type': 'application/json', Authorization };
}

export function DomainsPanel({ projectId, onOpenPublish }: DomainsPanelProps) {
  const [domains, setDomains] = useState<Domain[]>([]);
  const { t, lang } = useForgeLang();
  const [copiedNs, setCopiedNs] = useState<string | null>(null);
  const copyNs = (ns: string) => {
    void navigator.clipboard.writeText(ns);
    setCopiedNs(ns);
    setTimeout(() => setCopiedNs((cur) => (cur === ns ? null : cur)), 2000);
  };
  const [newDomain, setNewDomain] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Dominios que el equipo de Nebu asignó a ESTE proyecto (los demás de la cuenta no se ven).
  const [assigned, setAssigned] = useState<string[]>([]);
  // CF2: el sitio nunca se publicó (con dominio recién conectado, falta dar Publicar).
  const [unpublished, setUnpublished] = useState(false);
  const loadPublished = () => { if (projectId) platformService.getDeploymentStatus(projectId).then((s) => setUnpublished(s.status === 'never'), () => {}); };

  // Comprar un dominio (F4): buscar → elegir → escribir el nombre para confirmar → comprar → conectar.
  interface SearchResult { name: string; registrable: boolean; price: number | null; renewal: number | null; buyable: boolean; reason: string | null }
  const [buyQuery, setBuyQuery] = useState('');
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [maxPrice, setMaxPrice] = useState(15);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<SearchResult | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [buying, setBuying] = useState(false);
  const [buyNote, setBuyNote] = useState<string | null>(null);

  const search = async () => {
    if (!projectId || !buyQuery.trim()) return;
    setSearching(true); setBuyNote(null); setPicked(null); setConfirmText('');
    try {
      const response = await fetch(`/api/domains/${projectId}/search?q=${encodeURIComponent(buyQuery.trim())}`, { headers: await getAuthHeader() });
      const data = await response.json();
      if (!response.ok) { setBuyNote(data.error || t('domains.buy.searchFailed')); setResults(null); return; }
      setResults(data.results ?? []);
      if (typeof data.maxPrice === 'number') setMaxPrice(data.maxPrice);
    } catch { setBuyNote(t('domains.buy.searchFailed')); } finally { setSearching(false); }
  };

  const buy = async () => {
    if (!projectId || !picked) return;
    setBuying(true); setBuyNote(null);
    try {
      const headers = await getAuthHeader();
      const response = await fetch(`/api/domains/${projectId}/purchase`, { method: 'POST', headers, body: JSON.stringify({ domain: picked.name, confirm: confirmText }) });
      const data = await response.json();
      if (!response.ok) {
        setBuyNote(data.code === 'NOT_COMPLETED' ? `${data.error} (${data.state})` : data.code === 'BOUGHT_NOT_ASSIGNED' ? data.error : data.detail ? `${data.error}: ${data.detail}` : (t(`domains.buy.err.${data.code}` as ForgeKey) !== `domains.buy.err.${data.code}` ? t(`domains.buy.err.${data.code}` as ForgeKey) : data.error || t('domains.buy.failed')));
        return;
      }
      const bought = picked.name;
      setPicked(null); setConfirmText(''); setResults(null); setBuyQuery('');
      setBuyNote(t('domains.buy.done', { domain: bought }));
      await loadAssigned();
      await connectDomain(bought); // se conecta al sitio de una vez
    } catch { setBuyNote(t('domains.buy.failed')); } finally { setBuying(false); }
  };

  const loadAssigned = async () => {
    if (!projectId) return;
    try {
      const response = await fetch(`/api/domains/${projectId}/grants`, { headers: await getAuthHeader() });
      const data = await response.json();
      setAssigned(Array.isArray(data) ? data.map((g: { domain: string }) => g.domain) : []);
    } catch { /* ignore */ }
  };

  useEffect(() => {
    if (!projectId) { setIsLoading(false); return; }
    loadDomains();
    loadAssigned();
    loadPublished();
    return () => { if (pollRef.current) clearTimeout(pollRef.current); };
  }, [projectId]);

  // Auto-refresh while any domain is pending
  useEffect(() => {
    const hasPending = domains.some(d => d.status === 'pending');
    if (hasPending && projectId) {
      pollRef.current = setTimeout(() => loadDomains(), 15000);
    }
    return () => { if (pollRef.current) clearTimeout(pollRef.current); };
  }, [domains]);

  const loadDomains = async () => {
    if (!projectId) return;
    try {
      const headers = await getAuthHeader();
      const response = await fetch(`/api/domains/${projectId}`, { headers });
      const data = await response.json();
      setDomains(Array.isArray(data) ? data : []);
    } catch (e: any) {
      setError(e?.message || t('domains.loadFailed'));
    } finally {
      setIsLoading(false);
    }
  };

  const connectDomain = async (picked?: string) => {
    const value = (picked ?? newDomain).trim();
    if (!value || !projectId) return;
    setIsConnecting(true);
    setError(null);
    try {
      const headers = await getAuthHeader();
      const response = await fetch(`/api/domains/${projectId}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ domain: value }),
      });
      const data = await response.json();
      if (!response.ok) {
        const clash = Array.isArray(data.conflicts) && data.conflicts.length > 0
          ? ` (${data.conflicts.map((c: { type: string; name: string; content: string }) => `${c.type} ${c.name} → ${c.content}`).join('; ')})`
          : '';
        setError((data.error || t('domains.connectFailed')) + (data.detail ? ` (${data.detail})` : '') + clash);
        return;
      }
      setNewDomain('');
      await Promise.all([loadDomains(), loadAssigned()]);
      loadPublished();
    } catch (e: any) {
      setError(e?.message || t('domains.connectFailed'));
    } finally {
      setIsConnecting(false);
    }
  };

  const deleteDomain = async (domainId: string) => {
    if (!(await wyrdConfirm({ message: t('domains.confirmRemove'), confirmLabel: t('dialog.remove'), danger: true }))) return;
    try {
      const headers = await getAuthHeader();
      await fetch(`/api/domains/${domainId}`, { method: 'DELETE', headers });
      setDomains(prev => prev.filter(d => d.id !== domainId));
    } catch (e: any) {
      setError(e?.message || t('domains.removeFailed'));
    }
  };

  if (!projectId) {
    return (
      <div className="bg-card border border-border p-6 text-center text-muted-foreground text-sm">
        {t('domains.needProject')}
      </div>
    );
  }

  const StatusLabel = ({ status }: { status: Domain['status'] }) => {
    if (status === 'active') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-[#4CC38A] shrink-0">
          <span className="w-1.5 h-1.5 rounded-full bg-[#4CC38A]" aria-hidden="true" />
          {t('domains.status.active')}
        </span>
      );
    }
    if (status === 'pending') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300 shrink-0">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500" aria-hidden="true" />
          {t('domains.status.pending')}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400 shrink-0">
        <span className="w-1.5 h-1.5 rounded-full bg-destructive" aria-hidden="true" />
        {t('domains.status.error')}
      </span>
    );
  };

  // Con dominio propio, lo primero que se ve es la lista limpia; conectar/comprar otro queda plegado.
  const own = domains.find((d) => d.status === 'active') ?? null;
  const connectingOwn = !own ? domains.find((d) => d.status === 'pending') ?? null : null;
  const hasDomain = domains.length > 0;

  return (
    <div className="space-y-5">
      {/* Dominios conectados (unificado sin duplicar banner + lista) */}
      {isLoading ? (
        <div className="bg-card border border-border p-5 flex items-center gap-2.5 text-sm text-muted-foreground" role="status">
          <LoadingSquares size={14} />
          {t('domains.loading')}
        </div>
      ) : hasDomain && (
        <div className="bg-card border border-border">
          {connectingOwn && (
            <div role="status" className="px-5 py-3 bg-amber-500/[0.08] border-b border-amber-600/35 dark:border-amber-500/30 flex items-center gap-2.5">
              <LoadingSquares size={13} />
              <p className="text-xs text-amber-900 dark:text-amber-200">{t('domains.connectingOwn', { domain: connectingOwn.domain })}</p>
            </div>
          )}
          <div className="divide-y divide-border">
            {domains.map((domain) => {
              const cleanHost = domain.domain.replace(/^www\./, '');
              return (
                <div key={domain.id} className="p-4 sm:px-5 space-y-3">
                  <div className="flex items-center gap-3 flex-wrap">
                    <Globe size={15} className="text-muted-foreground shrink-0" />
                    {domain.status === 'active' ? (
                      <a
                        href={`https://${cleanHost}`}
                        target="_blank"
                        rel="noreferrer"
                        className="flex-1 min-w-0 inline-flex items-center gap-1.5 font-mono text-sm font-medium text-foreground hover:text-primary transition-colors break-all"
                      >
                        <span>{cleanHost}</span>
                        <ExternalLink size={12} className="shrink-0 text-muted-foreground" />
                      </a>
                    ) : (
                      <span className="flex-1 min-w-0 font-mono text-sm text-foreground break-all">{domain.domain}</span>
                    )}
                    <StatusLabel status={domain.status} />
                    <button
                      type="button"
                      onClick={() => deleteDomain(domain.id)}
                      className="p-1.5 text-muted-foreground hover:text-destructive transition-colors"
                      title={t('domains.remove')}
                      aria-label={t('domains.remove')}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>

                  {domain.id === own?.id && (
                    unpublished ? (
                      <div className="pt-2 border-t border-border/60 flex items-center justify-between gap-3 flex-wrap">
                        <p className="text-xs text-foreground">{t('domains.nowPublish')}</p>
                        {onOpenPublish && (
                          <button type="button" onClick={onOpenPublish} className="nebu-cta h-8 px-3 text-xs font-semibold">
                            {t('domains.goToPublish')}
                          </button>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">{t('domains.reviewAfter')}</p>
                    )
                  )}

                  {domain.nameServers && domain.nameServers.length > 0 && (
                    <div className="pt-2 border-t border-border/60 text-xs text-muted-foreground space-y-1.5">
                      <p>{t('domains.nameservers')}</p>
                      <div className="space-y-1">
                        {domain.nameServers.map((ns) => (
                          <div key={ns} className="flex items-center justify-between gap-2 bg-muted border border-border px-2.5 py-1.5">
                            <code className="font-mono text-foreground break-all">{ns}</code>
                            <button
                              type="button"
                              onClick={() => copyNs(ns)}
                              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground shrink-0 transition-colors"
                              aria-label={lang === 'es' ? `Copiar ${ns}` : `Copy ${ns}`}
                            >
                              {copiedNs === ns ? <Check size={12} className="text-emerald-700 dark:text-[#4CC38A]" /> : <Copy size={12} />}
                              <span>{copiedNs === ns ? t('deploy.copied') : (lang === 'es' ? 'Copiar' : 'Copy')}</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="bg-destructive/[0.08] border border-destructive/40 p-3.5 text-sm text-red-800 dark:text-red-300">
          {error}
        </div>
      )}

      <details open={!hasDomain && !isLoading} className="group">
        <summary className={`${hasDomain ? '' : 'hidden'} cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground select-none`}>
          {t('domains.addAnother')}
        </summary>
        <div className={`space-y-5 ${hasDomain ? 'mt-4' : ''}`}>
          {/* Conectar dominio propio */}
          <div className="bg-card p-5 border border-border space-y-3">
            <h3 className="text-sm font-semibold text-foreground">{t('domains.title')}</h3>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder={t('domains.placeholder')}
                value={newDomain}
                onChange={(e) => setNewDomain(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void connectDomain()}
                className="flex-1 bg-muted border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void connectDomain()}
                disabled={isConnecting || !newDomain.trim()}
                className="nebu-cta h-9 px-4 disabled:opacity-50 text-sm font-semibold transition-colors inline-flex items-center gap-2 shrink-0"
              >
                {isConnecting ? <LoadingSquares size={14} /> : <Plus size={14} />}
                {t('domains.connect')}
              </button>
            </div>
            {assigned.filter((a) => !domains.some((d) => d.domain === a)).length > 0 && (
              <div className="pt-1 space-y-1.5">
                <p className="text-xs text-muted-foreground">{t('domains.assigned')}</p>
                <div className="flex flex-wrap gap-2">
                  {assigned.filter((a) => !domains.some((d) => d.domain === a)).map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => void connectDomain(a)}
                      disabled={isConnecting}
                      className="px-3 py-1.5 bg-secondary/50 hover:bg-accent text-foreground border border-border text-xs font-mono transition-colors disabled:opacity-50"
                    >
                      {a}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <p className="text-xs text-muted-foreground">{t('domains.externalHint')}</p>
          </div>

          {/* Comprar un dominio por Wyrd */}
          <div className="bg-card p-5 border border-border space-y-3">
            <h3 className="text-sm font-semibold text-foreground">{t('domains.buy.title')}</h3>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder={t('domains.buy.placeholder')}
                value={buyQuery}
                onChange={(e) => setBuyQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void search()}
                className="flex-1 bg-muted border border-border px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void search()}
                disabled={searching || !buyQuery.trim()}
                className="inline-flex items-center gap-2 h-9 px-4 bg-secondary/40 hover:bg-accent text-foreground border border-border hover:border-foreground/50 text-sm font-medium disabled:opacity-50 transition-colors shrink-0"
              >
                {searching ? <LoadingSquares size={14} /> : <Search size={14} />}
                {t('domains.buy.search')}
              </button>
            </div>
            {results && results.length === 0 && <p className="text-xs text-muted-foreground">{t('domains.buy.none')}</p>}
            {results && results.length > 0 && (
              <div className="divide-y divide-border border-t border-border pt-1">
                {results.map((r) => (
                  <div key={r.name} className="flex items-center gap-3 py-2.5 text-sm">
                    <span className="flex-1 font-mono text-foreground">{r.name}</span>
                    {r.registrable && r.price != null && (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        ${r.price.toFixed(2)} USD{r.renewal != null && r.renewal !== r.price ? ` · ${t('domains.buy.renews', { price: r.renewal.toFixed(2) })}` : ''}
                      </span>
                    )}
                    {r.buyable
                      ? (
                        <button
                          type="button"
                          onClick={() => { setPicked(r); setConfirmText(''); setBuyNote(null); }}
                          className="h-7 px-3 bg-secondary/40 hover:bg-accent text-foreground border border-border hover:border-foreground/50 text-xs font-medium transition-colors"
                        >
                          {t('domains.buy.choose')}
                        </button>
                      )
                      : (
                        <span className="text-xs text-muted-foreground">
                          {r.reason === 'too_expensive' ? t('domains.buy.tooExpensive', { max: String(maxPrice) }) : r.reason === 'premium' ? t('domains.buy.premium') : r.reason === 'needs_data' ? t('domains.buy.needsData') : t('domains.buy.unavailable')}
                        </span>
                      )}
                  </div>
                ))}
              </div>
            )}
            {picked && (
              <div className="pt-4 mt-2 border-t border-border space-y-2.5">
                <p className="text-sm text-foreground">{t('domains.buy.confirmIntro', { domain: picked.name, price: (picked.price ?? 0).toFixed(2) })}</p>
                <p className="text-xs text-muted-foreground">{t('domains.buy.confirmType', { domain: picked.name })}</p>
                <div className="flex gap-2 flex-wrap">
                  <input
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value)}
                    className="flex-1 min-w-[12rem] bg-muted border border-border px-3 py-2 text-sm font-mono text-foreground focus:border-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void buy()}
                    disabled={buying || confirmText.trim().toLowerCase() !== picked.name}
                    className="nebu-cta h-9 px-4 disabled:opacity-50 text-sm font-semibold inline-flex items-center gap-2"
                  >
                    {buying ? <LoadingSquares size={14} /> : <ShoppingCart size={14} />}
                    {t('domains.buy.confirm')}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setPicked(null); setConfirmText(''); }}
                    disabled={buying}
                    className="h-9 px-3 bg-secondary/40 hover:bg-accent text-foreground border border-border text-sm disabled:opacity-50 transition-colors"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </div>
            )}
            {buyNote && <p role="status" className="text-xs text-muted-foreground">{buyNote}</p>}
          </div>
        </div>
      </details>

      {/* Nota discreta sobre DNS automático */}
      <p className="flex items-start gap-2 text-xs text-muted-foreground pt-1">
        <Info size={14} className="text-muted-foreground/70 mt-0.5 shrink-0" />
        <span>{t('domains.autoDns')}</span>
      </p>
    </div>
  );
}
