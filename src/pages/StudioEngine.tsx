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

import { useEffect, useState, useRef, useCallback, lazy, Suspense, type ComponentProps } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Panel, Group } from 'react-resizable-panels';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { wyrdToast as toast } from '@/utils/wyrdToast';
import type { ForgeKey } from '@/i18n/forge/en';
import { firstBusy, useBusy } from '@/utils/busyRegistry';
import { generationBand } from '@/utils/generationBand.js';
import { useProjectFiles } from '../hooks/useProjectFiles';
import { reconnectText } from '../services/StaticReplaceService';
import type { DesignChange } from '../components/settings/StaticDesignPanel';
import '../App.css';
import { ChatInterface, EMPTY_CHAT_LIVE, type ChatLiveProgress, type ChatPlanStep, type Message } from '../components/ChatInterface';
import { PropertyPanel } from '../components/studio/PropertyPanel';
import { AIOrchestrator, type PhaseCallback, type PlanDecision } from '../services/AIOrchestrator';
import { VisualReview } from '../services/VisualReview';
import { platformService } from '../services/PlatformService';
import { CreditService } from '../services/CreditService';
import type { TypeIssue, ProjectAsset } from '../services/PlatformService';
import { SupabaseService } from '../services/SupabaseService';
import { compileWithMeta, classifyCompileResult, isPreviewError, type OidMap } from '../services/BrowserCompiler';
import { isAbortError } from '../utils/abort';
import { firstGenerationBuildsDirectly, firstGenerationFailure, briefFailedTelemetry } from '../utils/firstGeneration';
import { ddlProposedMark, findExecutableProposal, unappliedMigrationPaths, nextProposalPaths } from '../utils/ddlProposalState.js';
import { appendModeMark, type ChatSendMode } from '../utils/chatModeMark.js';
import { updateCode, type TargetElement } from '../utils/ast';
import { fileSystemTreeToMap, mapToFileSystemTree } from '../utils/context';
import type { FileSystemTree } from '@webcontainer/api';
import JSZip from 'jszip';
import {
  Download,
  Eye,
  ChevronLeft,
  Flame,
  Clock,
  LayoutDashboard,
  UserPlus,
  X as XIcon,
} from 'lucide-react';
import { TEMPLATES } from '../templates';
import { ProtectedRoute } from '../components/auth/ProtectedRoute';
import PageLoading from '../components/brand/PageLoading';
import type { MainTab } from '../components/settings/SettingsModal';
import { CommandModal } from '../components/CommandModal';
import { StaticSitePreview } from '../components/studio/StaticSitePreview';
import { editWithChecks } from '../utils/staticChecksFlow';
import { runTest, reportText, TEST_PROBE_PREFIX, TEST_MAX_STEPS } from '../utils/staticTestFlow';
import { TestOwlOverlay } from '../components/studio/TestOwlOverlay';
import { staticVerbKey } from '../utils/staticVerb';
import { withProgress } from '../utils/staticProgress';
import type { PickedTarget, TestBridge } from '../utils/previewBridge';
import { buildCloseCard, failedCloseCard } from '../utils/staticCloseCard';
import type { CloseCard } from '../components/chat/types';
import { StaticSiteStage } from '../components/studio/StaticSiteStage';
import { HistoryDrawer } from '../components/HistoryDrawer';
import { ProjectMemoryService } from '../services/ProjectMemoryService';
import { ChatPersistenceService } from '../services/ChatPersistenceService';
import { DesignBriefService, BriefFailedError, type DesignHints, type DirectionProposal, type DirectionOption } from '../services/DesignBriefService';
import { readAttachments } from '../services/AttachmentReader';
import { QuestionsScreen } from '../components/studio/QuestionsScreen';
import { SheetScreen, SheetLoading } from '../components/studio/SheetScreen';
import type { ClientSheet } from '../utils/sheetRefiner.js';
import { answersFor, type BriefQuestion } from '../utils/briefQuestions.js';
import { seedMaterialUploads, DARK_LOGO_NOTE } from '../utils/materialRoles.js';
import { toneFromReading, resolveBaseBackground } from '../utils/baseBackground.js';
import { detectRepeatedBlocks } from '../utils/repeatedBlocks.js';
import { readUntaggedPhotos } from '../services/PhotoReader';
import { logoShown, type ClientUpload } from '../utils/clientPhotos.js';
import type { PendingGeneration } from '../services/PlatformService';
import { ShareProjectModal } from '../components/forge/ShareProjectModal';
import { PublishForClientModal } from '../components/crm/PublishForClientModal';
import { CodePanel } from '../components/studio/CodePanel';
import { PreviewNavbar } from '../components/studio/PreviewNavbar';
import NebuLoader from '../components/brand/NebuLoader';
import { WyrdOwl } from '../components/brand/WyrdOwlLazy';
import type { WyrdOwl3DHandle } from '../components/brand/WyrdOwl3D';
import { PendingOwlNudge } from '../components/studio/PendingOwlNudge';
import NebuLoadingCard from '../components/brand/NebuLoadingCard';
import { StudioLoadOverlay, StudioProgressOverlay } from '../components/studio/StudioLoadOverlay';
import { GenerationPlanList, advanceGenerationPlan, appendGenerationStage, type GenerationPlan } from '../components/studio/GenerationPlanList';
import { planStepText } from '../components/chat/planStepText';
import type { ViewportMode, PanelMode } from '../components/studio/types';
import LoadingSquares from '../components/brand/LoadingSquares';
import ArchivedProject from '../components/forge/ArchivedProject';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { t as tNow, getForgeLang } from '@/i18n/forge/lang';
import { doneChangedMessage } from '../utils/changedNames';
import { buildGenerationSummary, componentNameFromPath } from '../utils/generationSummary';
import {
  parseSiteData, siteDataFiles, pendingFields, siteDataChanges, SITE_JSON,
  type SiteData, type SavedFact,
} from '../utils/siteData.js';
import { CATALOG_TS, assignIllustrations } from '../utils/catalog.js';
import { pendingFieldsList } from '../utils/siteFactsText';
import { questionsText } from '../utils/questionQueue.js';

// Navbar del preview (bucket 5 ítem 3, 2026-09-20): Visual/Código/Navegar se
// promovieron a PreviewNavbar, persistente arriba del preview en vez de una
// píldora flotante encima. CommandModal se quedó sólo con Chat (2026-09-21:
// Terminal se eliminó por completo — ver ítem 12 de QUEUE.md).

// CAMBIO 1 — una mutación visual pendiente de guardar. Se indexa por
// `oid::property` en el buffer (el último gana), y guarda todo lo que updateCode
// necesita para reescribir la fuente por ordinal cuando el usuario pulsa Guardar.
interface PendingVisualEdit {
  oid: string;
  filePath: string;
  ordinal: number;
  tagName: string;
  property: 'className' | 'text';
  value: string;
  classNameMode?: 'replace' | 'merge';
}

// PR-2: parse a compile-time oid ("{fileSlug}:{ordinal}") into its parts. The
// slug is a project path minus extension (never contains a colon), so we split on
// the LAST colon. `ordinal` is the 0-based native-element index within the file.
function parseOid(oid: string): { slug: string; ordinal: number } | null {
  const idx = oid.lastIndexOf(':');
  if (idx < 0) return null;
  const slug = oid.slice(0, idx);
  const ordinal = parseInt(oid.slice(idx + 1), 10);
  if (!slug || Number.isNaN(ordinal)) return null;
  return { slug, ordinal };
}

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

// Resumen corto y DETERMINISTA de una sesión de guardado visual, derivado de las
// propiedades tocadas (className → "estilo", text → "texto") y de los archivos
// afectados (→ nombre de componente). Sin LLM. Ej.: "estilo y texto en HeroSection".
function summarizeVisualEdits(
  touchedFiles: string[],
  byFile: Map<string, PendingVisualEdit[]>,
): string {
  const props = new Set<'style' | 'text'>();
  for (const path of touchedFiles) {
    for (const e of byFile.get(path) ?? []) {
      props.add(e.property === 'className' ? 'style' : 'text');
    }
  }
  const and = tNow('studio.summary.and');
  // Orden fijo: "estilo" antes que "texto", para que el mismo set produzca
  // siempre el mismo texto.
  const propLabel = (['style', 'text'] as const)
    .filter((p) => props.has(p))
    .map((p) => tNow(p === 'style' ? 'studio.summary.style' : 'studio.summary.text'))
    .join(` ${and} `);

  const components: string[] = [];
  for (const path of touchedFiles) {
    const name = componentNameFromPath(path);
    if (!components.includes(name)) components.push(name);
  }
  const compLabel = components.length <= 2
    ? components.join(` ${and} `)
    : tNow('studio.summary.andMore', { first: components.slice(0, 2).join(', '), count: components.length - 2 });

  if (!propLabel) return compLabel;
  if (!compLabel) return propLabel;
  return tNow('studio.summary.propsIn', { props: propLabel, components: compLabel });
}

/**
 * CIRUGÍA B3 — una decisión de plan en espera: el plan que se pregunta y el
 * resolver de la Promise que el orquestador está awaitando por él.
 *
 * Nombrado (y no inline en el useState) porque `requestPlanDecision` construye
 * una entrada que se referencia a sí misma dentro de su propio `resolve`, para
 * limpiar sólo su propio gate. Sin anotación explícita, esa autorreferencia es
 * un ciclo de inferencia y TypeScript la degrada a `any`.
 */
type PendingPlanDecision = {
  steps: ChatPlanStep[];
  resolve: (decision: PlanDecision) => void;
};

// B2: Ajustes (y Monaco, que vive dentro) sólo se descarga al abrirlo.
const LazySettingsModal = lazy(() => import('../components/settings/SettingsModal').then((m) => ({ default: m.SettingsModal })));
const SettingsModal = (props: ComponentProps<typeof LazySettingsModal>) => (
  <Suspense fallback={<PageLoading />}><LazySettingsModal {...props} /></Suspense>
);

