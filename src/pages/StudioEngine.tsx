/**
 * StudioEngine — Wyrd Forge AI web-builder IDE (Phase 2/3/4 refactor).
 *
 * Changes from original:
 * - WebContainer removed; replaced with BrowserCompiler → srcdoc iframe
 * - Files stored in Supabase forge_files table, managed via useProjectFiles hook
 * - Project ID comes from URL params (/studio/:projectId) — no sessionStorage
 * - isReadOnly mode when user doesn't own the project
 * - Phase 4 fixes: stale data-oid clear, initial prompt race condition guard
 */

import type { ForgeKey } from '@/i18n/forge/en';
import { getForgeLang } from '@/i18n/forge/lang';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { firstBusy } from '@/utils/busyRegistry';
import { wyrdToast as toast } from '@/utils/wyrdToast';
import type { FileSystemTree } from '@webcontainer/api';
import { AnimatePresence } from 'framer-motion';
import {
  ChevronLeft,
  Clock,
  Download,
  Eye,
  Flame,
  LayoutDashboard,
  UserPlus,
  X as XIcon,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ComponentProps } from 'react';
import { Group, Panel } from 'react-resizable-panels';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import '../App.css';
import { ProtectedRoute } from '../components/auth/ProtectedRoute';
import PageLoading from '../components/brand/PageLoading';
import type { CloseCard } from '../components/chat/types';
import { ChatInterface, EMPTY_CHAT_LIVE, type ChatLiveProgress, type Message } from '../components/ChatInterface';
import { CommandModal } from '../components/CommandModal';
import { PublishForClientModal } from '../components/crm/PublishForClientModal';
import ArchivedProject from '../components/forge/ArchivedProject';
import { ShareProjectModal } from '../components/forge/ShareProjectModal';
import { HistoryDrawer } from '../components/HistoryDrawer';
import type { MainTab } from '../components/settings/SettingsModal';
import type { DesignChange } from '../components/settings/StaticDesignPanel';
import { StaticSitePreview } from '../components/studio/StaticSitePreview';
import { StaticSiteStage } from '../components/studio/StaticSiteStage';
import { StaticCodePanel } from '../components/studio/StaticCodePanel';
import { downloadStaticSite } from '../services/StaticExportService';
import { StudioLoadOverlay } from '../components/studio/StudioLoadOverlay';
import { TestOwlOverlay } from '../components/studio/TestOwlOverlay';
import type { PanelMode, ViewportMode } from '../components/studio/types';
import { useProjectFiles } from '../hooks/useProjectFiles';
import { ChatPersistenceService } from '../services/ChatPersistenceService';
import { CreditService } from '../services/CreditService';
import type { ProjectAsset } from '../services/PlatformService';
import { platformService } from '../services/PlatformService';
import { reconnectText } from '../services/StaticReplaceService';
import { SupabaseService } from '../services/SupabaseService';
import { type ChatSendMode } from '../utils/chatModeMark.js';
import { fileSystemTreeToMap, mapToFileSystemTree } from '../utils/context';
import type { PickedTarget, TestBridge } from '../utils/previewBridge';
import { editWithChecks } from '../utils/staticChecksFlow';
import { buildCloseCard, failedCloseCard } from '../utils/staticCloseCard';
import { withProgress } from '../utils/staticProgress';
import { reportText, runTest, TEST_MAX_STEPS, TEST_PROBE_PREFIX } from '../utils/staticTestFlow';
import { staticVerbKey } from '../utils/staticVerb';
import { markSecurityStale } from '../utils/securityFix.js';

// Navbar del preview (bucket 5 ítem 3, 2026-09-20): Visual/Código/Navegar se
// promovieron a PreviewNavbar, persistente arriba del preview en vez de una
// píldora flotante encima. CommandModal se quedó sólo con Chat (2026-09-21:
// Terminal se eliminó por completo — ver ítem 12 de QUEUE.md).

// Fecha legible para el mensaje de sistema del restore ("restaurado a la
// versión de …"). Mismo formato local que usa el HistoryDrawer.
function formatSnapshotDate(dateStr: string): string {
  const d = new Date(dateStr);
  const lang = getForgeLang();
  return `${d.toLocaleDateString(lang)} ${d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })}`;
}

