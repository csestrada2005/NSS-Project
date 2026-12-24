import { useEffect, useState } from 'react';
import { X, Lock, Github, Rocket, Database, Globe, Mail, BarChart3, ShieldCheck, Sparkles, Layers, StickyNote, ShoppingBag } from 'lucide-react';
import { DeployManager } from '../deploy/DeployManager';
import { gitHubService } from '../../services/GitHubService';
import type { FileSystemTree } from '@webcontainer/api';
import { SchemaViewer } from './db/SchemaViewer';
import { StaticTablesView } from './db/StaticTablesView';
import { StaticUsersPanel } from './db/StaticUsersPanel';
import { SQLEditor } from './db/SQLEditor';
import { SecretsPanel } from './db/SecretsPanel';
import { RolesPanel } from './db/RolesPanel';
import { DatabaseOverview } from './db/DatabaseOverview';
import { StaticDatabasePanel } from './db/StaticDatabasePanel';
import { EdgeFunctionsPanel } from './db/EdgeFunctionsPanel';
import { LogsViewer } from './db/LogsViewer';
import { UsagePanel } from './db/UsagePanel';
import { LighthousePanel } from './analytics/LighthousePanel';
import { has3d } from '@/utils/perfAudit.js';
import { StaticVisitsPanel } from './analytics/StaticVisitsPanel';
import { SearchConsolePanel } from './analytics/SearchConsolePanel';
import { CountVisitsToggle } from './analytics/CountVisitsToggle';
import { SeoPanel } from './analytics/SeoPanel';
import { DomainsPanel } from './DomainsPanel';
import { EmailPanel } from './EmailPanel';
import { SecurityPanel } from './SecurityPanel';
import { GoogleConnectorPanel } from './GoogleConnectorPanel';
import { BiuboxSection } from './BiuboxSection';
import { ShopSection } from './ShopSection';
import { SiteAiPanel, siteAiEnabled } from './SiteAiPanel';
import { StaticNotesPanel } from './StaticNotesPanel';
import { StaticDesignPanel, type DesignChange } from './StaticDesignPanel';
import LoadingSquares from '../brand/LoadingSquares';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { t as tNow } from '@/i18n/forge/lang';
import type { ForgeKey } from '@/i18n/forge/en';
import { firstBusy, useBusy } from '@/utils/busyRegistry';
import { wyrdToast } from '@/utils/wyrdToast';

interface SettingsModalProps {
  onClose: () => void;
  /** B1: sitio importado (cambia el texto del aviso de seguridad al publicar). */
  isStatic?: boolean;
  fileTree: FileSystemTree;
  files?: Map<string, string>;
  projectId?: string | null;
  /** Con qué pestaña abrir — el botón "Publicar" del navbar la abre directo en 'deploy'. */
  initialTab?: MainTab;
  /** C2: el diseño del sitio importado se reemplazó o se restauró (el estudio recarga archivos y avisa en el chat). */
  onDesignChanged?: (change: DesignChange) => void;
  /** B8b: Seguridad manda un pedido al chat del sitio (cierra Ajustes, abre el chat y lo envía). */
  onFixInChat?: (message: string) => void;
  /** W3: deja el pedido escrito en la caja del chat sin enviarlo. */
  onDraftInChat?: (message: string) => void;
}

export type MainTab = 'secrets' | 'github' | 'deploy' | 'security' | 'domains' | 'database' | 'email' | 'analytics' | 'ai' | 'design' | 'notes' | 'shop';
type DbSubTab = 'overview' | 'schema' | 'sql' | 'roles' | 'secrets' | 'edge-functions' | 'logs' | 'usage' | 'users';

// Panel Cloud (bucket 5, ítem 1): overview/edge-functions/logs/usage/users
// existían como componentes hechos pero nunca montados aquí. edge-functions/
// logs/usage estaban además rotos (exponían SUPABASE_SERVICE_ROLE_KEY al
// navegador) — arreglado en server/projectManagementApi.js antes de montarlos.
const DB_SUB_TABS: { id: DbSubTab; label: ForgeKey }[] = [
  { id: 'overview', label: 'hub.tab.overview' },
  { id: 'schema', label: 'hub.db.schema' },
  { id: 'sql', label: 'hub.db.sql' },
  // Roles (RolesPanel) oculta desde W1b: era de los generados; los importados usan «Usuarios» (static-auth).
  { id: 'secrets', label: 'settings.tab.secrets' },
  { id: 'edge-functions', label: 'settings.db.edgeFunctions' },
  { id: 'logs', label: 'settings.db.logs' },
  { id: 'usage', label: 'settings.db.usage' },
];