export function StudioEngine() {
  const { t, tn } = useForgeLang();
  // -------------------------------------------------------------------------
  // Routing
  // -------------------------------------------------------------------------
  const { projectId } = useParams<{ projectId: string }>();
  const location = useLocation();
  const navigate = useNavigate();

  // Initial prompt from ForgeDashboard navigate state (Phase 4 Fix 4)
  const initialPrompt = (location.state as any)?.initialPrompt as string | undefined;
  // Onboarding tone/color hints (bucket 5, ítem 2, mockup D) — sólo presentes
  // cuando el proyecto se creó desde el wizard de 3 pasos con initialPrompt.
  const designHints = (location.state as any)?.designHints as DesignHints | undefined;
  // 6D-1: el material de la marca (PDF, imágenes) que el usuario adjuntó al crear el proyecto, ya subido.
  const navMaterial = (location.state as any)?.material as ProjectAsset[] | undefined;
  const hasProcessedInitialPrompt = useRef(false);
  // 6D-2: preguntas antes de proponer los estilos (las respuestas cambian qué estilos se recomiendan).
  const [questionStage, setQuestionStage] = useState<{ questions: BriefQuestion[]; resolve: (answers: string[]) => void } | null>(null);
  // 6D-P/P3: la ficha del proyecto: `sheet: null` = armándola (espera); con ficha, la pantalla «Tu Prompt» hasta que se apruebe.
  const [sheetStage, setSheetStage] = useState<{ sheet: ClientSheet | null; fontNotes?: { from: string; paid: string; to: string; weight: number | null }[]; resolve?: (approved: ClientSheet) => void } | null>(null);
  const [takenElsewhere, setTakenElsewhere] = useState(false);
  // Fotos del cliente en la pausa (2026-10-15): papeles por chip, guardadas en
  // pending_generation (sobreviven a cerrar la pestaña). La generación espera a
  // que terminen las subidas y la lectura de las que no tienen etiqueta.
  const [, setClientUploads] = useState<ClientUpload[]>([]);
  const clientUploadsRef = useRef<ClientUpload[]>([]);
  const uploadProgressRef = useRef({ done: 0, total: 0 });
  const [, setScreenshotHints] = useState<Set<string>>(new Set());
  const photosPromptRef = useRef('');
  // Z8: imágenes del material que no se pudieron leer (se usan con su papel); el mensaje final lo dice.
  const unreadableImagesRef = useRef<string[]>([]);
  const persistUploadsTimer = useRef<number | null>(null);
  const readTimer = useRef<number | null>(null);
  const readingRef = useRef<Promise<void> | null>(null);
  // Espera guardada en forge_projects.pending_generation (pestaña cerrada antes de elegir).
  const [resumePending, setResumePending] = useState<PendingGeneration | null>(null);
  const checkedPendingRef = useRef(false);
  const isAutoLoadingTemplate = useRef(false);

  // CAMBIO 3 (pasajero) — capturado UNA vez en el montaje. Sobrevive al borrado
  // de location.state (el efecto del initialPrompt limpia el state con replace),
  // así que sostiene el overlay "Generando…" desde el montaje hasta que arranca
  // la generación, sin la ventana de flash del scaffold. Se limpia cuando la
  // generación inicial arranca/termina o cuando se suprime (proyecto con
  // historial).
  const [awaitingInitialGeneration, setAwaitingInitialGeneration] = useState<boolean>(
    () => !!((location.state as { initialPrompt?: string } | null)?.initialPrompt)
  );

  // -------------------------------------------------------------------------
  // File state (replaces WebContainer + FileSystemTree)
  // -------------------------------------------------------------------------
  const { files, isLoading, loadFromSupabase, saveFile, deleteFile, updateLocalFile, flushPendingWrites } = useProjectFiles();

  // -------------------------------------------------------------------------
  // Preview state
  // -------------------------------------------------------------------------
  const [compiledHtml, setCompiledHtml] = useState('');
  const [hasValidPreview, setHasValidPreview] = useState(false);
  const [isCompiling, setIsCompiling] = useState(false);
  const [isIndexing, setIsIndexing] = useState(false);
  const memoryInitialized = useRef<boolean>(false);

  // -------------------------------------------------------------------------
  // CAMBIO 2 — overlay "Generando tu proyecto…"
  //
  // hasBuiltProject = true significa que el proyecto ya tiene un bundle propio:
  // o completó una generación en esta sesión, o al entrar ya tenía historial de
  // intents (proyecto ya construido). En ese caso NO se muestra el overlay en
  // generaciones sucesivas — solo aplica a la PRIMERA construcción, para no
  // enseñar el scaffold crudo de React+Vite (template flash).
  //
  // awaitingFirstBuildCompile tapa el hueco entre que termina la primera
  // generación (isGenerating → false) y llega su primer compile: sin él el
  // scaffold parpadearía ~300ms antes de mostrar el resultado real.
  const [hasBuiltProject, setHasBuiltProject] = useState(false);
  const [awaitingFirstBuildCompile, setAwaitingFirstBuildCompile] = useState(false);
  const [generationProgress, setGenerationProgress] =
    useState<{ step: number; total: number; file: string } | null>(null);
  // El plan en frases bajo la barra de la primera generación (2026-10-12).
  // `files[i]` es el archivo del paso i; `current` avanza con el progreso real.
  const [generationPlan, setGenerationPlan] = useState<GenerationPlan | null>(null);

  // CAMBIO 1 — dedup de errores de runtime reportados al chat. El mismo error
  // puede llegar dos veces en la misma carga (window.onerror + ErrorBoundary);
  // este Set evita duplicar el mensaje de sistema. Se vacía en cada nueva carga
  // del preview (cambio de compiledHtml) para que un bug persistente vuelva a
  // reportarse tras cada recompilación.
  const reportedRuntimeErrors = useRef<Set<string>>(new Set());

  // -------------------------------------------------------------------------
  // UI state
  // -------------------------------------------------------------------------
  const [panelMode, setPanelMode] = useState<PanelMode>('preview');
  // Con qué pestaña abre Settings cuando panelMode pasa a 'settings' — normal
  // ('secrets', default) o vía el botón Publicar del navbar ('deploy').
  const [settingsInitialTab, setSettingsInitialTab] = useState<MainTab>('secrets');
  // Regreso de Google (Conectores): el servidor vuelve aquí con ?google=ok|denied|scopes|…; se abre Conectores, se avisa y se limpia la URL.
  useEffect(() => {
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
  const [selectedElement, setSelectedElement] = useState<TargetElement | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  // Búho de la generación (2026-10-15): un destello pequeño por paso (sin
  // giro; si llega otro mientras anima, el motor lo ignora) y la celebración
  // completa sólo en los hitos: plan listo, todos los pasos escritos y el final.
  const genOwlRef = useRef<WyrdOwl3DHandle>(null);
  const [owlCelebrating, setOwlCelebrating] = useState(false);
  const owlCelebrateUntil = useRef(0);
  const celebrateOwl = useCallback((ms: number) => {
    if (Date.now() < owlCelebrateUntil.current) return; // ya celebra: no reiniciar
    owlCelebrateUntil.current = Date.now() + ms;
    setOwlCelebrating(true);
    window.setTimeout(() => setOwlCelebrating(false), ms);
  }, []);
  // CAMBIO 2 — cancelación de la generación en curso. El AbortController se crea
  // por run en handleSendMessage; su signal se propaga a TODAS las llamadas fetch
  // (chat-forge/compile) del pipeline. `isCancelling` deshabilita el botón
  // Cancelar durante el cierre para evitar dobles cancelaciones.
  const abortControllerRef = useRef<AbortController | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  // CAMBIO 4 — estado post-cancelación honesto. Cuando un intent cierra con
  // outcome='cancelled' y todavía no hay build completo (hasBuiltProject=false),
  // el preview muestra la navbar generada sobre el template crudo — un estado
  // engañoso. `cancelledInfo` sostiene un overlay honesto ("Generación cancelada
  // — N componentes conservados" + "Completar proyecto") hasta que el primer
  // compile de una generación posterior lo reemplaza. Se limpia al arrancar la
  // siguiente generación.
  const [cancelledInfo, setCancelledInfo] = useState<{ count: number } | null>(null);
  // CAMBIO 4 — puente para enviar por el flujo normal del chat desde el botón
  // "Completar proyecto" del overlay (fuera del ChatInterface). Al setearse, el
  // ChatInterface lo auto-envía y lo consume.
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
  // CIRUGÍA B3 — la decisión de plan pendiente vive AQUÍ, no en el chat, por el
  // mismo motivo que chatHistory y cancelledInfo: ChatInterface se desmonta al
  // cerrar el modal, y un useState suyo se llevaría por delante los resolvers de
  // una Promise que el orquestador sigue esperando. El run quedaría congelado
  // para siempre con los botones que podían descongelarlo ya desmontados.
  //
  // `null` = no hay gate activo. `resolve` es el único resolver que se guarda:
  // la Promise que sostiene NUNCA se rechaza. El orquestador trata un reject
  // como 'rejected' (fail-closed), así que un `reject` guardado sería un
  // segundo camino hacia el mismo sitio y una manera más de dejarla colgada.
  const [pendingPlanDecision, setPendingPlanDecision] = useState<PendingPlanDecision | null>(null);
  // Espejo síncrono: los handlers de los botones son callbacks estables y deben
  // resolver la decisión VIVA en el instante del click, no la capturada al
  // pintarlos. Mismo patrón que pendingEditsRef.
  const pendingPlanDecisionRef = useRef(pendingPlanDecision);
  pendingPlanDecisionRef.current = pendingPlanDecision;
  // CIRUGÍA B3 — toggle de plan mode. sessionStorage y NO base de datos: v1 no
  // toca schema, y el alcance de una sesión es exactamente el de la preferencia
  // ("en este rato quiero revisar antes de ejecutar"). Mismo arreglo que el
  // borrador del input del chat (forge_chat_input).
  // Modo Chat (2026-10-08): el booleano de plan pasa a ser uno de tres modos.
  // Se migra la preferencia vieja (forge_plan_mode) si no hay una nueva.
  const [sendMode, setSendMode] = useState<ChatSendMode>(() => {
    try {
      const saved = sessionStorage.getItem('forge_send_mode');
      if (saved === 'auto' || saved === 'plan' || saved === 'chat') return saved;
      return sessionStorage.getItem('forge_plan_mode') === 'true' ? 'plan' : 'auto';
    } catch { return 'auto'; }
  });
  // Ref: un botón "construir" en modo Chat cambia a Automático y envía en el
  // MISMO clic, antes de que React vuelva a pintar.
  const sendModeRef = useRef(sendMode);
  const [editMode, setEditMode] = useState<'interaction' | 'visual'>('interaction');
  // Z5: los avisos de datos pendientes de la vista previa, apagados por defecto.
  const [showPending, setShowPending] = useState(false);
  // CAMBIO 1 (sesión de edición con Guardar) — buffer de cambios visuales
  // pendientes. Los ajustes del panel aplican SOLO al DOM (optimista) y se
  // acumulan aquí, keyed por `oid::propiedad` (el último gana). Nada toca la
  // fuente ni compila hasta pulsar "Guardar cambios (N)". El flujo de texto usa
  // el mismo buffer. `previewReloadNonce` fuerza el remount del iframe al
  // Descartar (re-render del DOM desde el último estado compilado).
  const [pendingEdits, setPendingEdits] = useState<Map<string, PendingVisualEdit>>(new Map());
  const pendingEditsRef = useRef(pendingEdits);
  pendingEditsRef.current = pendingEdits;
  const [previewReloadNonce, setPreviewReloadNonce] = useState(0);
  // Guarda de salida con cambios sin guardar: sostiene la acción diferida hasta
  // que el usuario resuelve el diálogo (Guardar / Descartar / Cancelar).
  const [pendingNavAction, setPendingNavAction] = useState<{ proceed: () => void } | null>(null);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [selectedFileContent, setSelectedFileContent] = useState<string>('');
  const [isCommandModalOpen, setIsCommandModalOpen] = useState(false);
  // Propuesta de migración cuyo aviso del búho cerró el usuario (2026-10-13).
  const [dismissedProposalKey, setDismissedProposalKey] = useState<string | null>(null);
  // "Peek" del chat (Ctrl+Espacio con el chat ya abierto): esconde la typebar/
  // tarjetas para ver el preview completo sin cerrar el modal. Vive aquí
  // porque también lo alterna el atajo global de Ctrl+Espacio de abajo.
  const [chatPeeking, setChatPeeking] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isReadOnly, setIsReadOnly] = useState(false);
  // Sitio importado desde un zip (kind 'static', A1): se guarda tal cual; no se compila, no se indexa y no se genera. Vista previa: bloque A2.
  const [isStaticSite, setIsStaticSite] = useState(false);
  // W1b: los proyectos generados (camino retirado) ya no se abren; siguen en la base.
  const [isArchived, setIsArchived] = useState(false);
  // B1: editar por chat un sitio importado. staticEditOn = interruptor del servidor; staticEditing = un retoque en curso.
  const [staticEditOn, setStaticEditOn] = useState(false);
  const [staticEditing, setStaticEditing] = useState(false);
  // B3: pruebas con la vista previa (interruptor del servidor) y el puente al marco.
  const [staticChecksOn, setStaticChecksOn] = useState(false);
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
  // B4: «Prueba el flujo» (interruptor del servidor), «Detener» y los errores que viajan con el botón «Arreglar».
  const [staticTestOn, setStaticTestOn] = useState(false);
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

  // CAMBIO 2 — oidMap del último compile (slug → path completo). Lo puebla el
  // compilador (data-oid nace en compile-time) y aquí sólo se guarda para PR-2
  // (picker / fast lane / targeting determinista). Sin consumidores todavía.
  const oidMapRef = useRef<OidMap>({});

  const iframeRef = useRef<HTMLIFrameElement>(null);

  const [isPublic, setIsPublic] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showPublishClient, setShowPublishClient] = useState(false);
  const [currentProjectName, setCurrentProjectName] = useState<string>('');
  const [isProjectReady, setIsProjectReady] = useState(false);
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

      // Se lee ANTES de cargar los archivos para que ni el primer compile los toque. Aparte del query de arriba a propósito: sin la
      // migración de `kind` este query falla y el proyecto se abre como siempre (generated) en vez de sacar al usuario del estudio.
      const { data: kindRow } = await supabase.from('forge_projects').select('kind').eq('id', projectId).maybeSingle();
      setIsStaticSite(kindRow?.kind === 'static');
      if (kindRow?.kind === 'generated') { setIsArchived(true); return; }

      await loadFromSupabase(projectId);
      setIsProjectReady(true);

      // CAMBIO 2: un proyecto con historial de intents ya está construido — tiene
      // bundle propio, así que las generaciones futuras NO muestran el overlay
      // "Generando…" (solo la primera construcción lo necesita).
      const { data: intentRows } = await supabase
        .from('forge_intent_log')
        .select('id')
        .eq('project_id', projectId)
        .limit(1);
      if (intentRows && intentRows.length > 0) setHasBuiltProject(true);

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

  // -------------------------------------------------------------------------
  // AI callback registration
  // -------------------------------------------------------------------------
  useEffect(() => {
    AIOrchestrator.setFileUpdateCallback((path, content) => {
      console.log('[StudioEngine] file-update event received', { path,
        activeProject: projectId });
      lastChangeSource.current = 'ai';
      updateLocalFile(path, content);
      // Async save — don't await to keep the callback synchronous
      saveFile(path, content).catch(console.error);
    });

    // Deletions travel on their own bridge: the update callback carries content,
    // and a deleted file has none. deleteFile drops it from the in-memory Map
    // AND removes the forge_files row, so the file stops existing for the
    // preview, the next compile and the next intent alike.
    AIOrchestrator.setFileDeleteCallback((path) => {
      console.log('[StudioEngine] file-delete event received', { path,
        activeProject: projectId });
      lastChangeSource.current = 'ai';
      // Async delete — don't await to keep the callback synchronous
      deleteFile(path).catch(console.error);
    });
  }, [updateLocalFile, saveFile, deleteFile]);

  // -------------------------------------------------------------------------
  // CAMBIO 1 — Gobierno de la tasa de compiles del panel visual.
  //
  // (a) Debounce: los cambios aplican al DOM al instante (optimista) pero el
  //     compile se dispara UNA vez, 600ms después del último cambio.
  // (b) Serialización: nunca más de un compile en vuelo por proyecto. Si llega
  //     otro job con uno en vuelo, se encola SÓLO el más reciente (drop del
  //     intermedio). `runExclusive` es el único portón por el que pasan TODOS
  //     los compiles del cliente, así que las ráfagas de stepper ya no abren N
  //     compiles concurrentes contra esbuild.
  // -------------------------------------------------------------------------
  const COMPILE_DEBOUNCE_MS = 600;
  const compileInFlightRef = useRef(false);
  const pendingCompileJobRef = useRef<null | (() => Promise<void>)>(null);
  // Resolver de la promesa del job ENCOLADO, para que quien haga
  // `await runExclusive(...)` nunca quede colgado si su job es superado por uno
  // más reciente (drop del intermedio): al descartarlo, resolvemos su promesa.
  const pendingResolveRef = useRef<null | (() => void)>(null);

  // Devuelve una Promise<void> que resuelve cuando el job TERMINA (o cuando es
  // superado en la cola). Los callers fire-and-forget la ignoran; el restore la
  // AWAITEA para leer el veredicto real antes de componer su mensaje honesto
  // (antes `runExclusive` devolvía void, así que `await` resolvía de inmediato y
  // el mensaje se componía con el veredicto sin calcular — ver handleRestoreSnapshot).
  const runExclusive = useCallback((job: () => Promise<void>): Promise<void> => {
    return new Promise<void>((resolve) => {
      if (compileInFlightRef.current) {
        // Uno en vuelo: quedarnos SÓLO con el estado más reciente. Si ya había
        // uno encolado, se descarta → resolvemos su promesa para no colgar a su
        // awaiter.
        pendingResolveRef.current?.();
        pendingCompileJobRef.current = job;
        pendingResolveRef.current = resolve;
        return;
      }
      compileInFlightRef.current = true;
      void (async () => {
        try {
          await job();
        } finally {
          resolve();
          compileInFlightRef.current = false;
          const next = pendingCompileJobRef.current;
          const nextResolve = pendingResolveRef.current;
          if (next) {
            pendingCompileJobRef.current = null;
            pendingResolveRef.current = null;
            runExclusive(next).then(() => nextResolve?.());
          }
        }
      })();
    });
  }, []);

  // CAMBIO 3 — el estado de error del preview SIEMPRE refleja el último compile.
  // Un compile exitoso limpia el estado de error (reemplaza el html del overlay
  // "Compilation failed"); combinado con la serialización de CAMBIO 1, un compile
  // viejo con error nunca puede aterrizar después de uno nuevo exitoso.
  const applyPreviewHtml = useCallback((html: string) => {
    setCompiledHtml(html);
    if (!isPreviewError(html)) setHasValidPreview(true);
  }, []);

  // Miniatura del Dashboard (bucket 5, ítem 3, "paso 4" — pedido de Samuel,
  // 2026-09-23): guarda el HTML compilado como "última foto" del proyecto
  // cada vez que compila sin errores, para que ForgeDashboard.tsx la muestre
  // encogida sin depender de haber publicado nada. Una sola columna que se
  // SOBRESCRIBE (UPDATE, no INSERT) — nunca se acumulan versiones viejas.
  // Escucha `compiledHtml`/`hasValidPreview` en vez de engancharse a cada
  // callsite de compile (hay varios, no todos pasan por applyPreviewHtml) —
  // así se captura cualquier compile exitoso sin duplicar la persistencia en
  // cada uno. Debounce de 3s: varios compiles seguidos (p. ej. durante una
  // generación con varios pasos) sólo guardan la última versión asentada.
  useEffect(() => {
    // 2026-10-15: sólo con construcción propia (hasBuiltProject): la plantilla de React
    // también compila bien y antes acababa como miniatura en el panel.
    if (!hasValidPreview || !hasBuiltProject || !projectId || !compiledHtml || isReadOnly) return;
    const timer = setTimeout(() => {
      const supabase = SupabaseService.getInstance().client;
      supabase
        .from('forge_projects')
        .update({ preview_html: compiledHtml })
        .eq('id', projectId)
        .then(({ error }) => {
          if (error) console.error('[StudioEngine] preview_html save error:', error);
        });
    }, 3000);
    return () => clearTimeout(timer);
  }, [compiledHtml, hasValidPreview, hasBuiltProject, projectId, isReadOnly]);

  // Lectura por ref para que la lógica del compile no re-cree callbacks ni
  // re-programe el debounce en cada cambio de este flag.
  const awaitingFirstBuildCompileRef = useRef(false);
  awaitingFirstBuildCompileRef.current = awaitingFirstBuildCompile;

  // -------------------------------------------------------------------------
  // Debounced compilation whenever files change (fuente NO visual: AI, restore…)
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (files.size === 0) return;
    if (isStaticSite) return; // nada que compilar: el sitio se sirve tal cual (A2)

    // Los edits visuales gobiernan su propio compile (debounce + verify con
    // veredicto en applyVisualEdit); aquí no recompilamos por ellos.
    if (lastChangeSource.current === 'visual') {
      return;
    }

    if (isGenerating) return; // no compilar en medio de la generación del AI

    const timer = setTimeout(() => {
      runExclusive(async () => {
        setIsCompiling(true);
        try {
          const { html, oidMap, verdict } = await compileWithMeta(files, projectId ? { projectId } : undefined);
          // CAMBIO 2 — guardar el oidMap de cada compile para PR-2 (sin consumidores
          // aún). Sólo se pisa con un mapa poblado: un compile con error de red o de
          // compilación devuelve {} y no debe borrar el último mapa válido.
          if (Object.keys(oidMap).length > 0) oidMapRef.current = oidMap;
          const firstBuild = awaitingFirstBuildCompileRef.current;
          // CAMBIO 2b — servidor ocupado en RÉGIMEN (ya hubo un build): NO pintamos
          // error, conservamos el último preview bueno; se reintenta al próximo
          // cambio. En el PRIMER build sí pintamos (aunque sea la página "servidor
          // ocupado" con reintento): un overlay "Generando…" sin salida es peor.
          if (verdict === 'server-error' && !firstBuild) {
            // no-op: conservar el preview actual
          } else {
            setCompiledHtml(html);
            const compiledOk = !isPreviewError(html);
            if (compiledOk) setHasValidPreview(true);
            // El primer compile tras la primera generación baja el overlay pase lo
            // que pase (error visible), pero sólo un compile OK marca hasBuiltProject.
            if (firstBuild) {
              setAwaitingFirstBuildCompile(false);
              if (compiledOk) setHasBuiltProject(true);
            }
          }
        } catch (e) {
          console.error('[StudioEngine] Compile error:', e);
        } finally {
          setIsCompiling(false);
        }
      });
    }, COMPILE_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [files, isGenerating, runExclusive, projectId, isStaticSite]);

  // -------------------------------------------------------------------------
  // Memory initialization overlay
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!isLoading && files.size > 0 && projectId && !memoryInitialized.current && !isStaticSite) {
      memoryInitialized.current = true;
      ProjectMemoryService.get(projectId).then(memory => {
        if (!memory) {
          setIsIndexing(true);
          ProjectMemoryService.buildFromFiles(projectId, files).finally(() => {
            setIsIndexing(false);
          });
        }
      });
    }
  }, [isLoading, files.size, projectId, isStaticSite]);

  // -------------------------------------------------------------------------
  // Memory refresh listener
  // -------------------------------------------------------------------------
  const memoryRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      const { path, projectId: pid } = (e as CustomEvent).detail;
      if (pid !== projectId) return;
      if (memoryRefreshTimer.current) clearTimeout(memoryRefreshTimer.current);
      memoryRefreshTimer.current = setTimeout(() => {
        ProjectMemoryService.updateAfterChange(projectId!, [path], files);
      }, 5000);
    };
    window.addEventListener('forge:file-saved', handler);
    return () => {
      window.removeEventListener('forge:file-saved', handler);
      if (memoryRefreshTimer.current) clearTimeout(memoryRefreshTimer.current);
    };
  }, [projectId, files]);

  // -------------------------------------------------------------------------
  // Phase 4 Fix 4: run initialPrompt only after files have loaded
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!isProjectReady) return;
    if (isLoading) return;
    // 2b: el pedido llega por la navegación (proyecto recién creado) o desde la
    // espera guardada (se cerró la pestaña antes de elegir la dirección).
    const resumed = initialPrompt ? null : resumePending;
    const promptSource = initialPrompt ?? resumed?.prompt;
    if (!promptSource) return;
    if (hasProcessedInitialPrompt.current) return;
    if (isAutoLoadingTemplate.current) return;

    // One-shot consumption of the navigation state, BEFORE dispatching.
    // initialPrompt travels in location.state, which the browser persists in the
    // history entry: back-navigation, refresh, or any router restoration would
    // re-deliver it and re-fire the whole generation. Capture the prompt into a
    // local, mark it processed, and clear the state from the current history
    // entry. Same pathname + replace => react-router does NOT remount (the route
    // match is unchanged), it only drops the stale state.
    const promptToRun = promptSource;
    const hintsToUse = initialPrompt ? designHints : ((resumed?.hints ?? undefined) as DesignHints | undefined);
    hasProcessedInitialPrompt.current = true;
    navigate(location.pathname, { replace: true, state: null });

    void (async () => {
      // Belt-and-suspenders persistent idempotency guard: the ref + state clearing
      // above cover the common cases, but exotic restorations could still slip a
      // stale state through. If this project already has ANY forge_intent_log row
      // it is no longer virgin — the initialPrompt must never fire again.
      try {
        const supabase = SupabaseService.getInstance().client;
        const { data, error } = await supabase
          .from('forge_intent_log')
          .select('id')
          .eq('project_id', projectId)
          .limit(1);
        if (!error && data && data.length > 0) {
          console.log('[StudioEngine] initialPrompt suppressed: project has history');
          // CAMBIO 3 — generación suprimida: soltar el overlay de arranque.
          setAwaitingInitialGeneration(false);
          return;
        }
      } catch {
        // Query failure: fail open on the first run so a transient DB error does
        // not block a legitimate initial generation.
      }

      // CAMBIO 6 (render en vivo + rehidratación del prompt inicial): sembramos
      // el mensaje del usuario en chatHistory ANTES de disparar la generación. El
      // initialPrompt entra por handleSendMessage directo, sin pasar por
      // ChatInterface.appendMessage, así que sin esto el chat no pinta el prompt
      // en vivo durante la primera generación. La persistencia del user ya la hace
      // handleSendMessage (embudo común); aquí sólo alimentamos el estado visible,
      // que además rehidrata al re-entrar. El guard `prev.length === 0` evita
      // pisar historial ya cargado.
      setChatHistory(prev =>
        prev.length === 0 ? [{ role: 'user', content: promptToRun }] : prev
      );

      try {
        await runFirstGeneration({ prompt: promptToRun, hints: hintsToUse, resumed, mode: 'auto', material: initialPrompt ? navMaterial : undefined });
      } finally {
        // CAMBIO 3 — la generación inicial ya arrancó y terminó (isGenerating y
        // awaitingFirstBuildCompile toman el relevo del overlay si corresponde);
        // soltamos el flag de arranque para no dejar el overlay pegado.
        setAwaitingInitialGeneration(false);
      }
    })();
  }, [isProjectReady, isLoading, resumePending]);

  // -------------------------------------------------------------------------
  // Primera generación (extraída 2026-10-16): el arranque y "Reintentar" /
  // "Empezar de nuevo" corren lo mismo. mode 'auto' = como siempre; 'build' =
  // el brief ya está en los archivos, sólo construir; 'brief' = volver a
  // correr el brief con el mismo pedido. Todo fallo deja un mensaje en el chat.
  // -------------------------------------------------------------------------
  /** 6D-1: los archivos de la marca del proyecto: los que llegaron por la navegación, o (retomar / «Empezar de nuevo») los de `hints.material`. */
  const resolveMaterial = async (given: ProjectAsset[] | undefined, hints: DesignHints | undefined): Promise<ProjectAsset[]> => {
    if (given && given.length > 0) return given;
    const ids = hints?.material?.assetIds ?? [];
    if (ids.length === 0 || !projectId) return [];
    const all = await platformService.listAssets(projectId).catch(() => [] as ProjectAsset[]);
    return all.filter((a) => ids.includes(a.id));
  };

  /** Z2: «solo de inspiración» se leyó para el estilo, pero no se le da a la construcción (nunca se publica). */
  const publishable = (list: ProjectAsset[], hints: DesignHints | undefined) =>
    list.filter((a) => hints?.material?.choices?.[a.id]?.role !== 'inspiration');

  const runFirstGeneration = async (opts: {
    prompt: string;
    hints?: DesignHints;
    resumed?: PendingGeneration | null;
    mode: 'auto' | 'build' | 'brief';
    isRetry?: boolean;
    material?: ProjectAsset[];
  }) => {
    const { prompt, hints, resumed } = opts;
    let stage: 'brief' | 'build' = 'build';
    let result: Awaited<ReturnType<typeof handleSendMessage>> | undefined;
    let stockUsed = 0;
    try {
      const material = await resolveMaterial(opts.material, hints);
      if (firstGenerationBuildsDirectly(opts.mode, files.size, !!resumed)) {
        // CIRUGÍA B3 — `allowPlanGate: false`. Este camino corre bajo el
        // overlay "Generando tu proyecto…", que se pinta desde el montaje y
        // tapa la pantalla: los botones de aprobar/rechazar quedarían detrás
        // y el run esperaría una respuesta que nadie puede dar.
        result = await handleSendMessage(prompt, undefined, undefined, undefined, undefined, false, publishable(material, hints));
      } else {
        stage = 'brief';
        let loadedFiles: Map<string, string>;
        if (resumed || files.size > 0) {
          // La plantilla ya se guardó antes de la pausa (o antes del fallo).
          loadedFiles = new Map(files);
        } else {
          isAutoLoadingTemplate.current = true;
          loadedFiles = await handleLoadTemplate('landing-page');
        }
        // New-project scaffold (2b): el brief propone, el usuario elige la
        // dirección y se persisten DESIGN.md + CSS (paleta + tema) + fuentes
        // ANTES de la primera generación, para que todos los carriles lo vean.
        const briefFiles = await chooseDirectionAndBrief(
          prompt, loadedFiles, hints, resumed?.proposal as DirectionProposal | undefined,
          resumed?.uploads, material,
        );
        // Otra pestaña ya eligió: ésta no genera ni cobra (recarga sola).
        if (!briefFiles) return;
        stage = 'build';
        // El material ya quedó leído y guardado: se vuelve a pedir la lista para que traiga `has_reading` y la construcción
        // REUSE la lectura (no se lee ni se cobra dos veces).
        const buildMaterial = material.length > 0 ? await resolveMaterial(undefined, { material: { assetIds: material.map((a) => a.id) } }) : [];
        // Sin gate, igual que la rama de arriba y por el mismo motivo.
        result = await handleSendMessage(prompt, undefined, undefined, undefined, briefFiles, false, publishable(buildMaterial, hints));
        // Unsplash (2026-10-08): "download" sólo por las fotos que el sitio
        // usa; el servidor lo comprueba en los archivos guardados.
        const pool = DesignBriefService.takeImagePool();
        if (result?.success && projectId && pool.length > 0) {
          // 6D-5: cuántas fotos de stock quedaron en el sitio → aviso de «provisionales» en el mensaje final (nunca en el sitio).
          stockUsed = await platformService.reportUsedImages(projectId, pool);
        }
      }
    } catch (e) {
      if (isAbortError(e)) return;
      console.error(`[StudioEngine] primera generación falló (${stage}):`, e);
      if (stage === 'brief' && projectId) {
        const reason = e instanceof BriefFailedError ? `${e.kind}_${e.reason}` : 'UNEXPECTED';
        void AIOrchestrator.logStandaloneFailure(projectId, prompt, briefFailedTelemetry(reason, 'stopped'), 'BRIEF_FAILED');
      }
      const materialFailed = e instanceof BriefFailedError && e.kind === 'material';
      reportFirstGenerationFailure({
        error: materialFailed ? 'MATERIAL_FAILED' : e instanceof BriefFailedError ? 'BRIEF_FAILED' : 'UNEXPECTED',
        ...(materialFailed ? { errorReason: (e as BriefFailedError).reason } : {}),
      }, stage, prompt, hints);
      return;
    }

    if (result?.cancelled) return;
    if (!result?.success) {
      reportFirstGenerationFailure(result ?? {}, stage, prompt, hints);
      return;
    }
    if (opts.isRetry && projectId) void platformService.clearPendingGeneration(projectId);

    // CAMBIO 5 — mensaje de cierre determinista (sin LLM). El flujo del prompt
    // inicial no pasa por ChatInterface, así que sin esto la primera
    // generación cerraría SIN respuesta del asistente en el chat. Resume las
    // secciones/páginas generadas, lo eleva a chatHistory (render en vivo) y lo
    // persiste (rehidratación al re-entrar).
    const summary = buildGenerationSummary(result.modifiedFiles, filesRef.current);
    // CIRUGÍA 2 — la marca de propuesta de DDL también aquí. Este camino
    // NO pasa por ChatInterface, así que una migración generada por el
    // prompt inicial se quedaría sin botón de aprobación: el archivo
    // escrito y ningún modo de aplicarlo, que es exactamente el silencio
    // que estas cirugías vienen a romper. Y si el resumen sale vacío
    // (nada que resumir salvo la migración), el mensaje se escribe
    // igualmente: sin mensaje no hay dónde colgar el botón.
    const proposedMark = ddlProposedMark(result.modifiedFiles);
    // El aviso del pedido (secciones omitidas, productos / historia de ejemplo) también aquí.
    // Un tema por viñeta (2026-10-21): cada aviso del pedido viene en su propia línea.
    // Avisos de la ficha de marca (6D-1): letra de paga sustituida, letra sin equivalente, archivo leído a medias.
    const brand = DesignBriefService.takeBrandNotices();
    const later = DesignBriefService.takeCompositionLater();
    const brandLines = [
      ...brand.substituted.map((s) => t('brand.fontSubstituted', { from: s.from, to: s.to })),
      brand.unknownFonts.length > 0 ? t('brand.fontUnknown', { names: brand.unknownFonts.join(', ') }) : '',
      brand.truncated.length > 0 ? t('brand.truncated', { names: brand.truncated.join(', ') }) : '',
      // 6D-3: lo que se pidió y Wyrd no construye aquí (cotizador, asesor con IA, pagos…): se dice, no se finge.
      later.length > 0 ? t('composition.later', { list: later.join('; ') }) : '',
      stockUsed > 0 ? t('photos.stockProvisional', { n: stockUsed }) : '',
      // Z8: imágenes que no se pudieron leer y se usaron sin descripción.
      unreadableImagesRef.current.length > 0 ? t('material.imagesUnreadable', { names: unreadableImagesRef.current.join(', ') }) : '',
    ].filter(Boolean);
    unreadableImagesRef.current = [];
    const noticeLines = [...(result.notice ?? '').split('\n').map(s => s.trim()).filter(Boolean), ...brandLines];
    const body = summary ?? (proposedMark ? 'Proyecto generado.' : null);
    if (body) {
      // Una sola tarjeta (2026-10-18, Samuel): lo hecho → los datos pendientes →
      // la cola de preguntas, en el MISMO texto (antes los pendientes eran otra tarjeta).
      const siteNow = parseSiteData(filesRef.current.get(SITE_JSON));
      // Z4: «dime tu logo» solo si no hay ninguno puesto (en site.json o en el encabezado / pie).
      const pending = pendingFields(siteNow).filter((f) => f !== 'logo' || !logoShown(filesRef.current, siteNow?.logo));
      const pendingLine = pending.length > 0 ? tn('facts.pendingAfterBuild', pending.length, { list: pendingFieldsList(pending) }) : '';
      const questions = result.questions && result.questions.length > 0 ? result.questions : undefined;
      const bullets = [...(summary ? noticeLines : []), pendingLine].filter(Boolean).map(l => `- ${l}`).join('\n');
      const content = [body, bullets, questionsText(questions)].filter(Boolean).join('\n') + proposedMark;
      // Bucket 6 — la primera generación no pasa por ChatInterface: los
      // errores de tipos viajan en el mensaje para que el chat muestre el
      // aviso "Aún no se puede publicar" también aquí.
      const typeErrors = result.typeErrors;
      const offer = result.offer;
      setChatHistory(prev => [...prev, { role: 'assistant', content, typeErrors, offer, questions }]);
      persistChatMessage('assistant', content, { typeErrors, offer, questions });
    }
  };

  /**
   * Primera generación fallida: mensaje en el chat SIEMPRE (antes callaba) y,
   * salvo falta de créditos, el pedido guardado en el servidor para
   * "Reintentar" (brief ya guardado) o "Empezar de nuevo" (falló el brief).
   */
  const reportFirstGenerationFailure = (
    err: { error?: string; errorReason?: string },
    stage: 'brief' | 'build',
    prompt: string,
    hints?: DesignHints,
  ) => {
    const { messageKey, messageParams, errorType, retry } = firstGenerationFailure(err, stage);
    const content = t(messageKey as Parameters<typeof t>[0], messageParams);
    const message: Message = { role: 'assistant', content, errorType, retry };
    console.warn(`[StudioEngine] primera generación sin terminar (${stage}: ${err.error ?? 'sin motivo'}) → mensaje en el chat`);
    setChatHistory(prev => [...prev, message]);
    persistChatMessage('assistant', content, { errorType: message.errorType, retry });
    if (retry && projectId) {
      void platformService.markGenerationFailed(projectId, {
        prompt, stage, reason: err.error ?? 'UNEXPECTED', hints: hints ?? {},
      });
    }
  };

  // 2b: ¿quedó una elección de dirección esperando? (pestaña cerrada antes de
  // elegir). Estado explícito en forge_projects.pending_generation, nunca
  // deducido de los archivos.
  useEffect(() => {
    if (!isProjectReady || isLoading || initialPrompt || !projectId) return;
    if (checkedPendingRef.current || hasProcessedInitialPrompt.current) return;
    checkedPendingRef.current = true;
    void (async () => {
      const { pending } = await platformService.getPendingGeneration(projectId);
      if (pending?.status === 'esperando_eleccion') {
        console.log('[Dirección] retomando una elección pendiente');
        setAwaitingInitialGeneration(true);
        setResumePending(pending);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isProjectReady, isLoading, projectId]);

  // -------------------------------------------------------------------------
  // Auto-load template silently when files are empty (Prompt 4)
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!isProjectReady) return;
    if (isLoading) return;
    if (files.size > 0) return;
    if (hasProcessedInitialPrompt.current) return;
    handleLoadTemplate('landing-page');
  }, [isProjectReady, isLoading, files.size]);

  // -------------------------------------------------------------------------
  // Búho de la generación: destello por paso, celebración en los hitos.
  const lastOwlStep = useRef(0);
  useEffect(() => {
    const step = generationProgress?.step ?? 0;
    // Cada paso: giro + destello (Samuel, 2026-10-15). Si aún celebra, no se reinicia.
    if (step > lastOwlStep.current) celebrateOwl(1200);
    lastOwlStep.current = step;
    // Hito: todos los pasos escritos (empieza la verificación).
    if (generationProgress && generationProgress.step === generationProgress.total) celebrateOwl(1200);
  }, [generationProgress, celebrateOwl]);
  const hadPlan = useRef(false);
  useEffect(() => {
    // Hito: el plan está listo.
    if (generationPlan && !hadPlan.current) celebrateOwl(1200);
    hadPlan.current = !!generationPlan;
  }, [generationPlan, celebrateOwl]);
  const wasGenerating = useRef(false);
  useEffect(() => {
    // Final: la celebración larga (2,5 s) mientras llega la primera vista previa.
    if (wasGenerating.current && !isGenerating) {
      owlCelebrateUntil.current = 0;
      celebrateOwl(2500);
    }
    wasGenerating.current = isGenerating;
  }, [isGenerating, celebrateOwl]);

  // -------------------------------------------------------------------------
  // Clear stale element selection after the AI modifies files — the ordinals a
  // selection depends on may have shifted. Only AI edits clear it; visual/user
  // edits keep the selection (they mutate a known element deterministically).
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (lastChangeSource.current === 'ai') {
      iframeRef.current?.contentWindow?.postMessage({ type: 'clear-selection' }, '*');
      setSelectedElement(prev => (prev ? null : prev));
      // CAMBIO 1 — el buffer visual pendiente se construyó por ordinal contra la
      // fuente ANTERIOR; una regeneración del AI puede haber corrido esos
      // ordinales. Sus reflejos optimistas en el DOM ya los borra el recompile
      // del AI, así que el buffer stale se descarta (guardarlo podría corromper
      // elementos que no eran los editados).
      setPendingEdits(prev => (prev.size > 0 ? new Map() : prev));
    }
  }, [files]);

  // -------------------------------------------------------------------------
  // PR-2 — Visual mode wiring
  // -------------------------------------------------------------------------

  // Push the current edit mode into the iframe picker. Re-sent on an interval so a
  // preview reload (new srcdoc) re-syncs without a race.
  useEffect(() => {
    const send = () =>
      iframeRef.current?.contentWindow?.postMessage({ type: 'set-mode', mode: editMode }, '*');
    send();
    const interval = setInterval(send, 1000);
    return () => clearInterval(interval);
  }, [editMode]);

  // Z5: igual que el modo, reenviado cada segundo para que un iframe recién montado (nuevo srcdoc) tome el estado.
  useEffect(() => {
    const send = () => iframeRef.current?.contentWindow?.postMessage({ type: 'set-pending', show: showPending }, '*');
    send();
    const interval = setInterval(send, 1000);
    return () => clearInterval(interval);
  }, [showPending]);

  // Leaving visual mode drops any selection (and its panel).
  useEffect(() => {
    if (editMode !== 'visual') setSelectedElement(null);
  }, [editMode]);

  // CAMBIO 1 (c) — guarda de salida a nivel de navegador (recarga/cierre de
  // pestaña) cuando hay cambios visuales sin guardar. Las salidas dentro de la
  // app (toggle a Interaction, "Back to Nebu", cambio de página) las cubre
  // guardUnsaved con el diálogo Guardar/Descartar.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (pendingEditsRef.current.size > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  // Bridge (CAMBIO 2): the in-iframe picker posts 'element-selected' with the oid;
  // resolve it to { filePath, ordinal } via the last compile's oidMap. A stale map
  // that can't resolve the file triggers an honest toast + a fresh recompile.
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      const data = event.data;
      if (data?.type === 'element-deselected') {
        setSelectedElement(null);
        return;
      }
      if (data?.type !== 'element-selected') return;

      const p = data.payload ?? {};
      const parsed = typeof p.oid === 'string' ? parseOid(p.oid) : null;
      if (!parsed) {
        setSelectedElement(null);
        return;
      }
      const filePath = oidMapRef.current[parsed.slug];
      if (!filePath) {
        toast.message(t('studio.toast.resync'));
        if (files.size > 0) {
          setIsCompiling(true);
          runExclusive(async () => {
            try {
              const { html, oidMap, verdict } = await compileWithMeta(filesRef.current, projectId ? { projectId } : undefined);
              if (Object.keys(oidMap).length > 0) oidMapRef.current = oidMap;
              if (verdict !== 'server-error') applyPreviewHtml(html);
            } catch (e) {
              console.error('[StudioEngine] resync compile error:', e);
            } finally {
              setIsCompiling(false);
            }
          });
        }
        return;
      }

      setSelectedElement({
        tagName: p.tagName,
        className: p.className,
        dataOid: p.oid,
        filePath,
        ordinal: parsed.ordinal,
        textContent: p.textContent,
        instanceCount: p.instanceCount,
        hasChildElements: p.hasChildElements,
      });
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [files, runExclusive, applyPreviewHtml, projectId]);

  // -------------------------------------------------------------------------
  // Keyboard shortcuts (Ctrl+Z / Ctrl+Y handled by browser native undo in textarea)
  // -------------------------------------------------------------------------
  useEffect(() => {
    const handleKeyDown = (_e: KeyboardEvent) => {
      // Future: wire undo/redo to file history here
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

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

  // Ctrl+Espacio — global, no sólo mientras el chat está montado (antes vivía
  // dentro de ChatInterface, así que sólo funcionaba después de abrir el chat
  // al menos una vez con click). Con el chat cerrado, abre; con el chat ya
  // abierto, alterna el "peek" (esconder typebar/tarjetas sin cerrar).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey && e.code === 'Space')) return;
      e.preventDefault();
      if (isCommandModalOpen) {
        setChatPeeking(v => !v);
      } else {
        handleOpenChat();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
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

  const [visualChecking, setVisualChecking] = useState(false);
  // Revisión visual diferida (O-A, D1-A): si la pestaña estaba oculta cuando
  // terminó la generación, la revisión corre al volver a ella (o al terminar la
  // generación si ya se volvió). Si repara algo: versión en el historial y aviso
  // en el chat. El orquestador la descarta si el código cambió entretanto.
  useEffect(() => {
    if (!projectId || isReadOnly || isGenerating) return;
    let busy = false;
    const run = async () => {
      if (busy || document.visibilityState !== 'visible' || !VisualReview.hasPending(projectId)) return;
      busy = true;
      try {
        const r = await AIOrchestrator.runDeferredVisualReview(projectId, () => filesRef.current, setVisualChecking);
        if (r && r.repaired > 0) {
          await saveSnapshot('ai_action', t('studio.visual.snapshot'));
          const content = tn('studio.visual.repaired', r.repaired);
          setChatHistory((prev) => [...prev, { role: 'assistant', content } as Message].slice(-30));
          persistChatMessage('assistant', content);
        }
      } finally {
        busy = false;
      }
    };
    // Al terminar la generación con la pestaña visible: un respiro para que el
    // estado del Studio tenga las últimas escrituras antes de comparar. Antes,
    // la pendiente guardada con el proyecto (pestaña cerrada, otra computadora).
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void VisualReview.loadPending(projectId).then(() => { if (!cancelled) void run(); });
    }, 1500);
    document.addEventListener('visibilitychange', run);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', run);
    };
  }, [projectId, isReadOnly, isGenerating, saveSnapshot, persistChatMessage, t, tn]);

  // Reintento con backoff tras un veredicto 'infra' del restore (servidor lento /
  // 5xx / red / sesión). compileWithMeta ya agotó SU backoff interno; esto vuelve
  // a intentar el compile completo unas pocas veces por si el servidor se
  // recupera, y refresca el preview cuando lo logra. Consume el MISMO clasificador
  // que el compile inicial: si tras recuperarse el código no compila, pinta el
  // error real; si compila, aplica el preview. El mensaje de chat ya emitido
  // ("el servidor tarda…") no se reescribe — el preview refleja el estado final.
  const retryRestorePreview = useCallback(
    (restoredFiles: Map<string, string>) => {
      const BACKOFFS_MS = [2000, 4000, 8000];
      let settled = false;
      const attempt = (i: number) => {
        if (settled || i >= BACKOFFS_MS.length) return;
        window.setTimeout(() => {
          if (settled) return;
          runExclusive(async () => {
            if (settled) return;
            const result = await compileWithMeta(restoredFiles, projectId ? { projectId } : undefined);
            if (Object.keys(result.oidMap).length > 0) oidMapRef.current = result.oidMap;
            const decision = classifyCompileResult(result);
            if (decision.status === 'ok') {
              settled = true;
              applyPreviewHtml(result.html);
            } else if (decision.status === 'code-error') {
              settled = true;
              setCompiledHtml(result.html); // el servidor se recuperó: error real
            } else {
              attempt(i + 1); // sigue en infra: siguiente backoff
            }
          });
        }, BACKOFFS_MS[i]);
      };
      attempt(0);
    },
    [runExclusive, applyPreviewHtml, projectId],
  );

  // -------------------------------------------------------------------------
  // B1 — sitio importado: el interruptor del servidor, la versión base para «Deshacer» y el retoque por chat.
  // Nada de esto toca el orquestador, el Architect, el Implementer ni el Verifier.
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!isStaticSite || isReadOnly) { setStaticEditOn(false); setStaticChecksOn(false); setStaticTestOn(false); return; }
    let alive = true;
    void platformService.staticEditConfig().then((c) => { if (alive) { setStaticEditOn(c.enabled); setStaticChecksOn(c.checks); } });
    void platformService.staticTestEnabled().then((on) => { if (alive) setStaticTestOn(on); });
    return () => { alive = false; };
  }, [isStaticSite, isReadOnly]);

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
        const message = [t('studio.test.fixMessage'), ...run.report.failed.map((f) => `- ${f}`)].join('\n').slice(0, 1900);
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

  const handleStaticSend = async (message: string, onProgress?: (step: number, total: number, file: string, description?: string, kind?: string) => void, attachments: ProjectAsset[] = []): Promise<{ success: boolean; modifiedFiles: string[]; chatResponse?: string; error?: string; errorReason?: string; closeCard?: CloseCard }> => {
    if (isReadOnly || !projectId) return { success: false, modifiedFiles: [] };
    persistChatMessage('user', message);
    // B2: en un sitio importado solo sirven imágenes; un documento adjunto se contesta aquí, sin llamar al servidor ni cobrar.
    if (attachments.some((a) => a.kind !== 'image')) return { success: true, modifiedFiles: [], chatResponse: t('studio.static.onlyImages') };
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
            (runId) => platformService.staticEdit(projectId, msg, repair ? [] : attachments.filter((a) => !a.reference).map((a) => a.id), diagnostics, previewBridge.current?.currentPage?.() ?? '', runId, repair ? [] : sentTargets, repair ? [] : attachments.filter((a) => a.reference).map((a) => a.id)),
            (runId) => platformService.staticEditProgress(projectId, runId),
            (text, n, kind) => onProgress?.(n, n, 'index.html', text, kind),
          );
          if (r.aiChanged?.length) window.dispatchEvent(new Event('wyrd:site-ai-changed'));   // Ajustes → IA recarga su lista
          if (r.dbChanged?.length || r.accountsEnabled) window.dispatchEvent(new Event('wyrd:site-db-changed'));   // Ajustes → Base de datos → Tablas recarga
          if (r.changed.length > 0) {
            // Se vuelven a leer SOLO los archivos cambiados; el instantáneo se arma con ellos ya puestos (filesRef se pone al renderizar).
            const { data } = await SupabaseService.getInstance().client
              .from('forge_files').select('path, content').eq('project_id', projectId).in('path', r.changed);
            const next = new Map(filesRef.current);
            for (const row of data ?? []) { next.set(row.path, row.content ?? ''); updateLocalFile(row.path, row.content ?? ''); }
            await saveSnapshot('ai_action', truncateLabel(r.summary, 80), next);
            window.dispatchEvent(new CustomEvent('forge:file-saved', { detail: { projectId } }));
          }
          return r;
        };
        const flow = await editWithChecks(message, {
          enabled: staticChecksOn,
          bridge: previewBridge.current,
          edit: applyOne,
          canRepair: async () => (await CreditService.canMakeCall(projectId)).allowed,
          extraDiagnostics: fix?.errors,
          onLint: (phase) => onProgress?.(1, 1, 'index.html', t(phase === 'before' ? 'studio.lint.before' : 'studio.lint.checking'), 'check'),
        });
        // B4: el carril de edición entendió «solo probar»: arranca la prueba (sin tocar archivos).
        if (staticTestOn && flow.result.test) return await runStaticTest(flow.result.test, onProgress, true);
        // Lo que falló, en palabras simples (las pruebas y los errores vienen del navegador: se muestran como texto).
        const what = flow.problems.failed.map((c) => t(`studio.checks.${c.type}` as ForgeKey, { selector: c.selector }))
          .concat(flow.problems.newErrors.slice(0, 2).map((e) => t('studio.checks.error', { error: e.slice(0, 120) })))
          .concat(flow.problems.layout.map((f) => t(`studio.lint.${f.type}` as ForgeKey, { where: t(f.width <= 420 ? 'studio.lint.mobile' : 'studio.lint.desktop'), el: f.text || f.tag }))).join('; ');
        let chatResponse = flow.result.summary;
        if (flow.outcome === 'repaired') chatResponse = `${flow.firstSummary}\n\n${t('studio.checks.fixed', { what })}`;
        if (flow.outcome === 'failing') {
          chatResponse = `${flow.result.summary}\n\n${t('studio.checks.stillBroken', { what })}`;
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
  //  d. Recompilar por el flujo normal (setCompiledHtml limpia el overlay de
  //     error) y esperar el veredicto REAL (runExclusive ahora es awaitable).
  //  e. Mensaje de sistema en el chat (persiste): éxito → confirmación; infra →
  //     "el servidor tarda…" + reintento con backoff; no-compila → error real.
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
      if (isStaticSite) {
        await platformService.staticEditResync(projectId);
        const aiNote = (await platformService.siteAiCount(projectId)) > 0 ? ` ${t('studio.restore.aiNote')}` : '';
        const ok = t('studio.restore.ok', { date: formatSnapshotDate(meta.created_at), label: meta.label ? ` (${meta.label})` : '' }) + aiNote;
        setChatHistory((prev) => [...prev, { role: 'assistant', content: ok } as Message].slice(-30));
        persistChatMessage('assistant', ok);
        return;
      }

      // d. Recompilar y esperar el veredicto REAL. `runExclusive` ya es awaitable,
      //    así que este await NO resuelve hasta que el job termina — el mensaje de
      //    abajo se compone con un veredicto realmente calculado (antes resolvía de
      //    inmediato y el mensaje veía compileError === undefined).
      //
      //    El veredicto se obtiene del ÚNICO clasificador compartido con el compile
      //    normal (classifyCompileResult) — no una reimplementación:
      //      - 'ok'         → éxito.
      //      - 'infra'      → server-error / network-error (timeout / 5xx / vacío /
      //                       red) O un compile-error sin mensaje real (sesión/401).
      //                       La versión SÍ se restauró: JAMÁS declaramos "no
      //                       compila". Mensaje "el servidor tarda…" + reintento.
      //      - 'code-error' → ÚNICO camino de no-compila. Trae el error REAL por
      //                       construcción del clasificador, nunca undefined.
      // Holder mutable (no una `let` local): TS estrecharía una `let` a su
      // literal inicial e ignoraría las reasignaciones dentro del closure para
      // las lecturas de fuera; leer una propiedad usa el tipo declarado.
      const restore: { outcome: 'ok' | 'infra' | 'code-error'; error: string } = {
        outcome: 'infra',
        error: '',
      };
      await runExclusive(async () => {
        setIsCompiling(true);
        try {
          if (restoredFiles.size === 0) { restore.outcome = 'ok'; return; }
          const result = await compileWithMeta(restoredFiles, projectId ? { projectId } : undefined);
          if (Object.keys(result.oidMap).length > 0) oidMapRef.current = result.oidMap;
          const decision = classifyCompileResult(result);
          if (decision.status === 'ok') {
            setCompiledHtml(result.html);
            setHasValidPreview(true);
            restore.outcome = 'ok';
          } else if (decision.status === 'code-error') {
            setCompiledHtml(result.html); // página de error de compilación
            restore.outcome = 'code-error';
            restore.error = decision.error; // real, nunca undefined
          } else {
            // infra: conservar lo escrito, no pintar error (el reintento refresca).
            restore.outcome = 'infra';
          }
        } catch (e) {
          // compileWithMeta no lanza (devuelve veredictos). Un fallo inesperado del
          // cliente es infra, no un fallo del código restaurado: conservamos lo
          // escrito y reintentamos, sin declarar "no compila".
          console.error('[Restore] Compile error:', e);
          restore.outcome = 'infra';
        } finally {
          setIsCompiling(false);
        }
      });

      // Tras un veredicto de infra, reintentar el compile con backoff para
      // refrescar el preview cuando el servidor se recupere.
      if (restore.outcome === 'infra') {
        retryRestorePreview(restoredFiles);
      }

      // e. Mensaje de sistema en el chat (definitivo → se persiste).
      const dateLabel = formatSnapshotDate(meta.created_at);
      const labelSuffix = meta.label ? ` (${meta.label})` : '';
      const systemMessage =
        restore.outcome === 'ok'
          ? t('studio.restore.ok', { date: dateLabel, label: labelSuffix })
          : restore.outcome === 'infra'
            ? t('studio.restore.infra')
            : t('studio.restore.broken', { error: restore.error ?? '', checkpoint: t('studio.snapshot.preRestore') });

      setChatHistory((prev) => [
        ...prev,
        { role: 'assistant', content: systemMessage } as Message,
      ].slice(-30));
      persistChatMessage('assistant', systemMessage);
    },
    [
      isReadOnly,
      isStaticSite,
      projectId,
      saveSnapshot,
      deleteFile,
      updateLocalFile,
      saveFile,
      flushPendingWrites,
      runExclusive,
      retryRestorePreview,
      persistChatMessage,
    ],
  );

  // -------------------------------------------------------------------------
  // Template loader
  // -------------------------------------------------------------------------
  const handleLoadTemplate = async (templateKey: string): Promise<Map<string, string>> => {
    const template = TEMPLATES[templateKey];
    if (!template) return new Map();

    const flatFiles = fileSystemTreeToMap(template);

    console.log([...flatFiles.keys()]);

    for (const [path, content] of flatFiles) {
      updateLocalFile(path, content);
      await saveFile(path, content);
    }

    await saveSnapshot('template_load');

    return flatFiles;
  };

  // -------------------------------------------------------------------------
  // 2b (2026-10-14) — elegir la dirección de arte antes de generar.
  // Proponer (1 llamada al brief) → guardar la espera → el usuario elige →
  // toma atómica (sólo una pestaña genera y cobra) → armar sin volver a llamar
  // a la IA (salvo R-A: brief caído, un reintento con la dirección fija).
  // -------------------------------------------------------------------------
  // Z9 (Samuel): ya no se eligen estilos con miniaturas; la IA escoge siempre: su primera propuesta recomendada (sin recomendadas, la primera).
  const pickDirection = (proposal: DirectionProposal): DirectionOption => {
    const option = proposal.options.find((o) => o.recommended) ?? proposal.options[0];
    if (!option) throw new Error('la propuesta no trae ninguna dirección');
    return option;
  };

  const readPhotos = () => {
    const run = (async () => {
      const map = await readUntaggedPhotos(clientUploadsRef.current, photosPromptRef.current);
      if (map.size === 0) return;
      const next = clientUploadsRef.current.map((u) => (map.has(u.assetId) ? { ...u, reading: map.get(u.assetId)!.reading } : u));
      const hinted = [...map].filter(([, r]) => r.suggestsScreenshot).map(([id]) => id);
      if (hinted.length) setScreenshotHints((prev) => new Set([...prev, ...hinted]));
      handleUploadsChange(next, false);
    })();
    readingRef.current = run;
  };

  function handleUploadsChange(next: ClientUpload[], scheduleRead = true) {
    clientUploadsRef.current = next;
    setClientUploads(next);
    if (persistUploadsTimer.current) window.clearTimeout(persistUploadsTimer.current);
    persistUploadsTimer.current = window.setTimeout(() => {
      if (projectId) void platformService.savePendingUploads(projectId, clientUploadsRef.current);
    }, 500);
    // Lectura de las fotos sin etiqueta: en segundo plano durante la pausa.
    if (scheduleRead) {
      if (readTimer.current) window.clearTimeout(readTimer.current);
      readTimer.current = window.setTimeout(readPhotos, 2500);
    }
  }

  /** La generación espera a las subidas y (máx. 20 s) a la lectura en curso. */
  const waitForPhotos = async () => {
    await new Promise<void>((resolve) => {
      const tick = () => (uploadProgressRef.current.done >= uploadProgressRef.current.total ? resolve() : window.setTimeout(tick, 300));
      tick();
    });
    if (readTimer.current) { window.clearTimeout(readTimer.current); readTimer.current = null; readPhotos(); }
    if (persistUploadsTimer.current && projectId) {
      window.clearTimeout(persistUploadsTimer.current);
      persistUploadsTimer.current = null;
      await platformService.savePendingUploads(projectId, clientUploadsRef.current);
    }
    if (readingRef.current) await Promise.race([readingRef.current, new Promise((r) => window.setTimeout(r, 20000))]);
  };

  const chooseDirectionAndBrief = async (
    prompt: string,
    baseFiles: Map<string, string>,
    hints: DesignHints | undefined,
    existing?: DirectionProposal,
    existingUploads?: ClientUpload[],
    material: ProjectAsset[] = [],
  ): Promise<Map<string, string> | null> => {
    try {
      photosPromptRef.current = prompt;
      const seeded: ClientUpload[] = [...(existingUploads ?? [])];
      // 6D-1: el material de la marca se lee UNA vez ANTES de proponer el diseño, para que la ficha de marca (colores, letras,
      // lema) mande sobre el catálogo. Si un archivo no se puede leer, la generación se detiene y dice cuál (sin su contenido la
      // IA inventaría). La lectura se guarda: la construcción de después la reusa sin cobrar otra vez.
      let proposeHints = hints;
      let readings = new Map<string, string>();
      let unreadableIds: string[] = [];
      if (!existing && material.length > 0) {
        // Z2: la pista del archivo y «solo de inspiración» viajan con la lectura; de ella sale la clase de cada imagen.
        const extras = Object.fromEntries(material.filter((a) => a.kind === 'image').map((a) => [a.id, {
          hint: hints?.material?.hints?.[a.id], inspiration: hints?.material?.choices?.[a.id]?.role === 'inspiration',
        }]));
        // Z8: una imagen que no se puede leer (aun tras el reintento) no detiene la generación; un PDF sí.
        const read = await readAttachments(material, prompt, undefined, projectId ?? undefined, extras, { tolerateImages: true });
        if (!read.ok) throw new BriefFailedError({ kind: 'material', reason: read.failed });
        readings = read.readings;
        unreadableIds = read.unreadable.map((u) => u.id);
        unreadableImagesRef.current = read.unreadable.map((u) => u.name);
        console.log(`[Marca] material leído: ${material.length} archivo(s) · truncados: ${read.truncated.length}`);
        proposeHints = { ...hints, materialNote: read.note, materialTruncated: read.truncated };
      }
      // Z2: las imágenes del paso 2 son fotos del sitio con su papel (el que eligió el dueño o el que dijo el lector). Ya no hay panel de fotos.
      seeded.splice(0, seeded.length, ...(seedMaterialUploads(material, hints?.material?.choices, readings, unreadableIds, seeded) as ClientUpload[]));
      if (material.some((a) => a.kind === 'image')) {
        const count = (r: string) => seeded.filter((u) => u.roles.includes(r as never)).length;
        console.log(`[Papeles] imágenes del paso 2: ${count('logo')} logo · ${count('illustration')} ilustración · ${count('screenshot')} captura · ${seeded.filter((u) => u.roles.length === 0).length} sin papel · ${material.filter((a) => a.kind === 'image').length - seeded.length} solo de inspiración`);
      }
      clientUploadsRef.current = seeded;
      setClientUploads(seeded);
      proposeHints = { ...proposeHints, photos: seeded.map((u) => ({ url: u.url, name: u.name, width: u.width, height: u.height, roles: u.roles })) };
      // E-B: cómo se ven las piezas que el cliente ya diseñó (TONE de cada documento) pesa en el fondo del sitio.
      const docTones = material.filter((a) => a.kind === 'document').map((a) => toneFromReading(readings.get(a.id)));
      if (docTones.length > 0) proposeHints = { ...proposeHints, docTones };
      // E-C: si el material repite el mismo juego de campos 3 o más veces, el molde se detecta con código y Wyrd escribe src/data/<bloque>.ts.
      const repeated = detectRepeatedBlocks(material.filter((a) => a.kind === 'document' && readings.get(a.id)).map((a) => ({ name: a.original_name, text: readings.get(a.id) ?? '' })));
      if (repeated.length > 0) {
        proposeHints = { ...proposeHints, blocks: repeated as never };
        console.log(`[Bloques] molde repetido: ${repeated.map((b) => `${b.name} · ${b.items.length} elementos · ${b.fields.map((f) => f.key).join(', ')} (de ${b.source})`).join(' | ')}`);
      }
      // E-B: si el único logo es el claro (hecho para fondo oscuro) y el sitio saldrá claro, el header va oscuro y la ficha pregunta por el otro.
      if (seeded.some((u) => u.roles.includes('logo' as never) && u.note === DARK_LOGO_NOTE) && !seeded.some((u) => u.roles.includes('logo' as never) && u.note !== DARK_LOGO_NOTE)
        && resolveBaseBackground({ material: `${prompt}\n${proposeHints?.materialNote ?? ''}`, docTones }).base === 'light') {
        proposeHints = { ...proposeHints, lightLogoQuestion: t('sheet.pending.lightLogo') };
      }
      if (!existing) {
        // 6D-2: sin preguntas (o si la llamada falla) se va directo a proponer, como siempre.
        const questions = await DesignBriefService.askQuestions(prompt, proposeHints);
        if (questions.length > 0) {
          const answers = await new Promise<string[]>((resolve) => setQuestionStage({ questions, resolve }));
          setQuestionStage(null);
          const ownerAnswers = answersFor(questions, answers);
          console.log(`[Preguntas] respondidas: ${ownerAnswers.length}`);
          proposeHints = { ...proposeHints, ownerAnswers };
        }
        // 6D-P/P3: la ficha del proyecto («Tu Prompt») entre las preguntas y los estilos. Si la llamada falla, aviso y todo sigue con la descripción.
        setSheetStage({ sheet: null });
        try {
          const refined = await DesignBriefService.refineSheet(prompt, { ...proposeHints, projectName: currentProjectName || undefined, uploads: seeded });
          if (refined) {
            const approved = await new Promise<ClientSheet>((resolve) => setSheetStage({ sheet: refined.sheet, fontNotes: refined.fontNotes, resolve }));
            proposeHints = { ...proposeHints, sheet: approved };
            console.log(`[Ficha] aprobada · pendientes sin llenar: ${approved.pending.length}`);
          } else {
            toast.error(t('sheet.failed'));
          }
        } finally {
          setSheetStage(null);
        }
      }
      const proposal = existing ?? (await DesignBriefService.propose(prompt, { ...proposeHints, projectName: currentProjectName || undefined }));
      if (proposal.briefRecoveredFrom) {
        AIOrchestrator.addNextIntentMark(briefFailedTelemetry(proposal.briefRecoveredFrom, 'recovered'));
      }
      if (!existing && projectId) {
        const saved = await platformService.savePendingGeneration(projectId, { prompt, hints: hints ?? {}, proposal, uploads: clientUploadsRef.current });
        if (!saved) console.warn('[Dirección] no se pudo guardar la espera (¿falta la columna pending_generation?): si se cierra la pestaña no se podrá retomar');
      }
      const option = pickDirection(proposal);
      await waitForPhotos();
      const claim = projectId ? await platformService.claimPendingGeneration(projectId) : 'unavailable';
      if (claim === 'taken') {
        // Ni búho (parecería que genera aquí) ni plantilla: un aviso con su botón.
        console.log('[Dirección] otra pestaña ya eligió: esta no genera');
        setTakenElsewhere(true);
        return null;
      }
      console.log(`[Dirección] elegida ${option.id}${option.recommended ? ' (recomendada)' : ''} · toma: ${claim}`);
      const briefFiles = await DesignBriefService.applyChoice(baseFiles, proposal, option, clientUploadsRef.current);
      const merged = new Map(baseFiles);
      for (const [path, content] of briefFiles) {
        updateLocalFile(path, content);
        await saveFile(path, content);
        merged.set(path, content);
      }
      if (projectId) void platformService.clearPendingGeneration(projectId);
      return merged;
    } catch (e) {
      setQuestionStage(null);
      // 2026-10-16: antes seguía SIN brief (sitio sin DESIGN.md ni dirección, en
      // silencio). Ahora el fallo sube: la primera generación se detiene y el
      // chat ofrece "Empezar de nuevo" con el mismo pedido.
      console.error('[StudioEngine] direction choice failed: no se construye sin brief', e);
      throw e;
    }
  };

  // -------------------------------------------------------------------------
  // Code editor handlers
  // -------------------------------------------------------------------------
  const handleFileSelect = (path: string) => {
    setSelectedFilePath(path);
    setSelectedFileContent(files.get(path) || '');
  };

  const handleCodeEdit = (newContent: string) => {
    setSelectedFileContent(newContent);
  };
  // Archivo editado en Código y sin guardar: "Chat" no se lo lleva por delante.
  useBusy(
    'code',
    panelMode === 'code' && !!selectedFilePath && files.get(selectedFilePath) !== undefined &&
      files.get(selectedFilePath) !== selectedFileContent
  );

  const [isSaving, setIsSaving] = useState(false);

  // K3 (2026-10-17): datos del negocio SIN IA — el formulario de Ajustes y el
  // "Deshacer" del chat escriben site.json (y regeneran site.ts) por el camino
  // normal de guardado; el compile automático actualiza la vista previa.
  const writeSiteData = useCallback(async (data: SiteData) => {
    if (isReadOnly || !projectId) throw new Error(tNow('chat.error.generic'));
    lastChangeSource.current = 'user';
    // K4: producto sin foto propia → foto ilustrativa del grupo aprobado (sin IA).
    const hasCatalog = filesRef.current.has(CATALOG_TS);
    const withPhotos = hasCatalog && data.products?.length ? assignIllustrations(data, filesRef.current.get('DESIGN.md')) : data;
    for (const [path, content] of siteDataFiles(withPhotos)) {
      // Proyectos sin catálogo (anteriores a K4) no lo ganan: sin migración.
      if (path === CATALOG_TS && !hasCatalog) continue;
      if (filesRef.current.get(path) === content) continue;
      updateLocalFile(path, content);
      await saveFile(path, content);
    }
  }, [isReadOnly, projectId, updateLocalFile, saveFile]);

  const saveSiteDataFromForm = useCallback(async (data: SiteData) => {
    const before = parseSiteData(filesRef.current.get(SITE_JSON));
    await writeSiteData(data);
    const { filled, notApplicable } = siteDataChanges(before, data);
    console.log(`[Datos] guardado desde el formulario: ${filled.join(', ') || '—'}` +
      (notApplicable.length ? ` · no aplica: ${notApplicable.join(', ')}` : ''));
  }, [writeSiteData]);

  const saveAndRun = async () => {
    if (!selectedFilePath) return;
    setIsSaving(true);
    try {
      lastChangeSource.current = 'user';
      updateLocalFile(selectedFilePath, selectedFileContent);
      await saveFile(selectedFilePath, selectedFileContent);
      toast.success(t('studio.toast.saved'));
    } finally {
      setIsSaving(false);
    }
  };

  // -------------------------------------------------------------------------
  // Visual editing handlers (PR-2 — deterministic, zero-LLM)
  //
  // CAMBIO 1 — Sesión de edición con Guardar explícito. Flujo:
  //  a. Cada ajuste del panel aplica SOLO al DOM del iframe (optimista, sin
  //     flash) y se acumula en `pendingEdits` (keyed por oid::propiedad, el
  //     último gana). NO toca la fuente ni compila. El texto usa el mismo buffer.
  //  b. "Guardar cambios (N)" aplica TODAS las mutaciones a la fuente
  //     (updateCode secuencial por ordinal, agrupado por archivo), hace UN
  //     saveFile por archivo tocado y UNA sola compilación con manejo de
  //     veredicto (ok/compile-error/server-error/network-error).
  //  d. Descartar re-renderiza el DOM desde el último estado compilado
  //     (remonta el iframe → srcdoc del compiledHtml vigente).
  //  e. El runExclusive (serialización de compiles) queda como red de seguridad
  //     global — la compilación del guardado pasa por él como cualquier otra.
  // -------------------------------------------------------------------------

  // (a) Encolar un ajuste: reflejo optimista en el iframe + registro en el buffer.
  const stageVisualEdit = useCallback(
    (updates: { className?: string; textContent?: string }, options?: { classNameMode?: 'replace' | 'merge' }) => {
      const el = selectedElement;
      if (!el || !el.filePath || typeof el.ordinal !== 'number' || !el.dataOid) {
        toast.error(t('studio.toast.unsafeEdit'));
        return;
      }
      const { dataOid, filePath, ordinal, tagName } = el;

      // Reflejo optimista en el iframe — TODAS las instancias del oid.
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'apply-visual-edit', oid: dataOid, className: updates.className, text: updates.textContent },
        '*',
      );

      // Registro en el buffer (último gana por oid::propiedad).
      setPendingEdits(prev => {
        const next = new Map(prev);
        if (updates.className !== undefined) {
          next.set(`${dataOid}::className`, {
            oid: dataOid, filePath, ordinal, tagName,
            property: 'className', value: updates.className,
            classNameMode: options?.classNameMode ?? 'replace',
          });
        }
        if (updates.textContent !== undefined) {
          next.set(`${dataOid}::text`, {
            oid: dataOid, filePath, ordinal, tagName,
            property: 'text', value: updates.textContent,
          });
        }
        return next;
      });

      // Mantener el panel sincronizado con lo que muestra el DOM.
      if (updates.className !== undefined) {
        setSelectedElement(prev => (prev ? { ...prev, className: updates.className } : null));
      }
      if (updates.textContent !== undefined) {
        setSelectedElement(prev => (prev ? { ...prev, textContent: updates.textContent } : null));
      }
    },
    [selectedElement],
  );

  // (b) Guardar: aplicar todo el buffer a la fuente y compilar UNA vez.
  const saveVisualChanges = useCallback(async (): Promise<void> => {
    const edits = Array.from(pendingEditsRef.current.values());
    if (edits.length === 0) return;

    // Agrupar por archivo tocado.
    const byFile = new Map<string, PendingVisualEdit[]>();
    for (const e of edits) {
      const list = byFile.get(e.filePath);
      if (list) list.push(e);
      else byFile.set(e.filePath, [e]);
    }

    lastChangeSource.current = 'visual';
    // `baseline` = contenido PREVIO al guardado por archivo (para revertir si
    // compile-error). `finalFiles` = mapa completo con las mutaciones aplicadas,
    // construido explícitamente para no depender de un filesRef aún sin re-render.
    const baseline = new Map<string, string>();
    const finalFiles = new Map(filesRef.current);
    const touchedFiles: string[] = [];
    let anyNotFound = false;

    for (const [filePath, fileEdits] of byFile) {
      const original = filesRef.current.get(filePath);
      if (original === undefined) { anyNotFound = true; continue; }
      baseline.set(filePath, original);

      let code = original;
      for (const e of fileEdits) {
        const target: TargetElement = { tagName: e.tagName, ordinal: e.ordinal, filePath, dataOid: e.oid };
        const updates = e.property === 'className'
          ? { className: e.value }
          : { textContent: e.value };
        const opts = e.property === 'className' ? { classNameMode: e.classNameMode } : undefined;
        let notFound = false;
        code = updateCode(code, target, updates, opts, () => { notFound = true; });
        if (notFound) anyNotFound = true;
      }

      finalFiles.set(filePath, code);
      updateLocalFile(filePath, code);
      await saveFile(filePath, code); // UN saveFile por archivo tocado.
      touchedFiles.push(filePath);
    }

    // La fuente ya carga los cambios: vaciar el buffer.
    setPendingEdits(new Map());

    if (anyNotFound) {
      toast.error(t('studio.toast.someNotFound'));
    }

    // (b) UNA sola compilación, por la red de seguridad global (runExclusive).
    runExclusive(async () => {
      setIsCompiling(true);
      try {
        const result = await compileWithMeta(finalFiles, {
          onServerRetry: () => toast.message(t('studio.toast.serverBusy')),
          ...(projectId ? { projectId } : null),
        });
        const { html, oidMap, verdict } = result;
        if (Object.keys(oidMap).length > 0) oidMapRef.current = oidMap;

        // MISMO clasificador que el restore (classifyCompileResult) — una sola
        // taxonomía para todo el que consume un compile.
        const decision = classifyCompileResult(result);

        if (decision.status === 'ok') {
          applyPreviewHtml(html);
          toast.success(t('studio.toast.changesSaved', { files: tn('studio.files', touchedFiles.length) }));
          // CAMBIO 2 — cierre exitoso de una sesión de guardado del modo Visual:
          // capturar snapshot por el mismo embudo que el resto de la cobertura,
          // con un label determinista derivado de lo que tocó el buffer.
          if (touchedFiles.length > 0) {
            const resumen = summarizeVisualEdits(touchedFiles, byFile);
            void saveSnapshot('manual_save', t('studio.snapshot.visualEdit', { summary: resumen }));
          }
          return;
        }
        if (decision.status === 'infra') {
          // server-error / red / sesión: NO revertir (la edición AST es
          // sintácticamente segura por construcción). Un compile-error SIN mensaje
          // real (sesión/401) ya NO revierte el cambio del usuario — cae aquí.
          if (verdict === 'network-error') {
            applyPreviewHtml(html); // flujo de red existente (página con reintento).
          } else {
            toast.message(t('studio.toast.savedOffline'));
          }
          return;
        }

        // decision.status === 'code-error': el cambio rompió la compilación →
        // revertir al baseline.
        toast.error(t('studio.toast.reverted'));
        const reverted = new Map(finalFiles);
        for (const [path, original] of baseline) {
          updateLocalFile(path, original);
          void saveFile(path, original);
          reverted.set(path, original);
        }
        const revertRes = await compileWithMeta(reverted, projectId ? { projectId } : undefined);
        applyPreviewHtml(revertRes.html);
      } catch (e) {
        console.error('[StudioEngine] visual save compile error:', e);
      } finally {
        setIsCompiling(false);
      }
    });
  }, [runExclusive, applyPreviewHtml, updateLocalFile, saveFile, saveSnapshot, projectId]);

  // C2: el diseño del sitio importado se reemplazó (o se restauró) en Ajustes → Diseño. Se vuelven a leer los archivos, el marco se recarga
  // y Wyrd lo cuenta en el chat; con conexiones perdidas deja el botón «Reconectar» (escribe el mensaje en la caja, no lo envía).
  const handleDesignChanged = useCallback(async (c: DesignChange) => {
    if (!projectId) return;
    await loadFromSupabase(projectId);
    window.dispatchEvent(new CustomEvent('forge:file-saved', { detail: { projectId } }));
    window.dispatchEvent(new Event('wyrd:site-db-changed'));
    const reconnect = c.kind === 'replaced' ? reconnectText(c.report) : '';
    const content = c.kind === 'restored'
      ? t('design.chat.restored')
      : t('design.chat.done') + (reconnect ? `\n\n${t('design.chat.reconnect', { list: c.report.lost.map((l) => l.label).join('; ') })}` : '');
    setChatHistory((prev) => [...prev, { role: 'assistant', content, ...(reconnect ? { reconnect } : {}) } as Message].slice(-30));
    persistChatMessage('assistant', content);
  }, [projectId, loadFromSupabase, t, persistChatMessage]);

  // (d) Descartar: soltar el buffer y re-renderizar el DOM desde el último
  // estado compilado (remonta el iframe → srcdoc del compiledHtml vigente).
  const discardVisualChanges = useCallback(() => {
    setPendingEdits(new Map());
    setSelectedElement(null);
    setPreviewReloadNonce(n => n + 1);
  }, []);

  // (c) Guarda de salida: si hay cambios sin guardar, interponer el diálogo
  // Guardar / Descartar antes de ejecutar `proceed`; si no, seguir directo.
  const guardUnsaved = useCallback((proceed: () => void) => {
    if (pendingEditsRef.current.size > 0) {
      setPendingNavAction({ proceed });
    } else {
      proceed();
    }
  }, []);

  const handleApplyClassName = useCallback(
    (newClassName: string) => stageVisualEdit({ className: newClassName }, { classNameMode: 'replace' }),
    [stageVisualEdit],
  );

  const handleApplyText = useCallback(
    (newText: string) => stageVisualEdit({ textContent: newText }),
    [stageVisualEdit],
  );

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

  /**
   * Callback que el orquestador awaita para parar el plan. Devuelve una Promise
   * y deja su resolver en `pendingPlanDecision`, que es lo que hace aparecer los
   * botones en el chat.
   *
   * LA ENTRADA ES SU PROPIA IDENTIDAD. Tanto el click como el abort limpian el
   * estado con una comparación contra `entry`, de modo que un cierre tardío de
   * un run viejo no pueda borrar el gate de un run nuevo.
   *
   * EL ABORT NO PUEDE QUEDARSE FUERA. Si el usuario cancela con la pregunta en
   * pantalla, nadie va a pulsar ya ninguno de los dos botones: sin este listener
   * la Promise quedaría colgada y el run congelado para siempre, con el overlay
   * de generación puesto. Resolvemos 'rejected' —el orquestador mira
   * `signal.aborted` ANTES que la decisión, así que el turno cierra por su
   * camino de cancelación de siempre, no por el de rechazo.
   */
  const requestPlanDecision = useCallback(
    (steps: ChatPlanStep[], signal: AbortSignal): Promise<PlanDecision> =>
      new Promise<PlanDecision>(resolve => {
        // Cancelado antes de llegar aquí: no se pregunta lo que ya no se va a
        // ejecutar, y sobre todo no se pinta un gate que nadie va a resolver.
        if (signal.aborted) {
          resolve('rejected');
          return;
        }

        const entry: PendingPlanDecision = {
          steps,
          resolve: (decision: PlanDecision) => {
            signal.removeEventListener('abort', onAbort);
            setPendingPlanDecision(prev => (prev === entry ? null : prev));
            // Resolver dos veces una Promise es un no-op, así que un doble click
            // o un abort que llega justo tras el click no necesitan más guardas.
            resolve(decision);
          },
        };
        function onAbort() {
          entry.resolve('rejected');
        }

        signal.addEventListener('abort', onAbort, { once: true });
        setPendingPlanDecision(entry);
      }),
    []
  );

  const handleApprovePlan = useCallback(() => {
    pendingPlanDecisionRef.current?.resolve('approved');
  }, []);

  const handleRejectPlan = useCallback(() => {
    pendingPlanDecisionRef.current?.resolve('rejected');
  }, []);

  // "Revisar" (2026-10-08): el usuario editó el plan; el orquestador vuelve a
  // planear con su versión y construye directo (R1).
  const handleEditPlan = useCallback((text: string) => {
    pendingPlanDecisionRef.current?.resolve({ kind: 'edited', text });
  }, []);

  // -------------------------------------------------------------------------
  // AI chat handler
  // -------------------------------------------------------------------------
  const handleSendMessage = async (
    message: string,
    onProgress?: (step: number, total: number, file: string, description?: string) => void,
    onRetry?: (attempt: number, error: string) => void,
    // CIRUGÍA B2 — el plan final del Architect, ya recortado y validado, camino
    // del chat: misma forma inline que planSteps (B1), sin acoplar la página al
    // BuildStep del Architect. Va en 4ª posición porque es la que le corresponde
    // en la prop onSendMessage de ChatInterface; filesOverride pasa a la 5ª.
    onPlanReady?: (steps: { order: number; description: string; file_path: string; action: 'create' | 'modify' | 'delete' }[]) => void,
    filesOverride?: Map<string, string>,
    // CIRUGÍA B3 — ¿puede alguien contestar al gate del plan en este camino?
    //
    // Default `true` porque el caso normal es el chat: hay pantalla, hay
    // botones y hay quien los pulse. Sólo la generación inicial pasa `false`, y
    // lo hace en su propio call site en vez de deducirse aquí de algún estado —
    // quién puede contestar lo sabe quien llama, no esta función.
    //
    // En `false`, `onPlanDecision` ni siquiera se construye: al orquestador le
    // viaja `undefined` y no hay gate, jamás. Ésa es la garantía por
    // construcción que sella el acta de #290, y se expresa aquí como lo que es,
    // un argumento, y no como una condición que pueda cambiar sola.
    allowPlanGate: boolean = true,
    // Bloque 3 (2026-10-07): fotos/PDFs adjuntos en el chat, ya subidos.
    attachments: ProjectAsset[] = [],
    // Etapas para la tarjeta de progreso (2026-10-08, P2).
    onPhase?: PhaseCallback
  ): Promise<{ success: boolean; modifiedFiles: string[]; removedFiles?: string[]; error?: string; errorReason?: string; warning?: string; chatResponse?: string; suggestedAction?: string; planSteps?: { order: number; description: string; file_path: string; action: 'create' | 'modify' | 'delete' }[]; cancelled?: boolean; typeErrors?: TypeIssue[]; offer?: { text: string; action: string; label: string; typed?: boolean }; siteSaved?: SavedFact[]; notice?: string; questions?: Message['questions']; warningKind?: Message['warningKind'] }> => {
    if (isReadOnly) return { success: false, modifiedFiles: [] };

    // Persistencia del mensaje del usuario: embudo común de TODOS los envíos.
    // El input del chat, el mensaje inyectado y el initialPrompt (que entra por
    // aquí directamente, sin pasar por ChatInterface) confluyen en esta función,
    // así que persistir aquí garantiza que el PRIMER prompt del proyecto quede en
    // el historial. project_id (projectId) y user_id (resuelto dentro de
    // persistMessage vía auth.getUser) están disponibles en este punto: el flujo
    // del initialPrompt corre post-auth y post-carga del proyecto. Fire-and-forget
    // como el resto — persistChatMessage ya suprime modo lectura y falta de
    // projectId, y el servicio traga sus propios errores.
    //
    // Rediseño del modal de chat (2026-09-20) — el chip "automático"/"plan" del
    // historial (Bloque 4) no tiene columna en forge_chat_messages (sesión
    // sólo-UI, sin cambios de schema): va escondido en el contenido, mismo
    // truco que ddlProposedMark. Turnos de antes de este cambio no traen marca
    // y el historial simplemente no les pinta chip.
    const modeAtSend = sendModeRef.current;
    persistChatMessage('user', appendModeMark(message, modeAtSend));

    setIsGenerating(true);
    setGenerationProgress(null);
    setGenerationPlan(null);
    // Label del snapshot: la PRIMERA generación de un proyecto (aún sin build
    // propio) se marca como "Proyecto creado"; el resto de intents (plan/simple/
    // fixes) llevan el prompt del usuario. Capturamos el flag antes de cualquier
    // await para que el compile exitoso que pone hasBuiltProject=true no lo mueva.
    const isInitialGeneration = !hasBuiltProject;
    // CAMBIO 4 — una nueva generación supersede cualquier overlay de cancelación
    // previo: el overlay "Generando…" toma el relevo y, si esta corrida completa,
    // el estado cancelado no debe reaparecer.
    setCancelledInfo(null);

    // CAMBIO 2 — un AbortController nuevo por run; su signal se propaga a todo el
    // pipeline. El botón Cancelar del chat lo aborta.
    const abortController = new AbortController();
    abortControllerRef.current = abortController;
    setIsCancelling(false);

    // CIRUGÍA (cobro dentro del pipeline servido): abrir un intent correlaciona
    // todas las llamadas /api/chat-forge de esta acción bajo un mismo id, para
    // que el server acumule y cobre server-side. El cierre (finally) es sólo un
    // acelerador del refresco de saldo; el server cobra igual vía su sweep aunque
    // no lleguemos a cerrarlo.
    platformService.beginIntent({ projectId });
    try {
      lastChangeSource.current = 'ai';
      const activeFiles = filesOverride ?? files;
      // Cola de preguntas: las abiertas del último mensaje de Wyrd (el pipeline lee a cuál contestó).
      const lastWyrd = [...chatHistoryRef.current].reverse().find((m) => m.role === 'assistant');
      AIOrchestrator.setOpenQuestions(lastWyrd?.questions);
      const result = await AIOrchestrator.parseUserCommand(
        message,
        activeFiles,
        selectedElement,
        projectId,
        (step, total, file, description) => {
          // CAMBIO 2: alimenta la línea secundaria del overlay de generación.
          setGenerationProgress({ step, total, file });
          setGenerationPlan(plan => advanceGenerationPlan(plan, file,
            planStepText({ order: step, description: description ?? '', file_path: file, action: 'create' })));
          // CAMBIO 4 (progreso honesto): propaga la description real del step al
          // chat, que la muestra truncada en vez del "creating" genérico.
          onProgress?.(step, total, file, description);
        },
        (attempt, errorMsg) => {
          onRetry?.(attempt, errorMsg);
        },
        // CIRUGÍA B2 — plan visible en vivo: el orchestrator anuncia el plan
        // definitivo antes de ejecutarlo y el chat pinta sus líneas de golpe.
        // También alimenta la lista de la pantalla de la primera generación.
        (steps) => {
          const ordered = [...steps].sort((a, b) => a.order - b.order);
          setGenerationPlan({
            lines: ordered.map(planStepText),
            files: ordered.map(step => step.file_path),
            current: 0,
          });
          onPlanReady?.(steps);
        },
        // Aislamiento del contexto del modelo: el display history puede crecer
        // a 30 mensajes enriquecidos, pero el pipeline de AI sigue recibiendo el
        // mismo volumen de antes (últimos 10) y en la firma pelada {role,
        // content} que consume el orchestrator. Display history y model context
        // son cosas distintas: subir el cap de display no debe multiplicar tokens.
        chatHistory.slice(-10).map(({ role, content }) => ({ role, content })),
        abortController.signal,
        // CIRUGÍA B3 — los dos parámetros del gate, al final y en este orden
        // (después de `signal`), que es donde los dejó #290 para no desplazar
        // ningún argumento posicional existente.
        allowPlanGate
          ? steps => requestPlanDecision(steps, abortController.signal)
          : undefined,
        modeAtSend === 'plan',
        // La migración pendiente se busca en el historial completo (el mismo
        // que usa el modal), no en los 10 mensajes que recibe el modelo.
        findExecutableProposal(chatHistory)?.paths ?? null,
        unappliedMigrationPaths(chatHistory),
        attachments,
        modeAtSend === 'chat',
        (phase, detail) => {
          // La pantalla de la primera generación sólo muestra el paso en curso: las revisiones del final
          // (que pueden tardar minutos) son pasos propios, no un último archivo congelado.
          if (phase === 'checking' || phase === 'polishing') {
            setGenerationPlan(plan => appendGenerationStage(plan, `stage:${phase}`,
              t(phase === 'checking' ? 'chat.progress.checking' : 'chat.progress.polishing')));
          }
          onPhase?.(phase, detail);
        }
      );
      // F2-A (2026-10-16): la construcción no compiló. Lo generado queda como una
      // versión borrador en el historial (sin aplicar): se puede restaurar y pedir
      // que se corrija, en vez de generar todo otra vez.
      let draftNote = '';
      if (result.outcome === 'failed' && result.draftFiles && result.draftFiles.size > 0) {
        await saveSnapshot('ai_action', t('studio.snapshot.draft', { prompt: truncateLabel(message, 60) }), result.draftFiles);
        draftNote = ' ' + t('studio.draft.saved');
      }
      if (result.modifiedFiles.length > 0) {
        const promptLabel = truncateLabel(message, 80);
        const snapshotLabel = isInitialGeneration
          ? t('studio.snapshot.created', { prompt: promptLabel })
          : promptLabel;
        await saveSnapshot('ai_action', snapshotLabel);
      }

      const cancelled = result.outcome === 'cancelled';
      // Cancelado cuenta como no-fallo: se preservó lo completado y el mensaje
      // honesto viaja en chatResponse.
      const success = result.outcome !== 'failed';
      // CAMBIO 2/4: una cancelación NO es una construcción completa. No marcamos
      // awaitingFirstBuildCompile (que bajaría el overlay de generación y dejaría
      // que el compile del template a medias marcara hasBuiltProject=true,
      // ocultando el estado engañoso). Sólo una corrida no cancelada lo hace.
      if (success && !cancelled && result.modifiedFiles.length > 0 && !hasBuiltProject) {
        setAwaitingFirstBuildCompile(true);
      }
      if (cancelled) {
        // CAMBIO 4 — sostener el overlay honesto post-cancelación.
        setCancelledInfo({ count: result.modifiedFiles.length });
      }

      return {
        success,
        modifiedFiles: result.modifiedFiles,
        removedFiles: result.removedFiles ?? [],
        error: result.error ? result.error + draftNote : result.error,
        errorReason: result.errorReason,
        warning: result.warning,
        warningKind: result.warningKind,
        chatResponse: result.chatResponse,
        suggestedAction: result.suggestedAction,
        // Bucket 6 — errores de tipos que quedaron (no publicable todavía).
        typeErrors: result.typeErrors,
        // Candado de infraestructura (2026-10-16): la pregunta del final.
        offer: result.offer,
        // K3: datos del negocio guardados desde este mensaje (con Deshacer).
        siteSaved: result.siteSaved,
        notice: result.notice,
        questions: result.questions,
        // CIRUGÍA B1 — el plan que el Implementer ejecutó ya viajaba en
        // OrchestratorResult.steps y moría aquí. Se cablea al chat para que el
        // mensaje del asistente pueda mostrarlo; es informativo y efímero (no se
        // persiste), igual que suggestedAction.
        planSteps: result.steps,
        // Rediseño del modal de chat (2026-09-20) — `outcome` ya se calculaba
        // aquí (`cancelled` arriba) y antes se descartaba al devolver; el chat
        // lo necesita para pintar la tarjeta CANCELADO (3.5) en vez de tratar
        // la cancelación como un éxito normal.
        cancelled,
      };
    } catch (error) {
      // CAMBIO 2 — última red de seguridad de la ruta de cancelación: una
      // cancelación que se propagó como throw (p. ej. abortada durante la
      // clasificación/planificación, antes de que ningún lane la capturara) NO
      // debe cerrar por la ruta de fallo ("Failed after 3 retries"). La tratamos
      // como cancelación honesta: en ese punto no se persistió ningún archivo.
      if (isAbortError(error) || abortController.signal.aborted) {
        setCancelledInfo({ count: 0 });
        return {
          success: true,
          modifiedFiles: [],
          chatResponse: tn('studio.cancelled.chat', 0),
          cancelled: true,
        };
      }
      console.error('[StudioEngine] Error processing message:', error);
      return { success: false, modifiedFiles: [] };
    } finally {
      // Cerrar el intent: cobra server-side lo acumulado (incluye runs
      // cancelados — trabajo servido es trabajo cobrado) y refresca el saldo.
      // Best-effort; el sweep del server cubre cualquier fallo aquí.
      void platformService.closeIntent();
      setIsGenerating(false);
      setGenerationProgress(null);
      // Mientras llega el primer compile, el plan se ve completo (todo con ✓).
      setGenerationPlan(plan => plan && { ...plan, current: plan.lines.length });
      // CAMBIO 2 — cierre del run: soltamos el controller y rehabilitamos el botón.
      abortControllerRef.current = null;
      setIsCancelling(false);
    }
  };

  // CAMBIO 2 — cancelar la generación en curso. Un solo click (sin modal); el
  // botón se deshabilita durante el cierre para evitar dobles cancelaciones. El
  // AbortController aborta todas las llamadas fetch del run; el orchestrator
  // conserva lo completado y devuelve el mensaje honesto.
  // "Arreglar ahora" (Publicar) y "Arreglar" (Seguridad): el mismo pipeline que
  // un mensaje del chat (Verifier, guards, contrato de reparación no
  // destructivo), sin gate de aprobación — no hay chat abierto donde darla. El
  // progreso va a la pestaña; el resultado, al historial, CON la marca de
  // propuesta si escribió migraciones (S2 2026-10-01: así se pueden aplicar
  // desde la pestaña de Seguridad).
  const runSettingsFix = async (
    prompt: string,
    onProgress: (p: { step: number; total: number; summary?: string }) => void
  ): Promise<{ success: boolean; changed: number }> => {
    const summaries = new Map<string, string>();
    const result = await handleSendMessage(
      prompt,
      (step, total, file, description) =>
        onProgress({ step, total, summary: summaries.get(file) ?? description }),
      undefined,
      (steps) => {
        for (const s of steps as { file_path: string; summary?: string; description: string }[]) {
          summaries.set(s.file_path, s.summary || s.description);
        }
      },
      undefined,
      false
    );
    const ok = result.success && !result.cancelled;
    const changed = ok ? result.modifiedFiles.length : 0;
    const text = changed > 0
      ? doneChangedMessage(result.modifiedFiles, result.planSteps, tn, t)
      : result.chatResponse ?? t(ok ? 'chat.done.none' : 'chat.error.generic');
    const mark = ok
      ? ddlProposedMark(nextProposalPaths(
          findExecutableProposal(chatHistoryRef.current),
          result.modifiedFiles,
          result.removedFiles ?? []
        ))
      : '';
    const content = `${text}${mark}`;
    setChatHistory(prev => [...prev, { role: 'assistant', content } as Message].slice(-30));
    persistChatMessage('assistant', content);
    return { success: ok, changed };
  };

  const handleCancelGeneration = useCallback(() => {
    const controller = abortControllerRef.current;
    if (!controller || controller.signal.aborted) return;
    setIsCancelling(true);
    controller.abort();
  }, []);

  // «Detener» una prueba en marcha: el siguiente paso pide el reporte con lo que haya. Fuera de una prueba cancela la generación.
  const handleCancelAny = useCallback(() => {
    if (staticTestRunning.current) { staticTestStop.current = true; setTestNarration((cur) => (cur ? { ...cur, stopping: true } : cur)); return; }
    handleCancelGeneration();
  }, [handleCancelGeneration]);

  // -------------------------------------------------------------------------
  // Download project as ZIP
  // -------------------------------------------------------------------------
  const downloadProject = async () => {
    // Flush any in-flight local writes so the zip reflects the freshest client
    // state (forge_files / the in-memory filesObj), then package every project
    // file preserving its real folder structure (src/…, public/…, package.json,
    // index.html, DESIGN.md). Client-side only — no server call, no LLM.
    await flushPendingWrites();
    const zip = new JSZip();
    for (const [path, content] of files) {
      zip.file(path, content);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const slug =
      (currentProjectName || 'project')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'project';
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = `${slug}.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(objectUrl);
  };

  // -------------------------------------------------------------------------
  // Derived state
  // -------------------------------------------------------------------------
  const fileTree = mapToFileSystemTree(files); // for legacy components (SettingsModal, HistoryDrawer)
  const hasPreview = hasValidPreview;
  // CAMBIO 1 — número de cambios visuales pendientes de guardar (oid::propiedad).
  const pendingCount = pendingEdits.size;

  // CAMBIO 3 (pasajero) — overlay sin flash. Antes el overlay solo aparecía
  // cuando isGenerating pasaba a true, dejando una ventana de 1-2s donde el
  // iframe pintaba el scaffold crudo. Ahora, si el proyecto llegó con un
  // initialPrompt pendiente de disparar, el overlay se muestra DESDE EL MONTAJE
  // (awaitingInitialGeneration) y cae con el primer compile, como hoy.
  //
  // Overlay de generación. Solo en la PRIMERA construcción (sin bundle propio
  // todavía): mientras la generación corre, esperamos su primer compile, o hay
  // una generación inicial pendiente de arrancar.
  const showGeneratingOverlay =
    !hasBuiltProject && (isGenerating || awaitingFirstBuildCompile || awaitingInitialGeneration);

  // CAMBIO 4 — overlay honesto post-cancelación. Sólo cuando hay un cierre
  // cancelado registrado, no hay build completo todavía (hasBuiltProject=false)
  // y no está corriendo una generación (el overlay "Generando…" tiene prioridad).
  // Cae solo cuando hasBuiltProject pasa a true con el primer compile de una
  // generación posterior.
  // Barato (historial de 30 mensajes): sin memo, para no añadir un hook aquí.
  const pendingProposal = findExecutableProposal(chatHistory);

  const showCancelledOverlay =
    !!cancelledInfo && !hasBuiltProject && !showGeneratingOverlay;

  // CAMBIO 4 — prompt de "Completar proyecto": viaja por el flujo normal del chat.
  const COMPLETE_PROJECT_PROMPT = t('studio.completePrompt');
  const handleCompleteProject = useCallback(() => {
    setIsCommandModalOpen(true);
    setPendingChatSend(COMPLETE_PROJECT_PROMPT);
  }, [COMPLETE_PROJECT_PROMPT]);

  // -------------------------------------------------------------------------
  // Ruta activa del preview — consumida por PageDropdown (navbar nuevo,
  // src/components/studio/PreviewNavbar.tsx), antes por NavigatePanel.
  // -------------------------------------------------------------------------
  const [activeRoute, setActiveRoute] = useState<string>('/');

  // Sincronización inversa (preview → panel): el NavigationBridge del preview
  // emite 'route-changed' en cada cambio de ruta interno (Links del router,
  // redirecciones como el "Return to Home" del 404) y en el mount inicial. Así
  // el activeRoute del panel refleja la navegación que ocurre dentro del iframe.
  // Mismo patrón/cleanup que los listeners de mensajes existentes (PreviewOverlay).
  useEffect(() => {
    const handleRouteChanged = (event: MessageEvent) => {
      if (event.data?.type === 'route-changed' && typeof event.data.path === 'string') {
        // Normalizar: la ruta index del router ('/') es la misma que el panel.
        const path = event.data.path === '' ? '/' : event.data.path;
        setActiveRoute(path);
      }
    };
    window.addEventListener('message', handleRouteChanged);
    return () => window.removeEventListener('message', handleRouteChanged);
  }, []);

  // -------------------------------------------------------------------------
  // CAMBIO 1 (c/d) — errores de runtime del preview → mensaje honesto en el chat
  //
  // El PREVIEW_CLIENT_SCRIPT (window.onerror/unhandledrejection) y el
  // ErrorBoundary del preview emiten { type: 'preview-runtime-error', ... } con
  // el stack REAL. Aquí se traduce a un mensaje de sistema en el chat con la
  // acción "Corregir con AI": un prompt prellenado con el error y stack reales.
  // NO se auto-dispara el fix — el usuario decide (misma filosofía de
  // consentimiento que el fix del initialPrompt). La fila en forge_intent_log
  // solo se crea si el usuario dispara el fix, porque el stack viaja dentro del
  // user_prompt y es el pipeline quien registra el intent al procesarlo.
  useEffect(() => {
    const handleRuntimeError = (event: MessageEvent) => {
      if (event.data?.type !== 'preview-runtime-error') return;
      const { message, filename, lineno, componentName, componentStack, stack, source } = event.data;
      const where = componentName || filename || t('studio.runtime.thePreview');
      // CAMBIO 1d — cuando el error llega de la evaluación top-level del módulo
      // (antes de que React monte), el código falló al CARGAR: el mensaje del
      // chat lo dice así en vez de nombrar un componente inexistente. El prompt
      // del fix dirigido funciona igual con ambos (stack + archivo).
      const isModuleEval = source === 'module-evaluation';

      // Dedup por carga: un mismo error de render llega por DOS vías (el
      // ErrorBoundary y window.onerror), con prefijos distintos ("Uncaught ",
      // "Unhandled promise rejection: "). Normalizamos el mensaje para colapsar
      // ambas en una sola entrada de chat por carga del preview.
      const signature = String(message ?? '')
        .replace(/^Uncaught\s+/i, '')
        .replace(/^Unhandled promise rejection:\s*/i, '')
        .trim();
      if (reportedRuntimeErrors.current.has(signature)) return;
      reportedRuntimeErrors.current.add(signature);

      // CAMBIO 1 — fix dirigido con contexto automático. El prompt se enriquece
      // con el archivo implicado (resuelto vía component_registry / fallback por
      // nombre) + sus imports directos e instrucción de fix mínimo. La
      // construcción es async (lee la project memory); si no resuelve el archivo,
      // el helper degrada solo a error+stack. El mensaje del chat se añade dentro
      // del async para llevar ya el prompt final.
      const errorInfo = { message, filename, lineno, componentName, componentStack, stack };
      void (async () => {
        let memory = null;
        try {
          memory = projectId ? await ProjectMemoryService.get(projectId) : null;
        } catch {
          // memory no disponible → el helper degrada al comportamiento actual.
        }
        const fixPrompt = AIOrchestrator.buildRuntimeErrorFixPrompt(
          errorInfo,
          filesRef.current,
          memory
        );

        const runtimeErrorContent = (isModuleEval
          ? `⚠ ${t('studio.runtime.loadFailed', { message: message ?? t('studio.runtime.unknown') })}`
          : `⚠ ${t('studio.runtime.error', { message: message ?? t('studio.runtime.unknown'), where })}`)
          + ` ${t('studio.runtime.askFix')}`;
        // Sin botón "Corregir con IA" (2026-10-18, Samuel): la pregunta abierta del
        // mensaje; un "sí" escrito manda el pedido con el error y su contexto.
        setChatHistory(prev => [
          ...prev,
          {
            role: 'assistant',
            content: runtimeErrorContent,
            offer: { text: runtimeErrorContent, action: fixPrompt, label: '', typed: true },
          } as Message,
        ].slice(-30));
        // Mensaje de sistema visible (error de runtime) → definitivo, se persiste
        // (con su pregunta: tras recargar, el "sí" la sigue contestando).
        persistChatMessage('assistant', runtimeErrorContent, { offer: { text: runtimeErrorContent, action: fixPrompt, label: '', typed: true } });
      })();
    };
    window.addEventListener('message', handleRuntimeError);
    return () => window.removeEventListener('message', handleRuntimeError);
  }, [projectId]);

  // Cada nueva carga del preview (nuevo srcdoc) reinicia el dedup de errores de
  // runtime del lado del Studio, en línea con el dedup por-carga del iframe.
  useEffect(() => {
    reportedRuntimeErrors.current = new Set();
  }, [compiledHtml]);

  // -------------------------------------------------------------------------
  // CAMBIO 3 — reintento manual del compile ante un error de RED del cliente.
  // La página de error de red del preview emite { type: 'preview-retry-compile' }
  // al pulsar "Reintentar"; aquí se recompila con los archivos actuales.
  // -------------------------------------------------------------------------
  useEffect(() => {
    const handleRetryCompile = (event: MessageEvent) => {
      if (event.data?.type !== 'preview-retry-compile') return;
      if (files.size === 0) return;
      setIsCompiling(true);
      runExclusive(async () => {
        try {
          const { html, oidMap, verdict } = await compileWithMeta(filesRef.current, projectId ? { projectId } : undefined);
          if (Object.keys(oidMap).length > 0) oidMapRef.current = oidMap;
          // Un reintento manual sí pinta el resultado, sea cual sea (incluida la
          // página "servidor ocupado"), para dar feedback honesto al usuario.
          applyPreviewHtml(html);
          void verdict;
        } catch (e) {
          console.error('[StudioEngine] retry compile error:', e);
        } finally {
          setIsCompiling(false);
        }
      });
    };
    window.addEventListener('message', handleRetryCompile);
    return () => window.removeEventListener('message', handleRetryCompile);
  }, [files, runExclusive, applyPreviewHtml, projectId]);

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
                    onClick={() => guardBusy(() => guardUnsaved(() => { setIsMenuPanelOpen(false); navigate('/'); }))}
                    className="w-full flex items-center gap-3 px-5 py-3 text-sm text-foreground hover:bg-primary/10 hover:text-primary transition-colors"
                  >
                    <ChevronLeft size={16} />
                    {t('dashboard.backToNebu')}
                  </button>
                  {/* Atajo al Hub del proyecto (2026-10-13, Samuel): base de
                      datos, dominios, ajustes y borrado, sin pasar por el dashboard. */}
                  {projectId && !isReadOnly && (
                    <button
                      onClick={() => guardBusy(() => guardUnsaved(() => { setIsMenuPanelOpen(false); navigate(`/projects/${projectId}/hub`); }))}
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
                  <button
                    onClick={() => { setIsMenuPanelOpen(false); setShowShareModal(true); }}
                    className="w-full flex items-center gap-3 px-5 py-3 text-sm text-foreground hover:bg-primary/10 hover:text-primary transition-colors"
                  >
                    <UserPlus size={16} />
                    {t('studio.menu.invite')}
                  </button>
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
              {testNarration && isStaticSite && (
                <TestOwlOverlay step={testNarration.step} stopping={testNarration.stopping} onStop={handleCancelAny} />
              )}

              {!isReadOnly && isPublic && (
                <div className="absolute top-14 right-4 z-40 flex items-center gap-1.5 bg-emerald-950/80 border border-emerald-700/50 rounded-full px-2.5 py-1 text-xs text-emerald-400 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  {t('studio.live')}
                </div>
              )}

              {/* Main content area */}
              {isLoading ? (
                <div className="relative h-full w-full">
                  <StudioLoadOverlay stage="download" progressRef={loadProgressRef} />
                </div>
              ) : isStaticSite ? (
                /* Sitio importado (A1): nunca compila, así que ni hasPreview ni compiledHtml llegan; sin este caso caía en el
                   overlay «compilando» y se quedaba ahí para siempre. */
                // Ajustes (Publicar, Dominios…) también se dibuja aquí: la rama de abajo (hasPreview) nunca se alcanza en un sitio importado.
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
                      bridgeRef={previewBridge}
                      onPick={(tg) => { addPointed(tg); stopPointing(); }}
                      onPickEnd={() => setPointing(false)}
                    />
                  }
                  settings={
                    <SettingsModal
                      onClose={() => guardBusy(() => setPanelMode('preview'))}
                      fileTree={fileTree}
                      files={files}
                      projectId={projectId ?? null}
                      initialTab={settingsInitialTab}
                      isStatic
                      onFixTypeErrors={runSettingsFix}
                      onFixSecurity={runSettingsFix}
                      onDesignChanged={(c) => { void handleDesignChanged(c); }}
                      onSaveSiteData={saveSiteDataFromForm}
                      securityDdl={{
                        proposal: findExecutableProposal(chatHistory),
                        getMessages: () => chatHistoryRef.current,
                        onOutcome: (content: string) => {
                          setChatHistory(prev => [...prev, { role: 'assistant', content } as Message].slice(-30));
                          persistChatMessage('assistant', content);
                        },
                      }}
                    />
                  }
                />
              ) : hasPreview ? (
                <div className="relative w-full h-full flex flex-col">
                  <PreviewNavbar
                    onOpenMenu={() => setIsMenuPanelOpen(true)}
                    editMode={editMode}
                    pendingCount={pendingFields(parseSiteData(files.get(SITE_JSON))).length}
                    showPending={showPending}
                    onTogglePending={() => setShowPending((v) => !v)}
                    onPreview={() => guardLeave('preview', () => { setPanelMode('preview'); guardUnsaved(() => setEditMode('interaction')); })}
                    onVisual={() => guardLeave('preview', () => { setPanelMode('preview'); setEditMode('visual'); })}
                    viewportMode={viewportMode}
                    onViewportChange={handleViewportChange}
                    files={files}
                    iframeRef={iframeRef}
                    activeRoute={activeRoute}
                    setActiveRoute={setActiveRoute}
                    beforeNavigate={guardUnsaved}
                    panelMode={panelMode}
                    onOpenCode={() => guardLeave('code', () => { setIsCommandModalOpen(false); setPanelMode('code'); })}
                    onOpenSettings={() => guardLeave('settings', () => { setIsCommandModalOpen(false); setSettingsInitialTab('secrets'); setPanelMode('settings'); })}
                    onOpenChat={handleOpenChat}
                    onPublish={() => guardLeave('settings', () => { setIsCommandModalOpen(false); setSettingsInitialTab('deploy'); setPanelMode('settings'); })}
                  />
                  <div className={`relative flex-1 min-h-0 w-full ${panelMode === 'preview' && viewportMode !== 'desktop' ? 'bg-neutral-900 flex items-start justify-center' : ''}`}>
                  {panelMode === 'code' ? (
                    <CodePanel
                      files={files}
                      selectedFilePath={selectedFilePath}
                      selectedFileContent={selectedFileContent}
                      onFileSelect={handleFileSelect}
                      onCodeEdit={handleCodeEdit}
                      onSaveAndRun={saveAndRun}
                      isSaving={isSaving}
                      onDownloadZip={downloadProject}
                      isGenerating={isGenerating}
                      projectId={projectId ?? null}
                    />
                  ) : panelMode === 'settings' ? (
                    <SettingsModal
                      onClose={() => guardBusy(() => setPanelMode('preview'))}
                      fileTree={fileTree}
                      files={files}
                      projectId={projectId ?? null}
                      initialTab={settingsInitialTab}
                      onFixTypeErrors={runSettingsFix}
                      onFixSecurity={runSettingsFix}
                      onSaveSiteData={saveSiteDataFromForm}
                      securityDdl={{
                        proposal: findExecutableProposal(chatHistory),
                        getMessages: () => chatHistoryRef.current,
                        onOutcome: (content: string) => {
                          setChatHistory(prev => [...prev, { role: 'assistant', content } as Message].slice(-30));
                          persistChatMessage('assistant', content);
                        },
                      }}
                    />
                  ) : (
                  <>
                  {/* Compiling indicator — antes un pill chico abajo a la derecha;
                      desde 2026-09-27 (pedido de Samuel) tarjeta grande con el búho.
                      Sólo aparece si la compilación pasa de 300 ms, para que las
                      ediciones rápidas no hagan parpadear nada. */}
                  {isCompiling && <NebuLoadingCard label={t('studio.compiling')} />}
                  {!isCompiling && !hasValidPreview && compiledHtml !== '' && (
                    <NebuLoadingCard label={t('studio.compilingPreview')} />
                  )}

                  {isIndexing && (
                    <div className="absolute inset-0 bg-background/80 backdrop-blur-sm z-50 flex flex-col items-center justify-center gap-3">
                      <NebuLoader size={160} delay={0} />
                      <p className="text-sm text-neutral-400 font-mono">{t('studio.indexing')}</p>
                    </div>
                  )}

                  {viewportMode === 'desktop' ? (
                    <div className="relative w-full h-full">
                      <iframe
                        key={`preview-${previewReloadNonce}`}
                        ref={iframeRef}
                        srcDoc={compiledHtml}
                        sandbox="allow-scripts allow-modals"
                        className="w-full h-full border-none"
                        title={t('studio.previewFrame')}
                      />
                    </div>
                  ) : (
                    <div
                      className="flex flex-col items-center h-full"
                      style={{ width: viewportMode === 'mobile' ? 390 : 768 }}
                    >
                      <div className="text-xs text-neutral-500 py-1 shrink-0">
                        {viewportMode === 'mobile' ? '390px' : '768px'}
                      </div>
                      <div className="relative flex-1 w-full overflow-hidden">
                        <iframe
                          key={`preview-${previewReloadNonce}`}
                          ref={iframeRef}
                          srcDoc={compiledHtml}
                          sandbox="allow-scripts allow-modals"
                          className="w-full h-full border border-neutral-600 rounded-t-lg"
                          title={t('studio.previewFrame')}
                        />
                      </div>
                    </div>
                  )}

                  {/* PR-2 — deterministic property panel (the heart). Shown when a
                      source element is selected in visual mode. */}
                  {editMode === 'visual' && selectedElement && (
                    <PropertyPanel
                      key={`${selectedElement.filePath}:${selectedElement.ordinal}`}
                      element={selectedElement}
                      projectCss={files.get('src/index.css') ?? ''}
                      onApplyClassName={handleApplyClassName}
                      onApplyText={handleApplyText}
                      onClose={() => {
                        iframeRef.current?.contentWindow?.postMessage({ type: 'clear-selection' }, '*');
                        setSelectedElement(null);
                      }}
                    />
                  )}

                  {/* CAMBIO 1 (b) — barra de guardado explícito. Visible en modo
                      Visual siempre que haya cambios pendientes, aunque no haya
                      ningún elemento seleccionado. "Guardar cambios (N)" aplica
                      todo el buffer a la fuente y compila una vez; "Descartar"
                      recarga el preview desde el último estado compilado. */}
                  {editMode === 'visual' && pendingCount > 0 && (
                    <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 bg-card border border-border rounded-full shadow-2xl px-2 py-1.5">
                      <span className="text-xs text-muted-foreground pl-2 flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                        {tn('studio.visual.unsaved', pendingCount)}
                      </span>
                      <button
                        onClick={() => discardVisualChanges()}
                        className="text-xs font-medium text-muted-foreground hover:text-foreground px-3 py-1.5 rounded-full hover:bg-accent transition-colors"
                      >
                        {t('studio.visual.discard')}
                      </button>
                      <button
                        onClick={() => { void saveVisualChanges(); }}
                        className="text-xs font-medium bg-primary text-white px-4 py-1.5 rounded-full hover:bg-primary/90 transition-colors"
                      >
                        {t('studio.visual.saveN', { count: pendingCount })}
                      </button>
                    </div>
                  )}
                  </>
                  )}
                  </div>
                </div>
              ) : compiledHtml !== '' ? (
                /* Show error HTML in iframe even when hasValidPreview is false */
                <iframe
                  ref={iframeRef}
                  srcDoc={compiledHtml}
                  sandbox="allow-scripts allow-modals"
                  className="w-full h-full border-none"
                  title={t('studio.previewFrame')}
                />
              ) : (
                /* Waiting / auto-loading state — brecha entre "isLoading" ya en
                   false y el primer compile listo (hasPreview/compiledHtml). Antes
                   era un spinner suelto sin fondo: se veía como una segunda
                   pantalla distinta justo después del ColdStartOverlay de arriba,
                   cortando la animación a la mitad (reportado por Samuel,
                   2026-09-23). Mismo overlay para que la espera se sienta continua. */
                <div className="relative h-full w-full">
                  <StudioLoadOverlay
                    stage={isProjectReady ? 'compile' : 'download'}
                    progressRef={loadProgressRef}
                  />
                </div>
              )}

              {/* Revisión visual en espera (2026-10-18, Samuel): mientras mide, el usuario
                  sabe que tiene que dejar la pestaña a la vista unos segundos. */}
              {visualChecking && (
                <div role="status" className="absolute bottom-4 left-1/2 z-50 -translate-x-1/2 flex items-center gap-2 rounded-full border border-border bg-background/95 px-4 py-2 text-xs text-foreground shadow-lg">
                  <LoadingSquares size={12} />
                  {t('studio.visual.checking')}
                </div>
              )}

              {/* CAMBIO 2: overlay "Generando tu proyecto…" — tapa el scaffold
                  crudo de React+Vite durante la primera construcción. z-40 deja
                  accesibles el botón de menú y los badges (z-50). Desde
                  2026-09-27 misma pantalla que la carga (búho + barra): cada paso
                  real ocupa su tramo de la banda 5–95 %; antes del primer paso
                  0–5 %, y tras el último (esperando el primer compile) 95–99 %. */}
              {showGeneratingOverlay && (
                <StudioProgressOverlay
                  band={generationBand({
                    progress: generationProgress,
                    isGenerating,
                    awaitingInitialGeneration,
                  })}
                  title={t('studio.generating')}
                  showPercent={false}
                  // Búho de Wyrd (2026-10-13): lee mientras planea, aletea en
                  // su sitio mientras construye y "responde" al terminar,
                  // esperando la primera vista previa.
                  loader={
                    // 350 px (≈ 1/3 más, Samuel 2026-10-13) y aire debajo para los textos.
                    <div style={{ marginBottom: 28 }}>
                      <WyrdOwl
                        ref={genOwlRef}
                        size={350}
                        title="Wyrd"
                        state={owlCelebrating ? 'success' : !isGenerating ? 'speaking' : generationProgress ? 'flying' : 'reading'}
                      />
                    </div>
                  }
                  detail={
                    generationProgress
                      ? generationPlan
                        ? t('studio.generatingStep', { step: generationProgress.step, total: generationProgress.total })
                        : `${t('studio.generatingStep', { step: generationProgress.step, total: generationProgress.total })} · ${generationProgress.file}`
                      : undefined
                  }
                >
                  {generationPlan && (
                    <GenerationPlanList lines={generationPlan.lines} current={generationPlan.current} />
                  )}
                  {/* CAMBIO 3 — botón Cancelar en el overlay de generación. Mismo
                      handler (handleCancelGeneration) y confirmación de un click
                      que el del chat; deshabilitado durante el cierre. */}
                  {isGenerating && (
                    <button
                      onClick={handleCancelGeneration}
                      disabled={isCancelling}
                      title={t('studio.cancelGeneration')}
                      className="mt-2 flex items-center gap-1.5 bg-destructive/90 text-white px-4 py-2 rounded-md hover:bg-destructive disabled:opacity-50 disabled:cursor-not-allowed transition-colors text-sm"
                    >
                      {isCancelling
                        ? <LoadingSquares size={16} />
                        : <XIcon className="w-4 h-4" />}
                      <span>{isCancelling ? t('studio.cancelling') : t('common.cancel')}</span>
                    </button>
                  )}
                </StudioProgressOverlay>
              )}

              {/* 2b (2026-10-14): elección de la dirección de arte, encima del
                  overlay de generación (que queda debajo esperando). */}
              {takenElsewhere && (
                <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-background px-6 text-center">
                  <WyrdOwl size={120} state="idle" title="Wyrd" />
                  <div className="text-sm font-medium text-foreground">{t('direction.takenElsewhereTitle')}</div>
                  <div className="text-xs text-muted-foreground max-w-sm">{t('direction.takenElsewhereBody')}</div>
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="mt-1 bg-primary text-white px-4 py-2 rounded-md hover:bg-primary/90 transition-colors text-sm"
                  >
                    {t('direction.reload')}
                  </button>
                </div>
              )}

              {questionStage && <QuestionsScreen questions={questionStage.questions} onDone={questionStage.resolve} />}

              {sheetStage && (sheetStage.sheet && sheetStage.resolve
                ? <SheetScreen sheet={sheetStage.sheet} fontNotes={sheetStage.fontNotes} onDone={sheetStage.resolve} />
                : <SheetLoading />)}


              {/* CAMBIO 4 — overlay honesto tras cancelar: en vez de dejar ver la
                  navbar generada sobre el template crudo, se informa cuántos
                  componentes se conservaron y se ofrece completar el proyecto por
                  el flujo normal del chat. Cae con el primer compile de una
                  generación posterior (hasBuiltProject → true). */}
              {showCancelledOverlay && (
                <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-background px-6 text-center">
                  <div className="text-sm font-medium text-foreground">
                    {tn('studio.cancelled.title', cancelledInfo!.count)}
                  </div>
                  <div className="text-xs text-muted-foreground max-w-[80%]">
                    {t('studio.cancelled.body')}
                  </div>
                  <button
                    onClick={handleCompleteProject}
                    className="mt-1 flex items-center gap-2 bg-primary text-white px-4 py-2 rounded-md hover:bg-primary/90 transition-colors text-sm"
                  >
                    <Flame className="w-4 h-4" />
                    <span>{t('studio.cancelled.complete')}</span>
                  </button>
                </div>
              )}
            </div>
          </Panel>
        </Group>

        {/* "Tienes algo pendiente" (2026-10-13): una migración espera "Aplicar"
            y el chat está cerrado. Abre el chat, donde está la tarjeta. */}
        <AnimatePresence>
          {pendingProposal && pendingProposal.key !== dismissedProposalKey &&
            !isCommandModalOpen && !isGenerating && !isReadOnly && !showGeneratingOverlay && (
            <PendingOwlNudge
              onOpen={handleOpenChat}
              onDismiss={() => setDismissedProposalKey(pendingProposal.key)}
            />
          )}
        </AnimatePresence>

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
            {isStaticSite && !staticEditOn ? (
              // Sitio importado con la edición apagada en el servidor: la edición por chat sigue deshabilitada.
              // Va en la capa del chat (abajo, con el puntero activo) y como tarjeta: antes iba suelto, transparente sobre el marco, y no se veía.
              <div className="fc-modal-layer">
                <div className="w-full max-w-md rounded-xl border border-border bg-card px-5 py-4 text-center text-sm text-foreground shadow-lg" role="status" data-testid="static-chat-disabled">
                  {t('studio.static.chatDisabled')}
                </div>
              </div>
            ) : (
            <ChatInterface
              sitePending={isStaticSite ? [] : pendingFields(parseSiteData(files.get(SITE_JSON)))}
              isLoading={isGenerating || staticEditing}
              onSendMessage={isStaticSite
                ? (message, onProgress, _onRetry, _onPlanReady, attachments) => handleStaticSend(message, onProgress, attachments)
                : (message, onProgress, onRetry, onPlanReady, attachments, onPhase) =>
                  handleSendMessage(message, onProgress, onRetry, onPlanReady, undefined, true, attachments, onPhase)}
              selectedElement={selectedElement}
              chatHistory={chatHistory}
              onHistoryUpdate={(history) => setChatHistory(history.slice(-30))}
              onPersistMessage={persistChatMessage}
              onCancel={handleCancelAny}
              onUndo={isStaticSite && staticEditOn ? () => setIsHistoryOpen(true) : undefined}
              pointer={isStaticSite && staticEditOn ? { active: pointing, targets: pointed, onToggle: togglePointing, onRemove: (i) => setPointed((cur) => cur.filter((_, k) => k !== i)) } : undefined}
              plainProgress={isStaticSite}
              isCancelling={isCancelling}
              injectedMessage={pendingChatSend}
              onInjectedConsumed={() => setPendingChatSend(null)}
              projectId={projectId}
              isReadOnly={isReadOnly}
              pendingPlanSteps={pendingPlanDecision?.steps ?? null}
              onApprovePlan={handleApprovePlan}
              onRejectPlan={handleRejectPlan}
              onEditPlan={handleEditPlan}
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
            html={compiledHtml}
            canPublish={hasValidPreview && compiledHtml !== '' && !isPreviewError(compiledHtml)}
            isStatic={isStaticSite}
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

        {/* CAMBIO 1 (c) — diálogo de cambios sin guardar. Se interpone al salir
            de Visual, del proyecto o al cambiar de página con edits pendientes.
            Guardar aplica el buffer y continúa; Descartar recarga el preview y
            continúa; Cancelar cierra el diálogo y no hace nada. */}
        {pendingNavAction && (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60">
            <div className="w-[92%] max-w-md rounded-xl border border-border bg-card shadow-2xl text-foreground p-6 flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <h3 className="text-sm font-semibold">{t('studio.unsavedDialog.title')}</h3>
                <p className="text-sm text-muted-foreground">
                  {tn('studio.unsavedDialog.body', pendingCount)}
                </p>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  onClick={() => setPendingNavAction(null)}
                  className="text-sm font-medium text-muted-foreground hover:text-foreground px-4 py-2 rounded-md hover:bg-accent transition-colors"
                >
                  {t('common.cancel')}
                </button>
                <button
                  onClick={() => {
                    const action = pendingNavAction;
                    setPendingNavAction(null);
                    discardVisualChanges();
                    action.proceed();
                  }}
                  className="text-sm font-medium border border-border text-foreground px-4 py-2 rounded-md hover:bg-accent transition-colors"
                >
                  {t('studio.visual.discard')}
                </button>
                <button
                  onClick={() => {
                    const action = pendingNavAction;
                    setPendingNavAction(null);
                    void saveVisualChanges().then(() => action.proceed());
                  }}
                  className="text-sm font-medium bg-primary text-white px-4 py-2 rounded-md hover:bg-primary/90 transition-colors"
                >
                  {t('common.save')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </ProtectedRoute>
  );
}