// Recorte determinista para labels de snapshot: colapsa espacios y trunca a
// `max` caracteres con elipsis. Sin LLM, mismo resultado para el mismo input.
function truncateLabel(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

// B2: Ajustes (y Monaco, que vive dentro) sólo se descarga al abrirlo.
const LazySettingsModal = lazy(() => import('../components/settings/SettingsModal').then((m) => ({ default: m.SettingsModal })));
const SettingsModal = (props: ComponentProps<typeof LazySettingsModal>) => (
  <Suspense fallback={<PageLoading />}><LazySettingsModal {...props} /></Suspense>
);

export function StudioEngine() {
  const { t } = useForgeLang();
  // -------------------------------------------------------------------------
  // Routing
  // -------------------------------------------------------------------------
  const { projectId } = useParams<{ projectId: string }>();
  const location = useLocation();
  const navigate = useNavigate();

  // -------------------------------------------------------------------------
  // File state (replaces WebContainer + FileSystemTree)
  // -------------------------------------------------------------------------
  const { files, isLoading, loadFromSupabase, saveFile, deleteFile, updateLocalFile, removeLocalFile, flushPendingWrites } = useProjectFiles();

  // -------------------------------------------------------------------------
  // UI state
  // -------------------------------------------------------------------------
  const [panelMode, setPanelMode] = useState<PanelMode>('preview');
  // Con qué pestaña abre Settings cuando panelMode pasa a 'settings' — normal
  // ('secrets', default) o vía el botón Publicar del navbar ('deploy').
  const [settingsInitialTab, setSettingsInitialTab] = useState<MainTab>('secrets');
  // Regreso de Google (Conectores): el servidor vuelve aquí con ?google=ok|denied|scopes|…; se abre Conectores, se avisa y se limpia la URL.
  useEffect(() => {
    const gsc = new URLSearchParams(location.search).get('gsc');   // B9c-2: regreso de «Agregarlo a mi Search Console»
    if (gsc) {
      setSettingsInitialTab('analytics');
      setPanelMode('settings');
      const msg = t(`gsc.back.${['ok', 'denied', 'scopes'].includes(gsc) ? gsc : 'failed'}` as ForgeKey);
      if (gsc === 'ok') toast.success(msg); else toast.error(msg);
      navigate(location.pathname, { replace: true, state: location.state });
      return;
    }
    const result = new URLSearchParams(location.search).get('google');
    if (!result) return;
    setSettingsInitialTab('github');
    setPanelMode('settings');
    const known = ['ok', 'denied', 'scopes'];
    const msg = t(`settings.google.${known.includes(result) ? result : 'failed'}` as ForgeKey);
    if (result === 'ok') toast.success(msg); else toast.error(msg);
    navigate(location.pathname, { replace: true, state: location.state });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [isMenuPanelOpen, setIsMenuPanelOpen] = useState(false);
  // Mensaje que el ChatInterface auto-envía y consume (lo usa «Arreglar» tras una prueba).
  const [pendingChatSend, setPendingChatSend] = useState<string | null>(null);
  // Historial de chat elevado al padre para que sobreviva a los desmontajes del
  // CommandModal. Almacena los objetos Message COMPLETOS (role, content y los
  // opcionales warning/suggestedAction/errorType/errorDetail) que maneja
  // ChatInterface, no la versión pelada {role, content}.
  const [chatHistory, setChatHistory] = useState<Message[]>([]);
  // El historial vigente para handlers que terminan varios renders después de
  // pulsarse (los arreglos desde Ajustes): su closure vería el de entonces.
  const chatHistoryRef = useRef<Message[]>([]);
  chatHistoryRef.current = chatHistory;
  // Progreso en vivo del chat: aquí y no en ChatInterface para que cerrar el
  // modal a mitad de un turno no lo borre (2026-10-12).
  const [chatLive, setChatLive] = useState<ChatLiveProgress>(EMPTY_CHAT_LIVE);
  // CIRUGÍA B3 — toggle de plan mode. sessionStorage y NO base de datos: v1 no
  // toca schema, y el alcance de una sesión es exactamente el de la preferencia
  // ("en este rato quiero revisar antes de ejecutar"). Mismo arreglo que el
  // borrador del input del chat (forge_chat_input).
  // Modo Chat (2026-10-08): el booleano de plan pasa a ser uno de tres modos.
  // Se migra la preferencia vieja (forge_plan_mode) si no hay una nueva.
  const [sendMode, setSendMode] = useState<ChatSendMode>(() => {
    try {
      const saved = sessionStorage.getItem('forge_send_mode');
      // UX3: «Plan» se quitó; quien lo tenía elegido pasa a Automático.
      return saved === 'chat' ? 'chat' : 'auto';
    } catch { return 'auto'; }
  });
  // Ref: un botón "construir" en modo Chat cambia a Automático y envía en el
  // MISMO clic, antes de que React vuelva a pintar.
  const sendModeRef = useRef(sendMode);
  const [isCommandModalOpen, setIsCommandModalOpen] = useState(false);
  // "Peek" del chat (Ctrl+Espacio con el chat ya abierto): esconde la typebar/
  // tarjetas para ver el preview completo sin cerrar el modal. Vive aquí
  // porque también lo alterna el atajo global de Ctrl+Espacio de abajo.
  const [chatPeeking, setChatPeeking] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isReadOnly, setIsReadOnly] = useState(false);
  // W1b: los proyectos generados (camino retirado) ya no se abren; siguen en la base. Todo lo que se abre es un sitio importado.
  const [isArchived, setIsArchived] = useState(false);
  // W1e: la vista previa espera a saber que no es un generado; si no, pide static-preview, recibe 409 y enseña un error falso.
  const [kindKnown, setKindKnown] = useState(false);
  // B1/B3/B4: editar por chat, pruebas con la vista previa y «Prueba el flujo». Siempre encendidos desde W1c; solo lectura = apagados.
  const staticEditOn = !isReadOnly;
  const staticChecksOn = !isReadOnly;
  const staticTestOn = !isReadOnly;
  const [staticEditing, setStaticEditing] = useState(false);
  const previewBridge = useRef<TestBridge | null>(null);
  // E1: «Señalar». Hasta 3 elementos de la vista previa viajan con el próximo mensaje.
  const [pointing, setPointing] = useState(false);
  const [pointed, setPointed] = useState<PickedTarget[]>([]);
  const pointedRef = useRef<PickedTarget[]>([]);
  pointedRef.current = pointed;
  const togglePointing = useCallback(() => {
    setPointing((on) => { if (on) previewBridge.current?.selectEnd(); else previewBridge.current?.selectStart(); return !on; });
  }, []);
  const stopPointing = useCallback(() => { previewBridge.current?.selectEnd(); setPointing(false); }, []);
  const addPointed = useCallback((tg: PickedTarget) => {
    setPointed((cur) => (cur.length >= 3 || cur.some((c) => c.selector === tg.selector && c.path === tg.path) ? cur : [...cur, tg]));
  }, []);
  useEffect(() => {
    if (!pointing) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') stopPointing(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pointing, stopPointing]);
  // B4: «Detener» y los errores que viajan con el botón «Arreglar».
  const staticTestStop = useRef(false);
  const staticTestRunning = useRef(false);
  // B4.1: durante una prueba el chat se esconde y el búho narra en la esquina de la vista previa.
  const [testNarration, setTestNarration] = useState<{ step: string; stopping: boolean } | null>(null);
  const pendingFix = useRef<{ message: string; errors: string[] } | null>(null);
  const [viewportMode, setViewportMode] = useState<ViewportMode>(() => {
    return (localStorage.getItem('forge_viewport_mode') as ViewportMode) || 'desktop';
  });

  const handleViewportChange = (mode: ViewportMode) => {
    setViewportMode(mode);
    localStorage.setItem('forge_viewport_mode', mode);
  };

  // Phase 4 Fix 2: track whether last file change came from AI
  const lastChangeSource = useRef<'ai' | 'user' | 'visual'>('user');

  // CAMBIO 1 — el handler de 'preview-runtime-error' se registra con deps []
  // (no re-suscribe el listener en cada cambio de archivos). Para construir el
  // prompt del fix con el CONTENIDO ACTUAL de los archivos, leemos la última
  // versión vía ref en lugar de cerrar sobre el `files` del primer render.
  const filesRef = useRef(files);
  filesRef.current = files;

  const [isPublic, setIsPublic] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [isOwner, setIsOwner] = useState(false);   // SH1: solo el dueño comparte; un invitado edita pero no ve «Invitar»
  const [showPublishClient, setShowPublishClient] = useState(false);
  const [currentProjectName, setCurrentProjectName] = useState<string>('');
  // Avance de la barra de carga (StudioLoadOverlay). Ref y no state: persiste
  // entre las dos etapas sin re-renderizar este componente en cada tick.
  const loadProgressRef = useRef(0);
  useEffect(() => { loadProgressRef.current = 0; }, [projectId]);

  // -------------------------------------------------------------------------
  // Mount: load project files from Supabase
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!projectId) {
      navigate('/forge', { replace: true });
      return;
    }

    const init = async () => {
      setKindKnown(false);
      const supabase = SupabaseService.getInstance().client;
      const { data: { user } } = await supabase.auth.getUser();

      if (!user) {
        navigate('/login', { replace: true });
        return;
      }

      // Check project ownership / access
      const { data: project } = await supabase
        .from('forge_projects')
        .select('id, user_id, name')
        .eq('id', projectId)
        .single();

      if (project?.name) setCurrentProjectName(project.name);
      setIsOwner(project?.user_id === user.id);

      if (!project) {
        // Check public access
        const { data: access } = await supabase
          .from('forge_project_access')
          .select('is_public')
          .eq('project_id', projectId)
          .single();

        if (!access?.is_public) {
          navigate('/forge', { replace: true });
          return;
        }
        setIsReadOnly(true);
      } else if (project.user_id !== user.id) {
        // Another user's project — check collaborator access first
        const { data: collab } = await supabase
          .from('forge_project_collaborators')
          .select('role, status')
          .eq('project_id', projectId)
          .eq('user_id', user.id)
          .eq('status', 'accepted')
          .single();

        if (collab) {
          // Collaborator — read-only if 'read' role, can edit if 'edit' role
          setIsReadOnly(collab.role === 'read');
        } else {
          // Not a collaborator — check if project is public
          const { data: access } = await supabase
            .from('forge_project_access')
            .select('is_public')
            .eq('project_id', projectId)
            .single();

          if (!access?.is_public) {
            navigate('/forge', { replace: true });
            return;
          }
          setIsReadOnly(true);
        }
      }

      // W1b: un generado (camino retirado) se muestra archivado y no carga nada.
      const { data: kindRow } = await supabase.from('forge_projects').select('kind').eq('id', projectId).maybeSingle();
      // UX1: se reinicia al cambiar de proyecto sin recargar (la ruta reusa la pantalla).
      setIsArchived(kindRow?.kind === 'generated');
      if (kindRow?.kind === 'generated') return;
      setKindKnown(true);

      await loadFromSupabase(projectId);

      // Fetch is_public status after files are loaded
      const { data: projectRow } = await supabase
        .from('forge_projects')
        .select('is_public')
        .eq('id', projectId)
        .single();
      if (projectRow?.is_public) setIsPublic(true);
    };

    init().catch(console.error);
  }, [projectId]);

  // -------------------------------------------------------------------------
  // Reset + rehidratación del historial de chat al cambiar de proyecto.
  //
  // La ruta es `studio/:projectId` sin `key`, así que navegar entre proyectos
  // NO remonta StudioEngine: el estado chatHistory sobreviviría. Como ahora
  // ChatInterface rehidrata messages desde chatHistory, sin este reset el chat
  // de un proyecto se filtraría al siguiente. Este efecto keyed en projectId es
  // el mecanismo que garantiza que no haya fuga de historial entre proyectos.
  //
  // ORDEN CRÍTICO contra la carrera: el reset síncrono `setChatHistory([])` se
  // ejecuta al TOPE del efecto, ANTES de disparar el fetch async — así el reset
  // siempre ocurre antes de que la carga resuelva. La carga lleva un guard de
  // projectId vigente vía el flag `cancelled` atado al cleanup del efecto: si el
  // projectId cambia mientras el fetch vuela, React corre el cleanup (marca
  // cancelled=true) antes del nuevo efecto, y el resultado stale se descarta. Un
  // fetch tardío de un proyecto anterior nunca pisa el chat del proyecto actual.
  // -------------------------------------------------------------------------
  useEffect(() => {
    // 1. Reset síncrono: limpia cualquier historial del proyecto anterior.
    setChatHistory([]);
    setChatLive(EMPTY_CHAT_LIVE);
    if (!projectId) return;

    // 2. Carga async con guard de projectId vigente.
    let cancelled = false;
    ChatPersistenceService.loadRecent(projectId)
      .then((messages) => {
        if (cancelled) return; // el projectId cambió mientras el fetch volaba.
        if (messages.length === 0) return;
        // Guard extra contra la carrera con actividad local: si el usuario ya
        // generó mensajes reales mientras el fetch volaba (prev no vacío), NO
        // los pisamos con el historial cargado. El saludo pelado no se propaga
        // al padre, así que prev vacío == "aún no hay mensajes reales".
        setChatHistory((prev) => (prev.length === 0 ? messages : prev));
      })
      .catch((err) => console.warn('[StudioEngine] chat history load failed:', err));

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  // Persiste un mensaje DEFINITIVO del chat en forge_chat_messages. Fire-and-
  // forget: NO se hace await (jamás bloquea el chat) y el servicio ya traga sus
  // propios errores a log. Se suprime en modo lectura (un visor sin permiso no
  // debe escribir) y sin projectId.
  const persistChatMessage = useCallback(
    (role: 'user' | 'assistant', content: string, message?: Partial<Message>) => {
      if (isReadOnly || !projectId) return;
      void ChatPersistenceService.persistMessage(projectId, role, content, message);
    },
    [isReadOnly, projectId],
  );

  // Abrir/cerrar Chat desde el botón del navbar — única puerta de entrada
  // para ABRIR (junto con Ctrl+Espacio más abajo), para que el guard de
  // "sólo desde preview" (QUEUE.md ítem 5.3 Bloque 6) no se pueda esquivar
  // por un camino y no por el otro. Si ya está abierto, el mismo botón lo
  // CIERRA del todo (pedido explícito de Samuel, 2026-09-23: sin botón X
  // dentro del modal ni cierre al hacer click fuera — sólo Ctrl+Espacio o
  // este botón).
  // Algo a medias (busyRegistry): ningún botón cambia de pantalla hasta que
  // termine (2026-10-08, Samuel: publicar y luego irse a Seguridad cortaba la
  // publicación; con código sin guardar, ir a Ajustes lo perdía).
  const guardBusy = useCallback((proceed: () => void) => {
    const busy = firstBusy();
    if (busy) {
      toast.message(t(`studio.busy.${busy}`));
      return;
    }
    proceed();
  }, []);
  /** Ir a otro panel; quedarse en el mismo no corta nada y no se bloquea. */
  const guardLeave = (target: PanelMode, action: () => void) =>
    panelMode === target ? action() : guardBusy(action);

  // Cerrar o recargar la pestaña con algo a medias: el navegador pregunta.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!firstBusy()) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  const handleOpenChat = useCallback(() => {
    if (isCommandModalOpen) {
      setIsCommandModalOpen(false);
      setChatPeeking(false);
      return;
    }
    // Desde Código o Ajustes (2026-10-08, Samuel): vuelve al preview y abre el
    // chat, salvo que algo esté a medias — entonces avisa qué falta.
    if (panelMode !== 'preview') {
      const busy = firstBusy();
      if (busy) {
        toast.message(t(`studio.busy.${busy}`));
        return;
      }
      setPanelMode('preview');
    }
    setChatPeeking(false);
    setIsCommandModalOpen(true);
  }, [isCommandModalOpen, panelMode]);

  // B8b: «Arreglar por el chat» de Seguridad: vuelve a la vista previa, abre el chat y el pedido se envía solo (como «Arreglar» de las pruebas).
  const handleFixInChat = useCallback((message: string) => {
    setPanelMode('preview');
    setChatPeeking(false);
    setIsCommandModalOpen(true);
    setPendingChatSend(message);
  }, []);
  // W3: «Arreglar con el chat» de la revisión antes de publicar: deja el pedido escrito, sin enviarlo.
  const [chatDraft, setChatDraft] = useState<string | null>(null);
  const handleDraftInChat = useCallback((message: string) => {
    setPanelMode('preview');
    setChatPeeking(false);
    setIsCommandModalOpen(true);
    setChatDraft(message);
  }, []);

  // Ctrl+Espacio — global, no sólo mientras el chat está montado (antes vivía
  // dentro de ChatInterface, así que sólo funcionaba después de abrir el chat
  // al menos una vez con click). Con el chat cerrado, abre; con el chat ya
  // abierto, alterna el "peek" (esconder typebar/tarjetas sin cerrar).
  // Con el foco dentro de la vista previa la tecla no llega aquí: la sonda del marco la reenvía como «forge:chat-hotkey».
  useEffect(() => {
    const toggle = () => {
      // El Espacio del atajo también «presiona» el botón con foco (el último clicado, p. ej. de la barra): se le quita el foco. Los campos de texto lo conservan.
      const a = document.activeElement;
      if (a instanceof HTMLElement && !a.matches('input, textarea, select, [contenteditable="true"]')) a.blur();
      if (isCommandModalOpen) {
        setChatPeeking(v => !v);
      } else {
        handleOpenChat();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey && e.code === 'Space')) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('forge:chat-hotkey', toggle);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('forge:chat-hotkey', toggle); };
  }, [isCommandModalOpen, handleOpenChat]);

  // -------------------------------------------------------------------------
  // Snapshot save to forge_snapshots (for HistoryDrawer)
  // -------------------------------------------------------------------------
  const saveSnapshot = useCallback(async (trigger: string, label?: string, filesOverride?: Map<string, string>) => {
    if (!projectId) return;
    // Leemos por ref, no por el `files` del closure: cuando saveSnapshot corre al
    // cierre de una generación/fix, el `files` capturado en el render del handler
    // es anterior a las escrituras del AI. filesRef.current siempre refleja el
    // último estado comprometido, así que el snapshot captura lo recién escrito.
    // F2-A: un borrador trae sus propios archivos (no son los del proyecto).
    const currentFiles = filesOverride ?? filesRef.current;
    if (currentFiles.size === 0) return;
    try {
      const supabase = SupabaseService.getInstance().client;
      const user = await SupabaseService.getInstance().getSessionUser();
      if (!user) return;

      // Flush all pending debounced writes before capturing the snapshot
      await flushPendingWrites();

      const fileTree = mapToFileSystemTree(currentFiles);

      try {
        await supabase.from('forge_snapshots').insert({
          project_id: projectId,
          user_id: user.id,
          label: label ?? null,
          file_tree: fileTree,
          trigger,
        });
        await supabase
          .from('forge_projects')
          .update({ updated_at: new Date().toISOString() })
          .eq('id', projectId);

        // CAMBIO 2 — retención: tras cada insert, conservar los últimos 30 por
        // proyecto y borrar los más viejos, EXCEPTO los checkpoints etiquetados
        // por el usuario (trigger='manual'), que se preservan siempre.
        const { data: excess } = await supabase
          .from('forge_snapshots')
          .select('id')
          .eq('project_id', projectId)
          .neq('trigger', 'manual')
          .order('created_at', { ascending: false })
          .range(30, 1000);
        if (excess && excess.length > 0) {
          await supabase
            .from('forge_snapshots')
            .delete()
            .in('id', excess.map((r) => r.id));
        }

        // Retención de pre_restore: sólo el MÁS reciente sobrevive. Cada restore
        // deja un "Antes de restaurar"; acumularlos ensucia el drawer sin aportar
        // (el punto de vuelta útil es siempre el último). Podamos los anteriores.
        const { data: preRestores } = await supabase
          .from('forge_snapshots')
          .select('id')
          .eq('project_id', projectId)
          .eq('trigger', 'pre_restore')
          .order('created_at', { ascending: false });
        if (preRestores && preRestores.length > 1) {
          await supabase
            .from('forge_snapshots')
            .delete()
            .in('id', preRestores.slice(1).map((r) => r.id));
        }
      } catch (e) {
        console.error('[saveSnapshot] Failed:', e);
      }
    } catch (e) {
      console.error('[saveSnapshot] Error:', e);
    }
  }, [projectId, flushPendingWrites]);

  // -------------------------------------------------------------------------
  // B1 — sitio importado: la versión base para «Deshacer» y el retoque por chat.
  // -------------------------------------------------------------------------
  const baseSnapshotChecked = useRef<string | null>(null);
  useEffect(() => {
    if (!staticEditOn || !projectId || isLoading || files.size === 0 || baseSnapshotChecked.current === projectId) return;
    baseSnapshotChecked.current = projectId;
    void (async () => {
      const { count, error } = await SupabaseService.getInstance().client
        .from('forge_snapshots').select('id', { count: 'exact', head: true }).eq('project_id', projectId);
      if (!error && count === 0) await saveSnapshot('ai_action', t('studio.static.baseSnapshot'));
    })();
  }, [staticEditOn, projectId, isLoading, files.size, saveSnapshot, t]);

  // B4: la prueba completa. Cada paso es una llamada al servidor; el sitio se usa en la vista previa. Un solo intent para toda la prueba
  // (lo abre handleStaticSend). Al terminar la vista previa se recarga para dejarla limpia.
  const runStaticTest = async (goal: string, onProgress?: (step: number, total: number, file: string, description?: string) => void, announce = false) => {
    const bridge = previewBridge.current;
    if (!bridge || !projectId) return { success: true, modifiedFiles: [] as string[], chatResponse: t('studio.test.noBridge') };
    staticTestStop.current = false;
    staticTestRunning.current = true;
    setTestNarration({ step: '', stopping: false });
    if (announce) onProgress?.(1, TEST_MAX_STEPS, 'index.html', t('studio.test.working'));   // lo pidió el carril de edición: la línea «Probando…» aún no existe
    try {
      const run = await runTest({
        bridge, goal, viewport: viewportMode,
        isStopped: () => staticTestStop.current,
        step: (body) => platformService.staticTestStep(projectId, body) as Promise<never>,
        onStep: (n, say) => { setTestNarration((cur) => (cur ? { ...cur, step: say } : cur)); onProgress?.(n, TEST_MAX_STEPS, 'index.html', say || t('studio.test.working')); },
      });
      if (run.result === 'error') return { success: true, modifiedFiles: [] as string[], chatResponse: t('studio.test.error', { message: run.error ?? '' }) };
      if (run.report.failed.length > 0) {
        // «Arreglar» NO es automático: manda al carril de edición los fallos y los errores de la página.
        // CM3: una prueba cortada (límite o detenida) puede fallar por sí misma: el carril de edición recibe las notas y el aviso.
        const partial = run.result === 'stopped' || (run.result === 'limit' && run.report.complete === false);
        const message = [t('studio.test.fixMessage'), ...run.report.failed.map((f) => `- ${f}`), ...(partial ? [`${t('studio.test.notes')} ${run.report.notes.join(' ')}`.trim(), t('studio.test.fixPartial')] : [])].join('\n').slice(0, 1900);
        toast.message(t('studio.test.fixToast'), { duration: 60000, action: { label: t('studio.test.fix'), onClick: () => { pendingFix.current = { message, errors: run.pageErrors }; setPendingChatSend(message); } } });
      }
      const labels = { title: t('studio.test.title'), notes: t('studio.test.notes'), stopped: t('studio.test.stopped'), limit: t('studio.test.limit'), missing: t('studio.test.missing'), unverified: t('studio.test.unverified') };
      return { success: true, modifiedFiles: [] as string[], chatResponse: reportText(goal, run, labels) };
    } finally {
      staticTestRunning.current = false;
      setTestNarration(null);   // el búho se va y el chat vuelve con el reporte
      void bridge.reload();
    }
  };

  // UX2a-fix3: un cambio hecho fuera del chat (Cambiar ícono) avisa qué páginas tocó: se releen y queda una versión en el historial.
  useEffect(() => {
    const onChanged = (e: Event) => {
      const d = (e as CustomEvent<{ projectId: string; paths: string[]; label: string }>).detail;
      if (!projectId || d?.projectId !== projectId || !d.paths?.length) return;
      void (async () => {
        const { data } = await SupabaseService.getInstance().client
          .from('forge_files').select('path, content').eq('project_id', projectId).in('path', d.paths);
        const next = new Map(filesRef.current);
        for (const row of data ?? []) { next.set(row.path, row.content ?? ''); updateLocalFile(row.path, row.content ?? ''); }
        await saveSnapshot('manual_save', d.label, next);
        window.dispatchEvent(new CustomEvent('forge:file-saved', { detail: { projectId } }));
      })();
    };
    window.addEventListener('wyrd:site-files-changed', onChanged);
    return () => window.removeEventListener('wyrd:site-files-changed', onChanged);
  }, [projectId, saveSnapshot, updateLocalFile]);

  const handleStaticSend = async (message: string, onProgress?: (step: number, total: number, file: string, description?: string, kind?: string) => void, attachments: ProjectAsset[] = []): Promise<{ success: boolean; modifiedFiles: string[]; chatResponse?: string; error?: string; errorReason?: string; closeCard?: CloseCard }> => {
    if (isReadOnly || !projectId) return { success: false, modifiedFiles: [] };
    persistChatMessage('user', message);
    const chatOnly = sendModeRef.current === 'chat';
    const sentTargets = pointedRef.current;   // E1: las fichas viajan con ESTE mensaje y se vacían
    if (sentTargets.length > 0 || pointing) { setPointed([]); stopPointing(); }
    setStaticEditing(true);
    try {
      const credit = await CreditService.canMakeCall(projectId);
      if (!credit.allowed) return { success: false, modifiedFiles: [], error: 'INSUFFICIENT_CREDITS', errorReason: credit.reason };
      platformService.beginIntent({ projectId });
      const isFixMsg = Boolean(pendingFix.current && pendingFix.current.message === message);
      onProgress?.(1, 1, 'index.html', t(staticVerbKey({ message, isFix: isFixMsg, testOn: staticTestOn })));
      try {
        // B4: «Probar: …» (botón Probar o escrito a mano) arranca la prueba sin pasar por el carril de edición.
        if (staticTestOn && message.startsWith(TEST_PROBE_PREFIX)) {
          const goal = message.slice(TEST_PROBE_PREFIX.length).trim();
          return goal ? await runStaticTest(goal, onProgress) : { success: true, modifiedFiles: [], chatResponse: t('chat.input.probeHelp') };
        }
        const fix = pendingFix.current && pendingFix.current.message === message ? pendingFix.current : null;
        pendingFix.current = null;
        // Una llamada al servidor + sus efectos locales (archivos, instantánea). Con las pruebas encendidas puede haber una segunda: el arreglo.
        const applyOne = async (msg: string, diagnostics: string[], repair: boolean) => {
          if (repair) onProgress?.(2, 2, 'index.html', t(staticVerbKey({ message: msg, repair: true })), 'change');   // el arreglo automático de B3
          // B5.1: mientras el servidor trabaja, el chat muestra el paso real (no un texto fijo).
          const r = await withProgress(
            (runId) => platformService.staticEdit(projectId, msg, repair ? [] : attachments.filter((a) => !a.reference && !a.sitePath && a.kind !== 'document').map((a) => a.id), diagnostics, previewBridge.current?.currentPage?.() ?? '', runId, repair ? [] : sentTargets, repair ? [] : attachments.filter((a) => a.reference).map((a) => a.id),
              repair ? [] : attachments.flatMap((a) => (a.sitePath ? [{ id: a.id, path: a.sitePath }] : [])),
              repair ? [] : attachments.filter((a) => a.kind === 'document').map((a) => a.id),   // CLIP3: documentos para leer
              chatOnly ? 'chat' : 'auto'),
            (runId) => platformService.staticEditProgress(projectId, runId),
            (text, n, kind) => onProgress?.(n, n, 'index.html', text, kind),
          );
          if (r.aiChanged?.length) window.dispatchEvent(new Event('wyrd:site-ai-changed'));   // Ajustes → IA recarga su lista
          if (r.dbChanged?.length || r.accountsEnabled) {
            window.dispatchEvent(new Event('wyrd:site-db-changed'));   // Ajustes → Base de datos → Tablas recarga
            markSecurityStale(projectId);   // B8c: el chequeo de Seguridad guardado ya no vale
          }
          if (r.changed.length > 0) {
            // Se vuelven a leer SOLO los archivos cambiados; el instantáneo se arma con ellos ya puestos (filesRef se pone al renderizar).
            const { data } = await SupabaseService.getInstance().client
              .from('forge_files').select('path, content').eq('project_id', projectId).in('path', r.changed);
            const next = new Map(filesRef.current);
            for (const row of data ?? []) { next.set(row.path, row.content ?? ''); updateLocalFile(row.path, row.content ?? ''); }
            for (const p of r.deleted ?? []) { next.delete(p); removeLocalFile(p); }   // C2: borrado por el chat (la instantánea ya no lo trae)
            await saveSnapshot('ai_action', truncateLabel(r.summary, 80), next);
            window.dispatchEvent(new CustomEvent('forge:file-saved', { detail: { projectId } }));
          }
          return r;
        };
        // UX3: modo Chat = solo contesta (sin pruebas ni revisión de acomodo: no cambia nada).
        if (chatOnly) return { success: true, modifiedFiles: [], chatResponse: (await applyOne(message, [], false)).summary };
        const flow = await editWithChecks(message, {
          enabled: staticChecksOn,
          bridge: previewBridge.current,
          edit: applyOne,
          canRepair: async () => (await CreditService.canMakeCall(projectId)).allowed,
          extraDiagnostics: fix?.errors,
          // UX3: la medición de ANTES va callada (una pregunta no debe decir «Midiendo cómo se ve»).
          onLint: (phase) => { if (phase === 'after') onProgress?.(1, 1, 'index.html', t('studio.lint.checking'), 'check'); },
        });
        if (flow.result.answer) return { success: true, modifiedFiles: [], chatResponse: flow.result.summary };   // UX3: era una pregunta
        // B4: el carril de edición entendió «solo probar»: arranca la prueba (sin tocar archivos).
        if (staticTestOn && flow.result.test) return await runStaticTest(flow.result.test, onProgress, true);
        // Lo que falló, en palabras simples (las pruebas y los errores vienen del navegador: se muestran como texto).
        const what = flow.problems.failed.map((c) => t(`studio.checks.${c.type}` as ForgeKey, { selector: c.selector }))
          .concat(flow.problems.newErrors.slice(0, 2).map((e) => t('studio.checks.error', { error: e.slice(0, 120) })))
          .concat(flow.problems.layout.map((f) => t(`studio.lint.${f.type}` as ForgeKey, { where: t(f.width <= 420 ? 'studio.lint.mobile' : 'studio.lint.desktop'), el: f.text || f.tag }))).join('; ');
        let chatResponse = flow.result.summary;
        if (flow.outcome === 'repaired') chatResponse = `${flow.firstSummary}\n\n${t('studio.checks.fixed', { what })}`;
        if (flow.outcome === 'failing') {
          // C3a: si hubo arreglo, también va el resumen del retoque original (antes solo quedaba el del arreglo).
          chatResponse = `${flow.edits.length > 1 ? `${flow.firstSummary}\n\n` : ''}${flow.result.summary}\n\n${t('studio.checks.stillBroken', { what })}`;
          // «Deshacer» abre el historial: ahí se elige la versión anterior.
          toast.error(t('studio.checks.undoToast'), { duration: 20000, action: { label: t('studio.checks.undo'), onClick: () => setIsHistoryOpen(true) } });
        }
        // E4: tarjeta de cierre (se guarda con el mensaje). El acomodo que quedó mal va en palabras simples; «Probar el flujo» solo si hubo pruebas.
        const closeCard = buildCloseCard(flow, (k, v) => t(k as ForgeKey, v), {
          layoutLines: flow.problems.layout.map((f) => t(`studio.lint.${f.type}` as ForgeKey, { where: t(f.width <= 420 ? 'studio.lint.mobile' : 'studio.lint.desktop'), el: f.text || f.tag })),
          canProbe: staticTestOn,
        });
        return { success: true, modifiedFiles: flow.changed, chatResponse, closeCard };
      } catch (e) {
        const failed = e instanceof Error && e.message ? e.message : t('studio.static.editFailed');
        return { success: true, modifiedFiles: [], chatResponse: failed, closeCard: failedCloseCard(failed, (k, v) => t(k as ForgeKey, v)) };
      } finally {
        void platformService.closeIntent();
      }
    } finally {
      setStaticEditing(false);
    }
  };

  // -------------------------------------------------------------------------
  // CAMBIO 1 — Restore por el embudo normal de escritura.
  //  b. Auto-snapshot del estado ACTUAL (pre_restore) → todo restore es reversible.
  //  c. file_tree del snapshot → mapa plano; escribir CADA archivo por el camino
  //     normal (updateLocalFile + saveFile: strip de oids incluido) y ELIMINAR
  //     los que existen hoy pero no en el snapshot (restore = estado completo).
  //  d. Mensaje de sistema en el chat (persiste).
  // -------------------------------------------------------------------------
  const handleRestoreSnapshot = useCallback(
    async (tree: FileSystemTree, meta: { label: string | null; created_at: string; trigger: string }) => {
      if (isReadOnly || !projectId) return;

      // b. Checkpoint del estado actual antes de tocar nada.
      await saveSnapshot('pre_restore', t('studio.snapshot.preRestore'));

      // c. Estado completo: escribir lo del snapshot, borrar lo que sobra.
      lastChangeSource.current = 'ai';
      const restoredFiles = fileSystemTreeToMap(tree);

      for (const path of Array.from(filesRef.current.keys())) {
        if (!restoredFiles.has(path)) {
          await deleteFile(path);
        }
      }
      for (const [path, content] of restoredFiles) {
        updateLocalFile(path, content);
        await saveFile(path, content);
      }
      await flushPendingWrites();

      setIsHistoryOpen(false);

      // B1: un sitio importado no se compila. El marco se recarga solo con cada archivo guardado; aquí sólo se corrigen los tamaños.
      await platformService.staticEditResync(projectId);
      const aiNote = (await platformService.siteAiCount(projectId)) > 0 ? ` ${t('studio.restore.aiNote')}` : '';
      const ok = t('studio.restore.ok', { date: formatSnapshotDate(meta.created_at), label: meta.label ? ` (${meta.label})` : '' }) + aiNote;
      setChatHistory((prev) => [...prev, { role: 'assistant', content: ok } as Message].slice(-30));
      persistChatMessage('assistant', ok);
    },
    [isReadOnly, projectId, saveSnapshot, deleteFile, updateLocalFile, saveFile, flushPendingWrites, persistChatMessage],
  );

  // C2: el diseño del sitio importado se reemplazó (o se restauró) en Ajustes → Diseño. Se vuelven a leer los archivos, el marco se recarga
  // y Wyrd lo cuenta en el chat; con conexiones perdidas deja el botón «Reconectar» (escribe el mensaje en la caja, no lo envía).
  const handleDesignChanged = useCallback(async (c: DesignChange) => {
    if (!projectId) return;
    await loadFromSupabase(projectId);
    window.dispatchEvent(new CustomEvent('forge:file-saved', { detail: { projectId } }));
    window.dispatchEvent(new Event('wyrd:site-db-changed'));
    const reconnect = c.kind === 'replaced' && c.report ? reconnectText(c.report) : '';
    const content = c.kind === 'restored'
      ? t('design.chat.restored')
      : t('design.chat.done') + (reconnect ? `\n\n${t('design.chat.reconnect', { list: (c.report?.lost ?? []).map((l) => l.label).join('; ') })}` : '');
    setChatHistory((prev) => [...prev, { role: 'assistant', content, ...(reconnect ? { reconnect } : {}) } as Message].slice(-30));
    persistChatMessage('assistant', content);
  }, [projectId, loadFromSupabase, t, persistChatMessage]);

  // -------------------------------------------------------------------------
  // CIRUGÍA B3 — gate del plan
  // -------------------------------------------------------------------------

  // Persistir el toggle en el mismo sitio donde se cambia, no en un efecto: así
  // no hay ventana en la que el estado y sessionStorage discrepen, y un fallo de
  // escritura (modo privado, cuota) no impide que el toggle funcione en esta
  // sesión — sólo que sobreviva a un refresh.
  const handleSendModeChange = useCallback((mode: ChatSendMode) => {
    sendModeRef.current = mode;
    setSendMode(mode);
    try { sessionStorage.setItem('forge_send_mode', mode); } catch { /* ignore */ }
  }, []);

  // «Detener» una prueba en marcha: el siguiente paso pide el reporte con lo que haya.
  const handleCancelAny = useCallback(() => {
    if (staticTestRunning.current) { staticTestStop.current = true; setTestNarration((cur) => (cur ? { ...cur, stopping: true } : cur)); }
  }, []);

  // -------------------------------------------------------------------------
  // Download project as ZIP — WN7: el servidor arma el sitio actual completo (fotos incluidas, sin lo de Wyrd, con CONEXIONES.md).
  // -------------------------------------------------------------------------
  const downloadProject = async () => {
    if (!projectId) return;
    try { await downloadStaticSite(projectId, currentProjectName); } catch (e) { toast.error(e instanceof Error && e.message ? e.message : t('code.exportFailed')); }
  };

  // -------------------------------------------------------------------------
  // Derived state
  // -------------------------------------------------------------------------
  const fileTree = mapToFileSystemTree(files); // for legacy components (SettingsModal, HistoryDrawer)

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------
  if (isArchived) return <ArchivedProject />;
  return (
    <ProtectedRoute>
      <div className="flex flex-col h-screen w-screen bg-background text-foreground overflow-hidden">
        <Group orientation="vertical">
          <Panel defaultSize={100} minSize={30}>
            <div className="relative w-full h-full bg-background">

              {/* El botón que abría este menú vivía flotando aquí
                  (absolute top-4 left-4) — se relocalizó a la zona izquierda
                  de PreviewNavbar (2026-09-21). El panel deslizante en sí no
                  cambió. */}

              {/* Slide-in left panel */}
              {isMenuPanelOpen && (
                <div
                  className="fixed inset-0 z-50 bg-black/60"
                  onClick={() => setIsMenuPanelOpen(false)}
                />
              )}
              <div
                // Cerrado: sin sombra. El estilo «papel y tinta» (neoPaper.css) da sombra dura de 4 px a todo .bg-card y, aun fuera de pantalla, asomaba por el borde izquierdo como una línea negra.
                style={isMenuPanelOpen ? undefined : { boxShadow: 'none' }}
                className={`fixed left-0 top-0 h-full w-72 z-[60] bg-card border-r border-border flex flex-col transition-transform duration-300 ${isMenuPanelOpen ? 'translate-x-0' : '-translate-x-full'}`}
              >
                {/* Panel header */}
                <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
                  <div className="flex items-center gap-2">
                    <Flame size={18} className="text-primary" />
                    <span className="font-semibold text-foreground">Wyrd Forge</span>
                  </div>
                  <button
                    onClick={() => setIsMenuPanelOpen(false)}
                    className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                    aria-label={t('common.close')}
                  >
                    <XIcon size={16} />
                  </button>
                </div>

                {/* Navigation items */}
                <div className="flex flex-col py-2">
                  <button
                    onClick={() => guardBusy(() => { setIsMenuPanelOpen(false); navigate('/'); })}
                    className="w-full flex items-center gap-3 px-5 py-3 text-sm text-foreground hover:bg-primary/10 hover:text-primary transition-colors"
                  >
                    <ChevronLeft size={16} />
                    {t('dashboard.backToNebu')}
                  </button>
                  {/* Atajo al Hub del proyecto (2026-10-13, Samuel): base de
                      datos, dominios, ajustes y borrado, sin pasar por el dashboard. */}
                  {projectId && !isReadOnly && (
                    <button
                      onClick={() => guardBusy(() => { setIsMenuPanelOpen(false); navigate(`/projects/${projectId}/hub`); })}
                      className="w-full flex items-center gap-3 px-5 py-3 text-sm text-foreground hover:bg-primary/10 hover:text-primary transition-colors"
                    >
                      <LayoutDashboard size={16} />
                      {t('studio.menu.hub')}
                    </button>
                  )}
                  <button
                    onClick={() => guardBusy(() => { setIsMenuPanelOpen(false); setIsHistoryOpen(true); })}
                    className="w-full flex items-center gap-3 px-5 py-3 text-sm text-foreground hover:bg-primary/10 hover:text-primary transition-colors"
                  >
                    <Clock size={16} />
                    {t('studio.menu.history')}
                  </button>
                </div>

                <div className="h-px bg-border mx-5" />

                <div className="flex flex-col py-2">
                  <button
                    onClick={() => { setIsMenuPanelOpen(false); downloadProject(); }}
                    className="w-full flex items-center gap-3 px-5 py-3 text-sm text-foreground hover:bg-primary/10 hover:text-primary transition-colors"
                  >
                    <Download size={16} />
                    {t('studio.menu.export')}
                  </button>
                  {isOwner && <button
                    onClick={() => { setIsMenuPanelOpen(false); setShowShareModal(true); }}
                    className="w-full flex items-center gap-3 px-5 py-3 text-sm text-foreground hover:bg-primary/10 hover:text-primary transition-colors"
                  >
                    <UserPlus size={16} />
                    {t('studio.menu.invite')}
                  </button>}
                  {projectId && !isReadOnly && (
                    <button
                      onClick={() => { setIsMenuPanelOpen(false); setShowPublishClient(true); }}
                      className="w-full flex items-center gap-3 px-5 py-3 text-sm text-foreground hover:bg-primary/10 hover:text-primary transition-colors"
                    >
                      <Eye size={16} />
                      {t('studio.menu.publishClient')}
                    </button>
                  )}
                </div>
              </div>

              {/* Read-only badge */}
              {isReadOnly && (
                <div className="absolute top-4 right-4 z-50 flex items-center gap-1.5 bg-amber-900/80 border border-amber-700 text-amber-300 text-xs px-3 py-1.5 rounded-full">
                  <Eye size={12} />
                  {t('studio.viewOnly')}
                </div>
              )}

              {/* Live badge — el contador de créditos viejo se quitó de aquí
                  (2026-09-23): ahora vive sólo dentro del modal de chat
                  (CreditsBadge.tsx), tenerlo duplicado en la esquina del
                  editor ya no tenía sentido. */}
              {testNarration && (
                <TestOwlOverlay step={testNarration.step} stopping={testNarration.stopping} onStop={handleCancelAny} />
              )}

              {!isReadOnly && isPublic && (
                <div className="absolute top-14 right-4 z-40 flex items-center gap-1.5 bg-emerald-950/80 border border-emerald-700/50 rounded-full px-2.5 py-1 text-xs text-emerald-400 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  {t('studio.live')}
                </div>
              )}

              {/* Main content area */}
              {isLoading || !kindKnown ? (
                <div className="relative h-full w-full">
                  <StudioLoadOverlay stage="download" progressRef={loadProgressRef} />
                </div>
              ) : (
                // Ajustes (Publicar, Dominios…) también se dibuja aquí.
                <StaticSiteStage
                  panelMode={panelMode}
                  preview={
                    <StaticSitePreview
                      projectId={projectId!}
                      viewportMode={viewportMode}
                      onViewportChange={handleViewportChange}
                      onOpenMenu={() => setIsMenuPanelOpen(true)}
                      onOpenChat={handleOpenChat}
                      onOpenHistory={staticEditOn ? () => setIsHistoryOpen(true) : undefined}
                      onOpenSettings={() => guardLeave('settings', () => { setIsCommandModalOpen(false); setSettingsInitialTab('secrets'); setPanelMode('settings'); })}
                      onOpenCode={() => guardLeave('code', () => { setIsCommandModalOpen(false); setPanelMode('code'); })}
                      bridgeRef={previewBridge}
                      onPick={(tg) => { addPointed(tg); stopPointing(); }}
                      onPickEnd={() => setPointing(false)}
                    />
                  }
                  code={<StaticCodePanel projectId={projectId!} name={currentProjectName} onClose={() => setPanelMode('preview')} />}
                  settings={
                    <SettingsModal
                      onClose={() => guardBusy(() => setPanelMode('preview'))}
                      fileTree={fileTree}
                      files={files}
                      projectId={projectId ?? null}
                      initialTab={settingsInitialTab}
                      isStatic
                      onDesignChanged={(c) => { void handleDesignChanged(c); }}
                      onFixInChat={handleFixInChat}
                      onDraftInChat={handleDraftInChat}
                    />
                  }
                />
              )}
            </div>
          </Panel>
        </Group>


        {pointing && (
          // E1: mientras se señala el chat se esconde; esta pastilla es la salida en pantalla táctil (sin Escape).
          <div className="fixed left-1/2 top-4 z-[90] flex -translate-x-1/2 items-center gap-3 rounded-full border border-[#D62828] bg-black px-4 py-2 text-sm text-white shadow-lg" role="status" data-testid="point-banner">
            <span>{t('chat.point.banner')}</span>
            <button type="button" className="font-semibold underline" onClick={stopPointing}>{t('common.cancel')}</button>
          </div>
        )}
        <AnimatePresence>
        {isCommandModalOpen && (
          <CommandModal hidden={Boolean(testNarration)}>
            {!staticEditOn ? (
              // Sitio importado con la edición apagada en el servidor: la edición por chat sigue deshabilitada.
              // Va en la capa del chat (abajo, con el puntero activo) y como tarjeta: antes iba suelto, transparente sobre el marco, y no se veía.
              <div className="fc-modal-layer">
                <div className="w-full max-w-md rounded-xl border border-border bg-card px-5 py-4 text-center text-sm text-foreground shadow-lg" role="status" data-testid="static-chat-disabled">
                  {t('studio.static.chatDisabled')}
                </div>
              </div>
            ) : (
            <ChatInterface
              sitePending={[]}
              isLoading={staticEditing}
              onSendMessage={(message, onProgress, _onRetry, _onPlanReady, attachments) => handleStaticSend(message, onProgress, attachments)}
              selectedElement={null}
              chatHistory={chatHistory}
              onHistoryUpdate={(history) => setChatHistory(history.slice(-30))}
              onPersistMessage={persistChatMessage}
              onCancel={handleCancelAny}
              onUndo={() => setIsHistoryOpen(true)}
              pointer={{ active: pointing, targets: pointed, onToggle: togglePointing, onRemove: (i) => setPointed((cur) => cur.filter((_, k) => k !== i)) }}
              plainProgress
              injectedMessage={pendingChatSend}
              onInjectedConsumed={() => setPendingChatSend(null)}
              draftMessage={chatDraft}
              onDraftConsumed={() => setChatDraft(null)}
              projectId={projectId}
              isReadOnly={isReadOnly}
              sendMode={sendMode}
              onSendModeChange={handleSendModeChange}
              projectName={currentProjectName}
              typebarHidden={chatPeeking || Boolean(testNarration) || pointing}
              liveProgress={chatLive}
              onLiveProgressChange={setChatLive}
            />
            )}
          </CommandModal>
        )}
        </AnimatePresence>
        {showPublishClient && projectId && (
          <PublishForClientModal
            projectId={projectId}
            html=""
            canPublish={false}
            isStatic
            onClose={() => setShowPublishClient(false)}
          />
        )}
        <AnimatePresence>
          {showShareModal && projectId && (
            <ShareProjectModal
              projectId={projectId}
              projectName={currentProjectName}
              onClose={() => setShowShareModal(false)}
            />
          )}
        </AnimatePresence>

        <HistoryDrawer
          projectId={projectId ?? null}
          isOpen={isHistoryOpen}
          onClose={() => setIsHistoryOpen(false)}
          onRestore={handleRestoreSnapshot}
          currentTree={fileTree}
        />

      </div>
    </ProtectedRoute>
  );
}