export function SettingsModal({ onClose, fileTree, files, projectId: propProjectId, initialTab = 'secrets', isStatic, onDesignChanged, onFixInChat, onDraftInChat }: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<MainTab>(initialTab);
  // Ya abierto, "Llenar datos" del chat lo vuelve a pedir con otra pestaña.
  useEffect(() => { setActiveTab(initialTab); }, [initialTab]);
  const { t } = useForgeLang();
  // IA-1: la pestaña existe sólo en sitios importados y con la pasarela encendida (interruptor + llave propia en el servidor).
  const [aiOn, setAiOn] = useState<boolean | null>(null);   // null = todavía no se sabe: la pestaña se ve y su contenido dice «cargando»
  useEffect(() => { if (isStatic) void siteAiEnabled().then(setAiOn); }, [isStatic]);
  // Si el servidor dice que una función está apagada, su pestaña se va y no se queda una vista vacía.
  useEffect(() => {
    if (activeTab === 'ai' && aiOn === false) setActiveTab('secrets');
  }, [activeTab, aiOn]);
  const [dbSubTab, setDbSubTab] = useState<DbSubTab>('schema');

  const projectId = propProjectId ?? sessionStorage.getItem('forge_project_id');

  // Analytics date range state
  const [anSub, setAnSub] = useState<'visits' | 'speed' | 'seo' | 'gsc'>('visits');   // UX2b: Analíticas en subpestañas
  const [anSeen, setAnSeen] = useState<Set<string>>(() => new Set(['visits']));   // subpestañas ya abiertas: se quedan montadas (volver es instantáneo)
  const [visitsKey, setVisitsKey] = useState(0);   // B7b: al mover «Contar visitas» se vuelve a leer el aviso
  const [dateRange, setDateRange] = useState(() => {
    const end = new Date().toISOString().slice(0, 10);
    const start = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    return { start, end };
  });

  const setQuickRange = (days: number) => {
    const end = new Date().toISOString().slice(0, 10);
    const start = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    setDateRange({ start, end });
  };

  // GitHub State
  const [repoName, setRepoName] = useState('');
  const [branch, setBranch] = useState('main');
  const [commitMessage, setCommitMessage] = useState(() => tNow('settings.github.defaultCommit'));
  const [isPushing, setIsPushing] = useState(false);
  useBusy('github', isPushing);
  const [pushStatus, setPushStatus] = useState<{ success: boolean; message: string } | null>(null);

  const handleGitHubPush = async () => {
    setIsPushing(true);
    setPushStatus(null);
    try {
      const url = await gitHubService.pushToRepo(repoName, branch, fileTree, commitMessage);
      setPushStatus({ success: true, message: t('settings.github.pushed', { url }) });
    } catch (error: any) {
      setPushStatus({ success: false, message: error.message });
    } finally {
      setIsPushing(false);
    }
  };

  // Cambiar de pestaña cierra la anterior: con algo a medias (publicando,
  // revisando seguridad…) se avisa en vez de cortarlo (2026-10-08, Samuel).
  const guardedSwitch = (change: () => void) => {
    const busy = firstBusy();
    if (busy) {
      wyrdToast.message(t(`studio.busy.${busy}`));
      return;
    }
    change();
  };

  const TAB_LOADING = <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><LoadingSquares size={14} />{t('common.loading')}</div>;
  const TAB_BUTTON = (id: MainTab, label: string, Icon: React.ComponentType<any>) => (
    <button
      onClick={() => { if (id !== activeTab) guardedSwitch(() => setActiveTab(id)); }}
      className={`px-3 py-2 text-sm font-medium rounded-t-lg transition-colors flex items-center gap-2 shrink-0 whitespace-nowrap ${activeTab === id ? 'bg-accent text-foreground border-b-2 border-primary' : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'}`}
    >
      <Icon size={15} />
      {label}
    </button>
  );

  // In-place dentro del área del preview (StudioEngine, navbar nuevo del
  // 2026-09-20) — antes era un modal centrado flotante (fixed inset-0 +
  // backdrop); ahora reemplaza al preview igual que CodePanel, sin backdrop
  // ni animación de entrada/salida (mismo trato instantáneo que Code).
  // SettingsModal sólo se usa desde StudioEngine.tsx — no hay otro caller que
  // dependa del modo flotante.
  return (
    <div className="nebu-modal bg-card w-full h-full p-6 flex flex-col">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-lg font-bold text-foreground">{t('hub.tab.settings')}</h2>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors" aria-label={t('common.close')}>
          <X size={20} />
        </button>
      </div>

        {/* Main tabs */}
        <div className="flex gap-1 mb-6 border-b border-border pb-1 overflow-x-auto">
          {TAB_BUTTON('secrets', t('settings.tab.secrets'), Lock)}
          {isStatic && TAB_BUTTON('shop', t('settings.tab.shop'), ShoppingBag)}
          {TAB_BUTTON('github', t('settings.tab.connectors'), Github)}
          {TAB_BUTTON('deploy', t('settings.tab.deploy'), Rocket)}
          {TAB_BUTTON('security', t('settings.tab.security'), ShieldCheck)}
          {TAB_BUTTON('domains', t('hub.tab.domains'), Globe)}
          {TAB_BUTTON('database', t('hub.tab.database'), Database)}
          {TAB_BUTTON('email', t('hub.tab.email'), Mail)}
          {TAB_BUTTON('analytics', t('hub.tab.analytics'), BarChart3)}
          {isStatic && aiOn !== false && TAB_BUTTON('ai', t('siteai.tab'), Sparkles)}
          {isStatic && TAB_BUTTON('design', t('design.tab'), Layers)}
          {isStatic && TAB_BUTTON('notes', t('notes.tab'), StickyNote)}
        </div>

        <div className="flex-1 overflow-y-auto min-h-0 pr-2 custom-scrollbar">
          {/* Secrets tab */}
          {activeTab === 'secrets' && (
            <SecretsPanel projectId={projectId} />
          )}

          {/* TG1: Tienda = cobro, productos y almacén (antes dentro de Conectores) */}
          {activeTab === 'shop' && isStatic && projectId && (
            <div className="space-y-6">
              <ShopSection projectId={projectId} />
              <BiuboxSection projectId={projectId} />
            </div>
          )}

          {/* GitHub tab */}
          {activeTab === 'github' && (
            <div className="space-y-6">
              <GoogleConnectorPanel />
              <div className="bg-background/50 rounded-lg p-4 border border-border">
                <h3 className="text-lg font-semibold text-foreground mb-2 flex items-center gap-2">
                  <Github className="text-foreground" size={20} />
                  {t('settings.github.title')}
                </h3>
                <p className="text-sm text-muted-foreground mb-4">
                  {t('settings.github.intro')} {t('settings.github.requires')} <code>GITHUB_TOKEN</code>.
                </p>
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">{t('settings.github.repo')}</label>
                    <input type="text" placeholder={t('settings.github.repoPlaceholder')} value={repoName} onChange={(e) => setRepoName(e.target.value)}
                      className="w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">{t('settings.github.branch')}</label>
                    <input type="text" placeholder="main" value={branch} onChange={(e) => setBranch(e.target.value)}
                      className="w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">{t('settings.github.commit')}</label>
                    <input type="text" value={commitMessage} onChange={(e) => setCommitMessage(e.target.value)}
                      className="w-full bg-muted border border-border rounded px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none" />
                  </div>
                  <button onClick={handleGitHubPush} disabled={isPushing || !repoName || !branch}
                    className="nebu-cta w-full py-2 bg-secondary hover:bg-accent disabled:opacity-50 disabled:cursor-not-allowed text-foreground rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2 border border-border">
                    {isPushing ? <LoadingSquares size={16} /> : <Github size={16} />}
                    {isPushing ? t('settings.github.pushing') : t('settings.github.push')}
                  </button>
                  {pushStatus && (
                    <div className={`p-3 rounded border text-sm ${pushStatus.success ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-red-500/10 border-red-500/30 text-red-300'}`}>
                      {pushStatus.message}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}


          {/* Deploy tab */}
          {activeTab === 'deploy' && (
            <DeployManager
              files={files}
              projectId={projectId}
              onOpenSecurity={() => setActiveTab('security')}
              isStatic={isStatic}
              onDraftInChat={onDraftInChat}
              onOpenDomains={() => setActiveTab('domains')}
            />
          )}

          {/* Security tab — agente de seguridad (S1) */}
          {activeTab === 'security' && (
            <SecurityPanel projectId={projectId} files={files} onFixInChat={onFixInChat} />
          )}

          {/* Domains tab */}
          {activeTab === 'domains' && (
            <DomainsPanel projectId={projectId} onOpenPublish={() => setActiveTab('deploy')} />
          )}

          {/* Email tab */}
          {activeTab === 'email' && (
            <EmailPanel projectId={projectId} />
          )}

          {activeTab === 'ai' && isStatic && aiOn !== false && (aiOn === null ? TAB_LOADING : <SiteAiPanel projectId={projectId} />)}

          {activeTab === 'notes' && isStatic && <div className="max-w-2xl"><StaticNotesPanel projectId={projectId} /></div>}
          {activeTab === 'design' && isStatic && <div className="max-w-2xl"><StaticDesignPanel projectId={projectId} onChanged={(c) => onDesignChanged?.(c)} /></div>}

          {/* Analytics tab */}
          {activeTab === 'analytics' && (
            <div>
              <div className="flex gap-1 border-b border-border mb-2 overflow-x-auto pb-px">
                {([['visits', 'visits.visits'], ['speed', 'hub.tab.performance'], ...(isStatic ? [['seo', 'seo.title'], ['gsc', 'gsc.title']] : [])] as [typeof anSub, ForgeKey][]).map(([id, label]) => (
                  <button
                    key={id}
                    onClick={() => { setAnSub(id); setAnSeen((s) => (s.has(id) ? s : new Set(s).add(id))); }}
                    className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors border-b-2 -mb-px ${anSub === id ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
                  >
                    {t(label)}
                  </button>
                ))}
              </div>
              {anSeen.has('visits') && (
                <div className={`space-y-2 ${anSub === 'visits' ? '' : 'hidden'}`}>
                  <div className="flex items-center gap-3 flex-wrap">
                    <div className="flex items-center gap-2">
                      <label className="text-xs text-muted-foreground">{t('settings.analytics.from')}</label>
                      <input type="date" value={dateRange.start} onChange={(e) => setDateRange(prev => ({ ...prev, start: e.target.value }))}
                        className="bg-muted border border-border rounded px-2 py-1 text-xs text-foreground focus:outline-none focus:border-primary" />
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="text-xs text-muted-foreground">{t('settings.analytics.to')}</label>
                      <input type="date" value={dateRange.end} onChange={(e) => setDateRange(prev => ({ ...prev, end: e.target.value }))}
                        className="bg-muted border border-border rounded px-2 py-1 text-xs text-foreground focus:outline-none focus:border-primary" />
                    </div>
                    <div className="flex gap-1">
                      {[7, 30, 90].map(d => (
                        <button key={d} onClick={() => setQuickRange(d)}
                          className="px-2 py-1 text-xs bg-muted hover:bg-accent border border-border text-muted-foreground rounded transition-colors">
                          {t('settings.analytics.days', { count: d })}
                        </button>
                      ))}
                    </div>
                    {isStatic && <div className="ml-auto"><CountVisitsToggle compact projectId={projectId} onChange={() => setVisitsKey((k) => k + 1)} /></div>}
                  </div>
                  <StaticVisitsPanel key={visitsKey} projectId={projectId} dateRange={dateRange} />
                </div>
              )}
              {anSeen.has('speed') && <div className={anSub === 'speed' ? '' : 'hidden'}><LighthousePanel projectId={projectId} onFixInChat={isStatic ? onFixInChat : undefined} has3d={isStatic && !!files && has3d(files)} /></div>}
              {anSeen.has('seo') && isStatic && <div className={anSub === 'seo' ? '' : 'hidden'}><SeoPanel projectId={projectId} files={files} onFixInChat={onFixInChat} /></div>}
              {anSeen.has('gsc') && isStatic && <div className={anSub === 'gsc' ? '' : 'hidden'}><SearchConsolePanel projectId={projectId} /></div>}
            </div>
          )}

          {/* Database tab */}
          {activeTab === 'database' && (() => {
            const dbTabs = (
            <div>
              {/* Sub-tab bar */}
              <div className="flex gap-1 border-b border-border mb-4 overflow-x-auto pb-px">
                {[...DB_SUB_TABS, ...(isStatic ? [{ id: 'users' as DbSubTab, label: 'staticDb.users' as ForgeKey }] : [])].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => { if (tab.id !== dbSubTab) guardedSwitch(() => setDbSubTab(tab.id)); }}
                    className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors border-b-2 -mb-px ${dbSubTab === tab.id ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
                  >
                    {t(tab.label)}
                  </button>
                ))}
              </div>

              <div>
                {dbSubTab === 'overview' && <DatabaseOverview projectId={projectId} />}
                {dbSubTab === 'schema' && (isStatic ? <StaticTablesView projectId={projectId} /> : <SchemaViewer projectId={projectId} />)}
                {dbSubTab === 'sql' && <SQLEditor projectId={projectId} />}
                {dbSubTab === 'roles' && <RolesPanel projectId={projectId} />}
                {dbSubTab === 'secrets' && <SecretsPanel projectId={projectId} />}
                {dbSubTab === 'edge-functions' && <EdgeFunctionsPanel projectId={projectId} files={files} />}
                {dbSubTab === 'logs' && <LogsViewer projectId={projectId} />}
                {dbSubTab === 'usage' && <UsagePanel projectId={projectId} />}
                {dbSubTab === 'users' && isStatic && <StaticUsersPanel projectId={projectId} />}
              </div>
            </div>
            );
            // D1: un sitio importado primero activa su base (con diálogo de costo); con base ve las mismas subpestañas.
            return isStatic ? <StaticDatabasePanel projectId={projectId}>{dbTabs}</StaticDatabasePanel> : dbTabs;
          })()}
        </div>
    </div>
  );
}
