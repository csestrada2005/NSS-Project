import { useState, useEffect, useRef } from 'react';
import { Globe, Plus, Trash2, CheckCircle, Clock, AlertCircle, Info, Search, ShoppingCart } from 'lucide-react';
import { SupabaseService } from '@/services/SupabaseService';
import NebuLoader from '../brand/NebuLoader';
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
  const { t } = useForgeLang();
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
      <div className="text-center text-neutral-500 py-8 text-sm">
        {t('domains.needProject')}
      </div>
    );
  }

  const StatusBadge = ({ status }: { status: Domain['status'] }) => {
    if (status === 'active') {
      return (
        <span className="flex items-center gap-1.5 text-xs text-emerald-600 bg-emerald-400/10 px-2 py-0.5 rounded-full">
          <CheckCircle size={10} />
          {t('domains.status.active')}
        </span>
      );
    }
    if (status === 'pending') {
      return (
        <span className="flex items-center gap-1.5 text-xs text-amber-400 bg-amber-400/10 px-2 py-0.5 rounded-full animate-pulse">
          <Clock size={10} />
          {t('domains.status.pending')}
        </span>
      );
    }
    return (
      <span className="flex items-center gap-1.5 text-xs text-red-600 bg-red-400/10 px-2 py-0.5 rounded-full">
        <AlertCircle size={10} />
        {t('domains.status.error')}
      </span>
    );
  };

  // Con dominio propio, lo primero que se ve es CUÁL es; conectar/comprar otro queda plegado.
  const own = domains.find((d) => d.status === 'active') ?? null;
  const connectingOwn = !own ? domains.find((d) => d.status === 'pending') ?? null : null;
  const hasDomain = domains.length > 0;

  return (
    <div className="space-y-6">
      {own && (
        <div role="status" className="rounded-lg border border-emerald-800/50 bg-emerald-950/30 p-4 flex items-center gap-3">
          <CheckCircle size={18} className="text-emerald-600 shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">{t('domains.hasOwn')}</p>
            <a href={`https://${own.domain.replace(/^www\./, '')}`} target="_blank" rel="noreferrer" className="text-sm font-mono text-emerald-600 hover:underline break-all">{own.domain.replace(/^www\./, '')}</a>
            {unpublished ? (
              <div className="mt-1 space-y-2">
                <p className="text-xs text-foreground">{t('domains.nowPublish')}</p>
                {onOpenPublish && (
                  <button type="button" onClick={onOpenPublish} className="nebu-cta px-3 py-1.5 bg-primary hover:bg-primary/90 text-white rounded text-xs font-medium">{t('domains.goToPublish')}</button>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground mt-1">{t('domains.reviewAfter')}</p>
            )}
          </div>
        </div>
      )}
      {connectingOwn && (
        <div role="status" className="rounded-lg border border-amber-700/50 bg-amber-900/20 p-4 flex items-center gap-3">
          <LoadingSquares size={16} />
          <p className="text-sm text-amber-300">{t('domains.connectingOwn', { domain: connectingOwn.domain })}</p>
        </div>
      )}

      <details open={!hasDomain && !isLoading} className="group">
        <summary className={`${hasDomain ? '' : 'hidden'} cursor-pointer text-sm text-muted-foreground hover:text-foreground select-none`}>{t('domains.addAnother')}</summary>
        <div className="space-y-6 mt-4">
      {/* Add domain */}
      <div className="bg-background/50 rounded-lg p-4 border border-border border-l-4 border-l-primary">
        <h3 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-2">
          <Globe size={14} />
          {t('domains.title')}
        </h3>
        <div className="flex gap-2">
          <input
            type="text"
            placeholder={t('domains.placeholder')}
            value={newDomain}
            onChange={(e) => setNewDomain(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void connectDomain()}
            className="flex-1 bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
          />
          <button
            onClick={() => void connectDomain()}
            disabled={isConnecting || !newDomain.trim()}
            className="nebu-cta px-4 py-2 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white rounded text-sm font-medium transition-colors flex items-center gap-2"
          >
            {isConnecting ? <LoadingSquares size={14} /> : <Plus size={14} />}
            {t('domains.connect')}
          </button>
        </div>
        {assigned.filter((a) => !domains.some((d) => d.domain === a)).length > 0 && (
          <div className="mt-3 space-y-1.5">
            <p className="text-xs text-muted-foreground">{t('domains.assigned')}</p>
            <div className="flex flex-wrap gap-2">
              {assigned.filter((a) => !domains.some((d) => d.domain === a)).map((a) => (
                <button key={a} onClick={() => void connectDomain(a)} disabled={isConnecting}
                  className="px-3 py-1.5 bg-secondary hover:bg-accent text-foreground border border-border rounded text-xs font-mono transition-colors disabled:opacity-50">
                  {a}
                </button>
              ))}
            </div>
          </div>
        )}
        <p className="mt-3 text-xs text-muted-foreground">{t('domains.externalHint')}</p>
      </div>

      {/* Comprar un dominio por Wyrd (se cobra a la tarjeta de Nebu en Cloudflare) */}
      <div className="bg-background/50 rounded-lg p-4 border border-border border-l-4 border-l-primary space-y-3">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-2"><ShoppingCart size={14} />{t('domains.buy.title')}</h3>
        <div className="flex gap-2">
          <input
            type="text"
            placeholder={t('domains.buy.placeholder')}
            value={buyQuery}
            onChange={(e) => setBuyQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void search()}
            className="flex-1 bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
          />
          <button onClick={() => void search()} disabled={searching || !buyQuery.trim()} className="px-4 py-2 bg-secondary hover:bg-accent text-foreground border border-border rounded text-sm disabled:opacity-50 flex items-center gap-2">
            {searching ? <LoadingSquares size={14} /> : <Search size={14} />}
            {t('domains.buy.search')}
          </button>
        </div>
        {results && results.length === 0 && <p className="text-xs text-muted-foreground">{t('domains.buy.none')}</p>}
        {results && results.length > 0 && (
          <div className="space-y-1.5">
            {results.map((r) => (
              <div key={r.name} className="flex items-center gap-3 text-sm">
                <span className="flex-1 font-mono text-foreground">{r.name}</span>
                {r.registrable && r.price != null && <span className="text-xs text-muted-foreground">${r.price.toFixed(2)} USD{r.renewal != null && r.renewal !== r.price ? ` · ${t('domains.buy.renews', { price: r.renewal.toFixed(2) })}` : ''}</span>}
                {r.buyable
                  ? <button onClick={() => { setPicked(r); setConfirmText(''); setBuyNote(null); }} className="px-3 py-1 bg-secondary hover:bg-accent text-foreground border border-border rounded text-xs">{t('domains.buy.choose')}</button>
                  : <span className="text-xs text-muted-foreground">{r.reason === 'too_expensive' ? t('domains.buy.tooExpensive', { max: String(maxPrice) }) : r.reason === 'premium' ? t('domains.buy.premium') : r.reason === 'needs_data' ? t('domains.buy.needsData') : t('domains.buy.unavailable')}</span>}
              </div>
            ))}
          </div>
        )}
        {picked && (
          <div className="rounded border border-border bg-muted p-3 space-y-2">
            <p className="text-sm text-foreground">{t('domains.buy.confirmIntro', { domain: picked.name, price: (picked.price ?? 0).toFixed(2) })}</p>
            <p className="text-xs text-muted-foreground">{t('domains.buy.confirmType', { domain: picked.name })}</p>
            <div className="flex gap-2">
              <input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} className="flex-1 bg-background border border-border rounded px-3 py-2 text-sm font-mono text-foreground focus:border-primary focus:outline-none" />
              <button onClick={() => void buy()} disabled={buying || confirmText.trim().toLowerCase() !== picked.name} className="nebu-cta px-4 py-2 bg-primary hover:bg-primary/90 disabled:opacity-50 text-white rounded text-sm font-medium flex items-center gap-2">
                {buying ? <LoadingSquares size={14} /> : <ShoppingCart size={14} />}
                {t('domains.buy.confirm')}
              </button>
              <button onClick={() => { setPicked(null); setConfirmText(''); }} disabled={buying} className="px-3 py-2 bg-secondary hover:bg-accent text-foreground border border-border rounded text-sm disabled:opacity-50">{t('common.cancel')}</button>
            </div>
          </div>
        )}
        {buyNote && <p role="status" className="text-xs text-muted-foreground">{buyNote}</p>}
      </div>

        </div>
      </details>

      {error && (
        <div className="bg-red-900/20 border border-red-700/40 rounded-lg p-3 text-sm text-red-600">
          {error}
        </div>
      )}

      {/* Domain list */}
      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-8 text-neutral-500 gap-3 text-sm">
          <NebuLoader size={96} />
          {t('domains.loading')}
        </div>
      ) : domains.length === 0 ? (
        <div className="text-center text-neutral-500 py-6 text-sm">
          {t('domains.empty')}
        </div>
      ) : (
        <div className="space-y-2">
          {domains.map((domain) => (
            <div key={domain.id} className="bg-neutral-800/50 p-3 rounded border border-neutral-700 group space-y-2">
              <div className="flex items-center gap-3">
                <Globe size={14} className="text-neutral-500 shrink-0" />
                <span className="flex-1 font-mono text-sm text-neutral-200">{domain.domain}</span>
                <StatusBadge status={domain.status} />
                <button
                  onClick={() => deleteDomain(domain.id)}
                  className="p-1.5 text-neutral-600 hover:text-red-600 transition-colors opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  title={t('domains.remove')}
                  aria-label={t('domains.remove')}
                >
                  <Trash2 size={14} />
                </button>
              </div>
              {domain.nameServers && domain.nameServers.length > 0 && (
                <div className="text-xs text-muted-foreground space-y-1">
                  <p>{t('domains.nameservers')}</p>
                  {domain.nameServers.map((ns) => (
                    <code key={ns} className="block font-mono text-foreground bg-muted px-2 py-1 rounded">{ns}</code>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Los registros DNS los pone Wyrd solo (sin proxy, con su marca); el dueño no copia nada */}
      <div className="bg-background/50 border border-border border-l-4 border-l-primary rounded-lg p-4">
        <div className="flex items-start gap-2">
          <Info size={14} className="text-primary mt-0.5 shrink-0" />
          <p className="text-xs text-muted-foreground">{t('domains.autoDns')}</p>
        </div>
      </div>
    </div>
  );
}
