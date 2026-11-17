import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import {
  findExecutableProposal,
  stripDdlMarks,
  isDdlOutcomeMessage,
  ddlProposedMark,
  buildOutcomeMessage,
  migrationFilesToRemove,
  nextProposalPaths,
  ddlOutcomeMark,
  OUTCOME_DISMISSED,
} from '@/utils/ddlProposalState.js';
import { AIOrchestrator, type ForgePhase } from '../services/AIOrchestrator';
import { getForgeLang } from '@/i18n/forge/lang';
import { appendModeMark, type ChatSendMode } from '@/utils/chatModeMark.js';
import { TEST_PROBE_PREFIX } from '@/utils/staticTestFlow';
import type { ProgressLine } from './chat/progressSummary';
import { Typebar } from './chat/Typebar';
import { ProcessCard } from './chat/ProcessCard';
import { HistoryOverlay } from './chat/HistoryOverlay';
import { CreditsBadge } from './chat/CreditsBadge';
import {
  ResumenCard,
  UltimoMensajeCard,
  PendingDdlNotice,
  PendingDdlActions,
  DDLCard,
  PlanCard,
  CanceladoCard,
  ErrorCard,
  TypeErrorsCard,
  RespuestaCard,
  SiteFactsCard,
} from './chat/ResultCards';
import type { ChatPlanStep, CloseCard, Message } from './chat/types';
import { RetoqueCard } from './chat/RetoqueCard';
import type { SavedFact } from '../utils/siteData.js';
import { shortReply } from '../utils/catalogChat.js';
import { resolveAnswers, questionsText } from '../utils/questionQueue.js';
import './chat/forgeChat.css';
import { useForgeLang } from '@/i18n/forge/useForgeLang';
import { t as tNow, tn as tnNow } from '@/i18n/forge/lang';
import { platformService, type TypeIssue, type ProjectAsset } from '../services/PlatformService';
import type { PickedTarget } from '../utils/previewBridge';
import { readAsBase64 } from './studio/AssetsPanel';
import type { AttachmentChip } from './chat/Typebar';
import { MissingSecretsCard } from './chat/MissingSecretsCard';
import { AssetPicker } from './chat/AssetPicker';
import { doneChangedMessage, userFacingPaths } from '../utils/changedNames';
import { progressHeadline } from '../utils/progressHeadline.js';
import { actionVerb, planStepText, progressLabel } from './chat/planStepText';
import { useWyrdOwl, type OwlPhase } from './brand/useWyrdOwl';
import { WyrdOwlPerch } from './brand/WyrdOwlLazy';
import { useIsPresent } from 'framer-motion';

// Re-exportados desde ./chat/types — ver ese archivo para el porqué (evita un
// ciclo de módulos con las tarjetas, que también necesitan estos tipos). El
// import externo de StudioEngine.tsx no cambia:
// `import { ChatInterface, type ChatPlanStep, type Message } from '../components/ChatInterface'`.
export type { ChatPlanStep, Message };

/**
 * Progreso en vivo del turno en curso (2026-10-12, "modal que corre detrás").
 * Vive en StudioEngine por el mismo motivo que chatHistory: ChatInterface se
 * desmonta al cerrar el modal y el turno sigue corriendo detrás. Si esto fuera
 * estado local, al reabrir la tarjeta de proceso salía vacía.
 */
export interface ChatLiveProgress {
  lines: ProgressLine[];
  phaseTitle: string | null;
  promptEcho: string;
}
export const EMPTY_CHAT_LIVE: ChatLiveProgress = { lines: [], phaseTitle: null, promptEcho: '' };

// Saludo inicial. Se usa sólo cuando no hay historial rehidratado; extraído a
// constante para poder detectar (y no duplicar) el estado "sólo saludo". El
// rediseño no lo pinta en ningún lado (no hay feed de mensajes) — sigue
// existiendo únicamente para que la lógica de rehidratación/adopción de abajo
// distinga "chat intacto" de "chat con historial real", igual que antes.
const INITIAL_GREETING = 'Hello! How can I help you today?';

interface ChatInterfaceProps {
  isLoading: boolean;
  onSendMessage: (
    message: string,
    onProgress?: (step: number, total: number, file: string, description?: string, kind?: string) => void,
    onRetry?: (attempt: number, error: string) => void,
    onPlanReady?: (steps: ChatPlanStep[]) => void,
    /** Bloque 3: fotos/PDFs adjuntos a este mensaje (ya subidos al almacén). */
    attachments?: ProjectAsset[],
    /** Etapas para la tarjeta de progreso (2026-10-08, P2). */
    onPhase?: (phase: ForgePhase, detail?: string) => void
  ) => Promise<{
    success: boolean;
    modifiedFiles: string[];
    /** Archivos que el turno borró (para no seguir ofreciendo una migración borrada). */
    removedFiles?: string[];
    error?: string;
    errorReason?: string;
    warning?: string;
    chatResponse?: string;
    suggestedAction?: string;
    planSteps?: ChatPlanStep[];
    /** Este turno terminó porque se canceló a mitad de camino (CANCELADO, 3.5). */
    cancelled?: boolean;
    /** Bucket 6 — errores de tipos que quedaron (funciona, pero aún no publicable). */
    typeErrors?: TypeIssue[];
    /** K3: datos del negocio guardados desde este mensaje. */
    siteSaved?: SavedFact[];
    /** K3c: una línea más para el mensaje final. */
    notice?: string;
    /** Cola de preguntas que siguen abiertas (al final del mensaje). */
    questions?: Message['questions'];
    warningKind?: Message['warningKind'];
    /** E4: tarjeta de cierre de un retoque de sitio importado. */
    closeCard?: CloseCard;
  }>;
  selectedElement: { tagName: string; className?: string } | null;
  chatHistory?: Message[];
  onHistoryUpdate?: (history: Message[]) => void;
  /** `message` lleva los detalles de la tarjeta que se guardan (ChatPersistenceService.pickPersistedMeta). */
  onPersistMessage?: (role: 'user' | 'assistant', content: string, message?: Message) => void;
  onCancel?: () => void;
  isCancelling?: boolean;
  injectedMessage?: string | null;
  onInjectedConsumed?: () => void;
  /** B4: muestra el botón «Probar» junto a enviar (sitio importado con «Prueba el flujo» encendida). */
  canProbe?: boolean;
  /** E4: «Deshacer» de la tarjeta de cierre (abre el historial de versiones). */
  onUndo?: () => void;
  /** E1: «Señalar» elementos de la vista previa (sitio importado con edición por chat). */
  pointer?: { active: boolean; targets: PickedTarget[]; onToggle: () => void; onRemove: (index: number) => void };
  /** Sitio importado: la línea de progreso trae su propio verbo («Aplicando el cambio…», «Probando…», «Arreglando…»); no se le antepone «Creando». */
  plainProgress?: boolean;
  projectId?: string | null;
  isReadOnly?: boolean;
  pendingPlanSteps?: ChatPlanStep[] | null;
  onApprovePlan?: () => void;
  onRejectPlan?: () => void;
  /** "Revisar": el plan editado por el usuario (2026-10-08). */
  onEditPlan?: (text: string) => void;
  /** Automático / Plan / Chat (2026-10-08: Chat sólo responde). */
  sendMode?: ChatSendMode;
  onSendModeChange?: (mode: ChatSendMode) => void;
  /** Sólo para el subtítulo del historial ("N turnos · <nombre>"). */
  projectName?: string | null;
  /**
   * "Peek" (Ctrl+Espacio): esconde la typebar/tarjetas para revelar el
   * preview completo, sin cerrar el chat. Controlado desde StudioEngine
   * (QUEUE.md ítem 5.3 Bloque 6) — antes era estado local de este
   * componente. (Desde 2026-09-30 CommandModal ya no lo necesita: deja pasar
   * el scroll al preview siempre.)
   */
  typebarHidden?: boolean;
  /** Progreso en vivo guardado fuera del modal (ver ChatLiveProgress). Sin él, estado local. */
  liveProgress?: ChatLiveProgress;
  onLiveProgressChange?: Dispatch<SetStateAction<ChatLiveProgress>>;
  /** "Reintentar" / "Empezar de nuevo" de una primera generación fallida (2026-10-16). */
  /** K3: los datos que HOY siguen pendientes en site.json (en vivo, no los del mensaje). */
  sitePending?: string[];
  /** K3: "Llenar datos" → Ajustes, pestaña Datos del negocio. */
}

export function ChatInterface({
  isLoading,
  onSendMessage,
  sitePending = [],
  selectedElement,
  chatHistory = [],
  onHistoryUpdate,
  onPersistMessage,
  onCancel,
  isCancelling = false,
  injectedMessage,
  onInjectedConsumed,
  canProbe = false,
  onUndo,
  pointer,
  plainProgress = false,
  projectId,
  isReadOnly = false,
  pendingPlanSteps = null,
  onApprovePlan,
  onRejectPlan,
  onEditPlan,
  sendMode = 'auto',
  onSendModeChange,
  projectName,
  typebarHidden = false,
  liveProgress,
  onLiveProgressChange,
}: ChatInterfaceProps) {
  // --- Estado heredado (sin cambios de lógica, sólo de qué lo consume) ------

  const [owlPhase, setOwlPhase] = useState<'reading' | 'speaking' | 'flying'>('reading');
  // Reacción del búho a la tarjeta final (2026-10-13, Samuel): Resumen →
  // éxito ~2.5 s y luego habla; Error/Seguridad → error 3 s; Cancelado → nada.
  const [owlReaction, setOwlReaction] = useState<'success' | 'speaking' | 'error' | null>(null);
  const owlWasLoading = useRef(isLoading);
  useEffect(() => {
    const was = owlWasLoading.current;
    owlWasLoading.current = isLoading;
    if (isLoading && !was) { setOwlPhase('reading'); setOwlReaction(null); }
  }, [isLoading]);
  const [messages, setMessages] = useState<Message[]>(() =>
    chatHistory.length > 0 ? chatHistory : [{ role: 'assistant', content: INITIAL_GREETING }]
  );
  const messagesRef = useRef<Message[]>(messages);
  const [input, setInput] = useState(() => {
    try { return sessionStorage.getItem('forge_chat_input') ?? ''; } catch { return ''; }
  });
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const refocusAfterRejectRef = useRef(false);

  const hasPendingPlan = !!pendingPlanSteps && pendingPlanSteps.length > 0;

  const [localLive, setLocalLive] = useState<ChatLiveProgress>(EMPTY_CHAT_LIVE);
  const live = liveProgress ?? localLive;
  // El setter de StudioEngine sigue vivo tras desmontar el modal, así que los
  // callbacks del turno en curso siguen pintando el progreso mientras está cerrado.
  const setLive = onLiveProgressChange ?? setLocalLive;
  const progressLines = live.lines;
  const lastSentText = live.promptEcho;
  const phaseTitle = live.phaseTitle;
  // Adjuntos del mensaje en curso (bloque 3): se suben al elegirlos (gratis);
  // la lectura con IA ocurre al enviar.
  const [attachments, setAttachments] = useState<AttachmentChip[]>([]);
  // Llaves (2026-10-08): sube tras cada pedido para que la tarjeta vuelva a revisar.
  const [secretsCheck, setSecretsCheck] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Espejo síncrono de `progressLines`, leído al cerrar un turno para congelar
  // el snapshot de pasos de la tarjeta de resultado (Bloque 3) — el closure de
  // `sendMessage` sólo ve el valor de cuando arrancó el turno, no el último.
  // Se escribe dentro del updater (no en un useEffect) porque, con el modal
  // cerrado, este componente ya no renderiza y un efecto nunca correría.
  const progressLinesSnapshotRef = useRef<ProgressLine[]>([]);
  const setProgressLines = (update: SetStateAction<ProgressLine[]>) =>
    setLive(prev => {
      const lines = typeof update === 'function' ? update(prev.lines) : update;
      progressLinesSnapshotRef.current = lines;
      return { ...prev, lines };
    });
  const setPhaseTitle = (phaseTitle: string | null) => setLive(prev => ({ ...prev, phaseTitle }));
  const setLastSentText = (promptEcho: string) => setLive(prev => ({ ...prev, promptEcho }));
  const planLineIndexRef = useRef<Map<string, { index: number; action: ChatPlanStep['action'] }>>(new Map());
  const isRetryingRef = useRef(false);
  const startTimeRef = useRef<number | null>(null);

  // Rediseño (2026-09-20), consolidado (2026-09-21): `mode` NO es estado
  // propio — es `sendMode` (antes `planModeEnabled`) derivado. El dato real que le importa al
  // pipeline (shouldGatePlan, la marca [MODE:...]) vive en StudioEngine; un
  // useState local aquí era una segunda copia que podía desalinearse del
  // prop. Mismo motivo por el que pendingPlanSteps tampoco es estado local.
  const mode: ChatSendMode = sendMode;
  const [historyOpen, setHistoryOpen] = useState(false);
  // "Revisar" de una migración pendiente de un turno anterior (PendingDdlNotice).
  const [ddlReviewOpen, setDdlReviewOpen] = useState(false);
  useEffect(() => {
    if (typebarHidden) setHistoryOpen(false);
  }, [typebarHidden]);

  const onHistoryUpdateRef = useRef(onHistoryUpdate);
  useEffect(() => { onHistoryUpdateRef.current = onHistoryUpdate; }, [onHistoryUpdate]);
  const onPersistMessageRef = useRef(onPersistMessage);
  useEffect(() => { onPersistMessageRef.current = onPersistMessage; }, [onPersistMessage]);

  useEffect(() => {
    messagesRef.current = messages;
    const isBareGreeting =
      messages.length === 1 &&
      messages[0].role === 'assistant' &&
      messages[0].content === INITIAL_GREETING;
    if (isBareGreeting) return;
    onHistoryUpdateRef.current?.(messages);
  }, [messages]);

  // Reconciliación con el prop — sin cambios de esta cirugía, ver comentario
  // original en el historial de git si hace falta el porqué línea a línea.
  useEffect(() => {
    if (!chatHistory || chatHistory.length === 0) return;
    const local = messagesRef.current;
    const localIsBareGreeting =
      local.length === 1 &&
      local[0].role === 'assistant' &&
      local[0].content === INITIAL_GREETING;
    const realLocal = localIsBareGreeting ? [] : local;
    const firstDiffers =
      realLocal.length > 0 &&
      (realLocal[0].role !== chatHistory[0].role ||
        realLocal[0].content !== chatHistory[0].content);
    const shouldAdopt =
      realLocal.length === 0 ||
      chatHistory.length > realLocal.length ||
      (firstDiffers && chatHistory.length >= realLocal.length);
    if (shouldAdopt) {
      messagesRef.current = chatHistory;
      setMessages(chatHistory);
    }
  }, [chatHistory]);

  const appendMessage = (message: Message) => {
    const next = [...messagesRef.current, message];
    messagesRef.current = next;
    setMessages(next);
    onHistoryUpdateRef.current?.(next);
    if (message.role !== 'user') {
      onPersistMessageRef.current?.(message.role, message.content, message);
    }
  };

  const buildAssistantMessage = (result: {
    success: boolean;
    modifiedFiles: string[];
    error?: string;
    errorReason?: string;
    warning?: string;
    chatResponse?: string;
    suggestedAction?: string;
    planSteps?: ChatPlanStep[];
    typeErrors?: TypeIssue[];
    offer?: Message['offer'];
    siteSaved?: SavedFact[];
    notice?: string;
    questions?: Message['questions'];
    warningKind?: Message['warningKind'];
  }): { content: string; warning?: string; errorType?: 'insufficient_credits' | 'compile_error' | 'generic'; retry?: Message['retry']; offer?: Message['offer']; warningKind?: Message['warningKind']; errorDetail?: string; suggestedAction?: string; planSteps?: ChatPlanStep[]; typeErrors?: TypeIssue[] } => {
    if (!result.success) {
      if (result.error === 'ATTACHMENT_READ_FAILED') {
        return { content: tNow('chat.error.attachmentRead', { name: result.errorReason ?? '' }), errorType: 'generic' };
      }
      if (result.error === 'INSUFFICIENT_CREDITS') {
        const freePromptSpent = result.errorReason === 'FREE_PROMPT_SPENT';
        const projectScoped = result.errorReason === 'NO_PROJECT_CREDITS' || result.errorReason === 'PROJECT_REQUIRED';
        return {
          content: projectScoped ? tNow('chat.error.noProjectCredits') : freePromptSpent ? tNow('chat.error.freeSpent') : tNow('chat.error.noCredits'),
          errorType: 'insufficient_credits',
        };
      }
      // 2026-10-16: el Architect no dio plan (sin respuesta, o ilegible dos veces).
      if (result.error === 'ARCHITECT_UNAVAILABLE') {
        return { content: tNow('chat.error.planUnavailable'), errorType: 'generic', retry: 'chat' };
      }
      if (result.error === 'PLAN_UNREADABLE') {
        return { content: tNow('chat.error.planUnreadable'), errorType: 'generic', retry: 'chat' };
      }
      if (result.error && result.error.length > 0) {
        return {
          content: tNow('chat.error.compile'),
          errorType: 'compile_error',
          errorDetail: result.error.slice(-200),
        };
      }
      return { content: tNow('chat.error.generic'), errorType: 'generic' };
    }
    if (result.chatResponse) {
      // Sin botón (2026-10-18, Samuel): la acción sugerida va en el texto como la
      // pregunta abierta del mensaje; un "sí" escrito la manda tal cual.
      const suggestion = result.suggestedAction && !result.offer ? result.suggestedAction : null;
      return {
        content: suggestion ? `${result.chatResponse}\n\n${tNow('chat.suggestion', { action: suggestion })}` : result.chatResponse,
        warning: result.warning,
        suggestedAction: result.suggestedAction,
        offer: suggestion ? { text: suggestion, action: suggestion, label: '', typed: true } : result.offer,
        planSteps: result.planSteps,
        typeErrors: result.typeErrors,
      };
    }
    if (result.modifiedFiles.length > 0) {
      // Lo que Wyrd regenera solo (tema, datos, kits) no cuenta como "archivo cambiado" (2026-10-19).
      const shown = userFacingPaths(result.modifiedFiles);
      const done = shown.length > 0 ? doneChangedMessage(shown, result.planSteps, tnNow, tNow) : tNow('chat.done.none');
      // Un tema por viñeta (2026-10-21): cada aviso del turno viene en su propia línea.
      const bullets = (result.notice ?? '').split('\n').map((s) => s.trim()).filter(Boolean).map((s) => `- ${s}`).join('\n');
      return { content: bullets ? `${done}\n${bullets}` : done, warning: result.warning, warningKind: result.warningKind, suggestedAction: result.suggestedAction, planSteps: result.planSteps, typeErrors: result.typeErrors, offer: result.offer };
    }
    return { content: tNow('chat.done.none'), warning: result.warning, suggestedAction: result.suggestedAction, planSteps: result.planSteps, typeErrors: result.typeErrors };
  };

  const sendMessage = async (text: string, sentChips: AttachmentChip[] = [], modeOverride?: ChatSendMode) => {
    const sentMode = modeOverride ?? mode;
    if (!text.trim() || isLoading || hasPendingPlan) return;
    const sentAssets = sentChips.flatMap((c) => (c.asset ? [c.reference ? { ...c.asset, reference: true } : c.asset] : []));

    const userMessage = text.trim();
    // La marca de modo va en el ECO local (y por eso también en lo persistido
    // vía StudioEngine, que la añade independientemente con el mismo valor de
    // modo — ver handleSendMessage) pero NUNCA en lo que recibe el pipeline:
    // `onSendMessage` de abajo sigue mandando `userMessage` pelado.
    appendMessage({ role: 'user', content: appendModeMark(userMessage, sentMode) });
    setLastSentText(userMessage);

    startTimeRef.current = Date.now();
    setOwlPhase('reading');
    // "Planeando…" sólo en modo Plan; en Automático no se planea nada visible.
    setProgressLines([{
      // Automático: la línea dice QUÉ está haciendo ("Cambiando el título…"),
      // no "Trabajando en tu pedido" (2026-10-01, Samuel).
      text: sentMode === 'plan'
        ? tNow('chat.progress.planning')
        : sentMode === 'chat'
        ? tNow('chat.progress.thinking')
        // Sitio importado (plainProgress): no se repite el pedido («Añadiendo formulario…»); las líneas siguientes son el proceso real.
        : (plainProgress ? null : progressHeadline(userMessage, getForgeLang())) ?? tNow('chat.progress.understanding'),
      status: 'pending',
      kind: 'planning',
    }]);
    setPhaseTitle(null);

    // Etapas reales del pedido (2026-10-08, P2). La línea de arriba cambia
    // según la etapa ("Leyendo menu.pdf…" → la frase del clasificador →
    // "Pensando…"); la revisión final se agrega como una línea más.
    const generic = new Set([
      tNow('chat.progress.understanding'), tNow('chat.progress.planning'), tNow('chat.progress.working'),
    ]);
    let baseText: string | null = null;
    const onPhase = (phase: ForgePhase, detail?: string) => {
      if (phase === 'answering') setPhaseTitle(tNow('chat.process.chat'));
      // Búho (2026-10-13): lee mientras entiende/planea/revisa, habla al
      // responder. Las fases de la base corren durante el build: no lo mueven.
      if (phase === 'answering') setOwlPhase('speaking');
      else if (!phase.startsWith('database')) setOwlPhase('reading');
      setProgressLines(prev => {
        const next = prev.map(l => ({ ...l }));
        const top = next.find(l => l.kind === 'planning');
        if (top && baseText === null) baseText = top.text;
        switch (phase) {
          case 'reading':
            if (top && detail) top.text = tNow('chat.progress.reading', { names: detail });
            break;
          case 'understanding':
          case 'planning':
            if (top && baseText !== null) top.text = baseText;
            break;
          case 'headline':
            if (top && detail) top.text = baseText = detail;
            break;
          case 'answering':
            if (top && baseText !== null) top.text = generic.has(baseText) ? tNow('chat.progress.thinking') : baseText;
            break;
          case 'checking':
            for (const l of next) if (l.status === 'pending') l.status = 'done';
            next.push({ text: tNow('chat.progress.checking'), status: 'pending', kind: 'phase' });
            break;
          case 'polishing':
            for (const l of next) if (l.status === 'pending') l.status = 'done';
            next.push({ text: tNow('chat.progress.polishing'), status: 'pending', kind: 'phase' });
            break;
          // La base se crea en paralelo al build (2026-10-12): una línea propia
          // que al terminar cambia a "lista" o al fallo.
          case 'database':
            next.push({ text: tNow('chat.progress.database'), status: 'pending', kind: 'phase' });
            break;
          case 'database-ready':
          case 'database-failed': {
            const line = next.find(l => l.text === tNow('chat.progress.database'));
            if (line) {
              line.text = tNow(phase === 'database-ready' ? 'chat.progress.databaseReady' : 'chat.progress.databaseFailed');
              line.status = phase === 'database-ready' ? 'done' : 'error';
            }
            break;
          }
        }
        return next;
      });
    };

    try {
      const result = await onSendMessage(
        userMessage,
        (_step, _total, file, description, kind) => {
          setOwlPhase('flying');
          // Sitio importado: el paso llega ya redactado por el servidor y se muestra completo (progressLabel lo cortaba a 60 letras).
          const label = plainProgress && description ? description : progressLabel(description, file);
          setProgressLines(prev => {
            const planEntry = planLineIndexRef.current.get(file);
            if (planEntry !== undefined) {
              return prev.map((line, i) =>
                i < planEntry.index && line.status === 'pending'
                  ? { ...line, status: 'done' as const }
                  : line
              );
            }
            const next = [...prev];
            if (next.length > 0 && next[next.length - 1].status === 'pending') {
              next[next.length - 1].status = 'done';
            }
            next.push({ text: plainProgress ? label : `${actionVerb('create')} ${label}`, status: 'pending', ...(kind ? { stepKind: kind } : {}) });
            return next;
          });
        },
        (attempt, _errorMsg) => {
          isRetryingRef.current = true;
          setOwlPhase('flying');
          setProgressLines(prev => {
            const next = [...prev];
            if (next.length > 0 && next[next.length - 1].status === 'pending') {
              next[next.length - 1].status = 'done';
            }
            next.push({ text: tNow('chat.progress.fixing', { attempt, max: 3 }), status: 'pending' });
            return next;
          });
        },
        steps => {
          const ordered = [...steps].sort((a, b) => a.order - b.order);
          const index = new Map<string, { index: number; action: ChatPlanStep['action'] }>();
          ordered.forEach((step, i) => {
            if (!index.has(step.file_path)) index.set(step.file_path, { index: i, action: step.action });
          });
          planLineIndexRef.current = index;
          setProgressLines(ordered.map(step => ({
            text: planStepText(step),
            status: 'pending' as const,
          })));
        },
        sentAssets,
        onPhase
      );

      // 3A: no se pudo leer un adjunto — vuelven los adjuntos y el texto para reintentar.
      if (result.error === 'ATTACHMENT_READ_FAILED') {
        setAttachments((prev) => [...sentChips, ...prev]);
        setInput((prev) => (prev.trim() ? prev : userMessage));
      }

      planLineIndexRef.current = new Map();
      isRetryingRef.current = false;
      setSecretsCheck((n) => n + 1);

      // Instantánea de los pasos de ESTE turno para el colapsable de la
      // tarjeta de resultado (Bloque 3) — mismas líneas que se vieron en vivo
      // en la tarjeta de proceso (Bloque 2), no un modelo nuevo.
      // La línea inicial "Planeando..." sólo existe mientras se decide qué
      // hacer; no es un paso del turno (en un cambio chico era la única línea
      // y la tarjeta final la listaba como "1 paso completado").
      // Las líneas de etapa ("Revisando que todo funcione…") tampoco son pasos.
      const finalLines = progressLinesSnapshotRef.current.filter(l => l.kind !== 'planning' && l.kind !== 'phase');
      const stepsSnapshot = finalLines.map(l => l.text);
      const stepKinds = finalLines.some(l => l.stepKind) ? finalLines.map(l => l.stepKind ?? '') : undefined;
      const stepsCompletedSnapshot = result.success
        ? finalLines.length
        : finalLines.filter(l => l.status === 'done').length;

      window.dispatchEvent(new CustomEvent('forge:credits-updated'));

      if (result.cancelled) {
        appendMessage({
          role: 'assistant',
          content: tNow('chat.cancelled'),
          cancelled: true,
          stepsSnapshot,
          stepsCompletedSnapshot,
        });
        return;
      }

      const { content, warning, warningKind, errorType, retry, offer, errorDetail, suggestedAction, planSteps, typeErrors } = buildAssistantMessage(result);
      // La propuesta del turno INCLUYE la pendiente (se aplican juntas) y no
      // ofrece lo que el turno borró. Si el turno borró la pendiente, queda
      // registrada como descartada (2026-10-01).
      const previousProposal = findExecutableProposal(messagesRef.current);
      const removed = result.removedFiles ?? [];
      const proposalPaths = result.success
        ? nextProposalPaths(previousProposal, result.modifiedFiles ?? [], removed)
        : [];
      const pendingRemoved = !!previousProposal && previousProposal.paths.some((p) => removed.includes(p));
      const proposedMark =
        (pendingRemoved ? ddlOutcomeMark(OUTCOME_DISMISSED, previousProposal!.paths) : '') +
        ddlProposedMark(proposalPaths);
      // Cola de preguntas (2026-10-18, Samuel): al final del mensaje, en el texto.
      // Si el pedido falló, la cola se conserva (sin mostrarse) para el siguiente.
      const questions = result.questions && result.questions.length > 0 ? result.questions : undefined;
      const asked = result.success ? questionsText(questions) : '';
      appendMessage({
        role: 'assistant',
        content: `${content}${asked ? ` ${asked}` : ''}${proposedMark}`,
        warning,
        warningKind,
        errorType,
        retry,
        offer,
        questions,
        siteSaved: result.siteSaved && result.siteSaved.length > 0 ? result.siteSaved : undefined,
        errorDetail,
        suggestedAction,
        planSteps,
        typeErrors,
        filesModifiedCount: result.success ? result.modifiedFiles.length : undefined,
        // Del reloj al terminar: antes se leía un contador en estado desde el
        // closure de sendMessage, que veía el valor de cuando arrancó (0).
        durationSeconds: result.success && startTimeRef.current
          ? Math.max(0, Math.round((Date.now() - startTimeRef.current) / 1000))
          : undefined,
        reply: result.success && !!result.chatResponse,
        stepsSnapshot,
        stepsCompletedSnapshot,
        ...(stepKinds ? { stepKinds } : {}),
        ...(result.closeCard ? { closeCard: result.closeCard } : {}),
      });
    } catch (error) {
      planLineIndexRef.current = new Map();
      isRetryingRef.current = false;
      console.error('Error in chat:', error);
      appendMessage({ role: 'assistant', content: tNow('chat.error.unexpected') });
    }
  };

  const handleSend = () => {
    if (isLoading) {
      onCancel?.();
      return;
    }
    if (!input.trim() || hasPendingPlan) return;
    // Bloque 3: no se envía con un adjunto a medio subir.
    if (attachments.some((a) => a.status === 'uploading')) return;
    const text = input;
    const chips = attachments.filter((a) => a.status === 'ready');
    setInput('');
    setAttachments([]);
    try { sessionStorage.removeItem('forge_chat_input'); } catch { /* ignore */ }
    // Cola de preguntas (2026-10-18, Samuel). Sin IA: un "sí"/"no" suelto con 2 o más
    // abiertas → "¿A cuál?"; un "no" a todas → se contesta aquí. Lo demás va al pipeline,
    // que lee a cuál contestó y actúa.
    const all = messagesRef.current;
    const last = all[all.length - 1];
    const queue = last && last.role === 'assistant' ? last.questions ?? [] : [];
    if (chips.length === 0 && queue.length > 0) {
      const r = resolveAnswers(text, queue);
      if (r.ambiguous && r.onlyAnswers) {
        const list = queue.map((q, i) => `${i + 1}) ${q.short}`).join(' ');
        answerLocally(text, tNow('chat.whichQuestion', { list }), queue);
        return;
      }
      if (r.onlyAnswers && r.answers.length > 0 && r.answers.every((a) => !a.yes)) {
        const left = queue.filter((q) => !r.answers.some((a) => a.id === q.id));
        answerLocally(text, [tNow('chat.offerDeclined'), questionsText(left)].filter(Boolean).join(' '), left);
        return;
      }
      if (r.answers.length > 0 || r.ambiguous) { sendMessage(text, chips); return; }
    }
    // Una sola pregunta abierta por mensaje (2026-10-18, Samuel): un "sí"/"no" corto
    // responde ESA pregunta (guardada como offer, no como texto), sin IA. Un "sí" sin
    // pregunta abierta no se adivina: "¿Sí a qué?".
    const reply = chips.length === 0 && queue.length === 0 ? shortReply(text) : null;
    if (reply) {
      const open = last && last.role === 'assistant' ? last.offer : undefined;
      if (reply === 'yes' && open) { sendToBuild(open.action); return; }
      if (reply === 'no' && open) { answerLocally(text, tNow('chat.offerDeclined')); return; }
      if (reply === 'yes') { answerLocally(text, tNow('chat.yesToWhat')); return; }
    }
    sendMessage(text, chips);
  };

  /** B4: «Probar» — el texto escrito es el objetivo. Sale como «Probar: …». */
  const handleProbe = () => {
    if (isLoading || hasPendingPlan) return;
    const goal = input.trim();
    if (!goal) return;   // sin objetivo no hay prueba genérica: el botón está deshabilitado
    setInput('');
    try { sessionStorage.removeItem('forge_chat_input'); } catch { /* ignore */ }
    sendMessage(`${TEST_PROBE_PREFIX}${goal}`);
  };

  /** Respuesta de Wyrd sin IA (decir que no a la pregunta, "¿Sí a qué?"). */
  const answerLocally = (userText: string, answer: string, questions?: Message['questions']) => {
    appendMessage({ role: 'user', content: userText });
    onPersistMessageRef.current?.('user', userText);
    appendMessage({ role: 'assistant', content: answer, reply: true, ...(questions && questions.length > 0 ? { questions } : {}) });
  };

  const handleAttach = async (files: FileList | File[] | null, opts?: { pasted?: boolean }) => {
    if (!projectId || !files || files.length === 0) return;
    for (const file of Array.from(files)) {
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const kind: AttachmentChip['kind'] = file.type === 'application/pdf' ? 'document' : 'image';
      // E2b: en un sitio importado una imagen PEGADA nace como «solo mostrársela al editor»; una subida de archivo, como «usar en el sitio».
      const reference = Boolean(pointer) && Boolean(opts?.pasted) && kind === 'image';
      setAttachments((prev) => [...prev, { key, name: file.name, kind, mime: file.type, status: 'uploading', ...(reference ? { reference } : {}) }]);
      try {
        const asset = await platformService.uploadAsset(projectId, { name: file.name, type: file.type, data: await readAsBase64(file) });
        setAttachments((prev) => prev.map((a) => (a.key === key ? { ...a, status: 'ready', asset, mime: asset.mime_type } : a)));
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        setAttachments((prev) => prev.map((a) => (a.key === key ? { ...a, status: 'error', error } : a)));
      }
    }
  };

  // Elegir de Archivos (2026-10-08): ya están subidos, así que entran listos.
  const handlePickExisting = (assets: ProjectAsset[]) => {
    setPickerOpen(false);
    setAttachments((prev) => [
      ...prev,
      ...assets.map((asset) => ({
        key: `asset-${asset.id}`,
        name: asset.original_name,
        kind: (asset.kind === 'document' ? 'document' : 'image') as AttachmentChip['kind'],
        mime: asset.mime_type,
        status: 'ready' as const,
        asset,
      })),
    ]);
    inputRef.current?.focus();
  };

  const handleToggleReference = (key: string) => {
    setAttachments((prev) => prev.map((a) => (a.key === key ? { ...a, reference: !a.reference } : a)));
  };

  const handleRemoveAttachment = (key: string) => {
    setAttachments((prev) => prev.filter((a) => a.key !== key));
  };

  const handleInputChange = (v: string) => {
    setInput(v);
    onOwlType();
    try { sessionStorage.setItem('forge_chat_input', v); } catch { /* ignore */ }
  };

  const handleModeChange = (next: ChatSendMode) => {
    onSendModeChange?.(next);
  };

  // Botones que piden CONSTRUIR (sugerencia, arreglar): en modo Chat cambian a
  // Automático y lo construyen (B1, Samuel 2026-10-08) — pulsarlo ya es el sí.
  const sendToBuild = (text: string) => {
    if (mode !== 'chat') return sendMessage(text);
    onSendModeChange?.('auto');
    return sendMessage(text, [], 'auto');
  };

  const handleRejectPlanClick = () => {
    refocusAfterRejectRef.current = true;
    onRejectPlan?.();
  };

  useEffect(() => {
    if (!refocusAfterRejectRef.current) return;
    if (hasPendingPlan || isLoading) return;
    refocusAfterRejectRef.current = false;
    inputRef.current?.focus();
  }, [hasPendingPlan, isLoading]);

  // CAMBIO 4 — auto-envío del mensaje inyectado desde el overlay ("Completar
  // proyecto"). Sin cambios de lógica respecto al chat viejo.
  const injectedSentRef = useRef<string | null>(null);
  useEffect(() => {
    const msg = injectedMessage?.trim();
    if (!msg || isLoading) return;
    if (injectedSentRef.current === msg) return;
    injectedSentRef.current = msg;
    sendMessage(msg);
    onInjectedConsumed?.();
  }, [injectedMessage, isLoading]);

  // El historial VIVO para la re-verificación de DDLApprovalButton al click.
  const getMessages = () => messagesRef.current;

  // --- Derivación de qué tarjeta (si alguna) mostrar en 'listo' -------------
  //
  // La propuesta de DDL ejecutable es ÚNICA en todo el historial (garantía de
  // ddlProposalState) y sigue viva hasta que se resuelve, aunque hayan pasado
  // más turnos — por eso se busca en TODO `messages`, no sólo en el último
  // turno: una migración pendiente no debe "perderse de vista" sólo porque el
  // usuario pidió otra cosa mientras tanto.
  const executableProposal = useMemo(() => findExecutableProposal(messages), [messages]);
  const proposalMessage = executableProposal ? messages[executableProposal.messageIndex] : undefined;

  const lastAssistantIndex = messages.reduce(
    (acc, msg, idx) => (msg.role === 'assistant' ? idx : acc),
    -1
  );
  const lastAssistant = lastAssistantIndex >= 0 ? messages[lastAssistantIndex] : null;
  // K3: datos del negocio del turno actual (desde el último mensaje del usuario):
  // lo guardado y los pendientes de la
  // primera generación — que siguen ahí aunque después llegue "Migración aplicada".
  const turnStart = messages.reduce((acc, msg, idx) => (msg.role === 'user' ? idx + 1 : acc), 0);
  const turnMessages = messages.slice(turnStart);
  const savedMessage = turnMessages.find((m) => m.siteSaved && m.siteSaved.length > 0);
  const turnSaved = savedMessage ? savedMessage.siteSaved : undefined;
  const turnHasPending = turnMessages.some((m) => m.pendingData && m.pendingData.length > 0);
  // La tarjeta DDL sólo manda si la propuesta es del ÚLTIMO turno. Si viene de
  // uno anterior, manda el resultado nuevo y la migración queda como aviso
  // (PendingDdlNotice) — 2026-09-30, Samuel: "cuando hay que aplicar SQL no
  // cambia el modal".
  const proposalIsLatest = !!executableProposal && executableProposal.messageIndex === lastAssistantIndex;
  const olderPendingProposal = executableProposal && !proposalIsLatest ? executableProposal : null;

  // Campos "ricos" (filesModifiedCount, warning, cancelled, errorType) son
  // sólo de esta sesión — appendMessage persiste únicamente `content` (ver
  // comentario en ChatPersistenceService). Tras un refresh, el último mensaje
  // rehidratado no los trae, y por diseño eso cae a 'reposo': no se inventa
  // una tarjeta con datos que no están.
  // "Descartar" / "No aplicar": escribe el veredicto 'dismissed' en el chat y
  // quita los .sql del proyecto. No llama al runner ni a la base; sobrevive al
  // refresh (va en el contenido).
  const dismissProposal = (paths: string[]) => {
    setDdlReviewOpen(false);
    const content = buildOutcomeMessage({ outcome: OUTCOME_DISMISSED, paths }, getForgeLang());
    if (content) {
      appendMessage({ role: 'assistant', content });
      AIOrchestrator.removeProjectFiles(migrationFilesToRemove({ outcome: OUTCOME_DISMISSED, paths }));
    }
  };

  const hasResult =
    proposalIsLatest ||
    !!lastAssistant?.cancelled ||
    !!lastAssistant?.errorType ||
    !!lastAssistant?.warning ||
    lastAssistant?.filesModifiedCount !== undefined;

  const estado: 'reposo' | 'pensando' | 'listo' =
    hasPendingPlan || isLoading ? 'pensando' : hasResult ? 'listo' : 'reposo';

  const isBusy = isLoading;
  const { t } = useForgeLang();
  // K3: lo guardado del turno (Deshacer) y los pendientes (Llenar datos).
  const siteFactsCard = (
    <SiteFactsCard
      saved={turnSaved}
      showSavedText={!savedMessage?.reply}
      pending={turnHasPending ? sitePending : undefined}
    />
  );

  // Búho 3D de Wyrd (2026-10-13): lo que hace el sistema manda; si no hace
  // nada y el usuario teclea, escucha; a los 60 s sin actividad se duerme.
  // Al llegar un mensaje nuevo de la IA reacciona según la tarjeta que sale
  // (misma precedencia que la cadena de tarjetas de abajo).
  const finalReaction: 'success' | 'speaking' | 'error' | null =
    !lastAssistant ? null
      : executableProposal && proposalIsLatest ? 'speaking'
      : lastAssistant.cancelled ? null
      : lastAssistant.errorType ? 'error'
      : lastAssistant.reply ? 'speaking'
      : lastAssistant.warning ? 'error'
      : lastAssistant.filesModifiedCount !== undefined ? 'success'
      : 'speaking';
  const owlSeenAssistant = useRef(lastAssistant);
  useEffect(() => {
    if (isLoading || lastAssistant === owlSeenAssistant.current) return;
    owlSeenAssistant.current = lastAssistant;
    setOwlReaction(finalReaction);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastAssistant, isLoading]);
  useEffect(() => {
    if (!owlReaction) return;
    const next = owlReaction === 'success' ? 'speaking' : null;
    const ms = owlReaction === 'success' ? 2500 : owlReaction === 'error' ? 3000 : 2500;
    const id = window.setTimeout(() => setOwlReaction(next), ms);
    return () => window.clearTimeout(id);
  }, [owlReaction]);
  const owlActivity: OwlPhase = isLoading ? owlPhase : owlReaction ?? 'idle';
  // N2/9: con el selector de modo abierto el búho se esconde (su capa quedaba por encima del menú).
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const owl = useWyrdOwl(owlActivity);
  // Al cerrar el chat (AnimatePresence) el búho se desvanece CON él.
  const chatPresent = useIsPresent();
  const onOwlType = owl.onType;

  // Ancla: la tarjeta de MÁS ARRIBA de la pila (2026-10-19, Samuel: con dos o más
  // tarjetas se posaba en la de abajo) o, sin tarjeta, la barra. El aviso del
  // elemento seleccionado no es una tarjeta del turno (data-owl-skip).
  const hasTurnCard = hasPendingPlan || estado !== 'reposo' ||
    (!!lastAssistant && lastAssistant.content !== INITIAL_GREETING);
  const stackRef = useRef<HTMLDivElement>(null);
  const [owlAnchor, setOwlAnchor] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const card = hasTurnCard ? stackRef.current?.querySelector<HTMLElement>(':scope > .fc-pieza:not([data-owl-skip])') ?? (stackRef.current?.lastElementChild as HTMLElement | null) : null;
    const bar = inputRef.current?.closest('.typebar') as HTMLElement | null;
    const next = card ?? bar ?? null;
    if (next !== owlAnchor) setOwlAnchor(next);
  });
  const processTitle = phaseTitle ?? t(`chat.process.${mode}`);

  // Esc — prioridad: historial abierto > cancelar un run en curso. El menú de
  // modo se cierra solo (ModeSelector detiene la propagación de su propio Esc).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (historyOpen) { setHistoryOpen(false); return; }
      if (isLoading) onCancel?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [historyOpen, isLoading, onCancel]);

  return (
    <div className="forge-chat" data-estado={estado}>
      <div className={`fc-modal-layer ${typebarHidden ? 'fc-hidden' : ''}`}>
        <div className="fc-stack" ref={stackRef}>
          <CreditsBadge projectId={projectId} />
          {selectedElement && (
            <div className="fc-pieza" data-owl-skip style={{ padding: '8px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 12, color: 'var(--fc-texto-2)' }}>
                {t('chat.selected')} <span style={{ fontFamily: 'var(--fc-mono)', color: 'var(--crema)' }}>
                  &lt;{selectedElement.tagName.toLowerCase()}{selectedElement.className ? `.${selectedElement.className.split(' ')[0]}` : ''}&gt;
                </span>
              </span>
            </div>
          )}

          {olderPendingProposal && !hasPendingPlan && estado !== 'pensando' && (() => {
            // Sólo escribe el veredicto 'dismissed' en el chat y quita el .sql del
            // proyecto: no llama al runner ni a la base. Sobrevive al refresh.
            const dismiss = () => dismissProposal(olderPendingProposal.paths);
            // Con "Revisar" abierto, la tarjeta DDL trae Ocultar / Descartar en su
            // propia fila (2026-10-01) y la línea chica se esconde.
            return ddlReviewOpen ? (
              <DDLCard
                bodyText={proposalMessage ? stripDdlMarks(proposalMessage.content) : ''}
                warning={proposalMessage?.warning}
                suggestedAction={proposalMessage?.suggestedAction}
                onSuggestedAction={action => sendToBuild(action)}
                proposal={olderPendingProposal}
                projectId={projectId}
                isReadOnly={isReadOnly}
                isLoading={isLoading}
                getMessages={getMessages}
                onOutcome={content => { setDdlReviewOpen(false); appendMessage({ role: 'assistant', content }); }}
                filesCount={proposalMessage?.filesModifiedCount ?? 0}
                durationSeconds={proposalMessage?.durationSeconds ?? 0}
                steps={proposalMessage?.stepsSnapshot ?? []}
                completedCount={proposalMessage?.stepsSnapshot?.length ?? 0}
                onOpenHistory={() => setHistoryOpen(true)}
                hideHistory
                extraActions={
                  <PendingDdlActions
                    onHide={() => setDdlReviewOpen(false)}
                    onDismiss={dismiss}
                    disabled={isReadOnly || isLoading}
                  />
                }
              />
            ) : (
              <PendingDdlNotice
                paths={olderPendingProposal.paths}
                reviewOpen={false}
                onToggleReview={() => setDdlReviewOpen(true)}
                disabled={isReadOnly || isLoading}
                onDismiss={dismiss}
              />
            );
          })()}

          {projectId && !isReadOnly && !hasPendingPlan && estado !== 'pensando' && (
            <MissingSecretsCard projectId={projectId} checkKey={secretsCheck} disabled={isLoading} />
          )}

          {hasPendingPlan ? (
            <PlanCard
              steps={pendingPlanSteps!}
              onApprove={onApprovePlan}
              onReject={handleRejectPlanClick}
              onEdit={onEditPlan}
              onOpenHistory={() => setHistoryOpen(true)}
            />
          ) : estado === 'pensando' ? (
            <ProcessCard title={processTitle} promptEcho={lastSentText} lines={progressLines} />
          ) : estado === 'listo' ? (
            <>
            {/* Bucket 6 — funciona en el editor, pero aún no se puede publicar. */}
            {!lastAssistant?.errorType && !lastAssistant?.cancelled && (lastAssistant?.typeErrors?.length ?? 0) > 0 && (
              <TypeErrorsCard errors={lastAssistant!.typeErrors!} />
            )}
            {executableProposal && proposalIsLatest ? (
              <DDLCard
                bodyText={proposalMessage ? stripDdlMarks(proposalMessage.content) : ''}
                warning={proposalMessage?.warning}
                suggestedAction={proposalMessage?.suggestedAction}
                onSuggestedAction={action => sendToBuild(action)}
                proposal={executableProposal}
                projectId={projectId}
                isReadOnly={isReadOnly}
                isLoading={isLoading}
                getMessages={getMessages}
                onOutcome={content => appendMessage({ role: 'assistant', content })}
                filesCount={proposalMessage?.filesModifiedCount ?? 0}
                durationSeconds={proposalMessage?.durationSeconds ?? 0}
                steps={proposalMessage?.stepsSnapshot ?? []}
                completedCount={proposalMessage?.stepsSnapshot?.length ?? 0}
                onOpenHistory={() => setHistoryOpen(true)}
                // "No aplicar" en la migración del último pedido (2026-10-01, Samuel).
                extraActions={
                  <PendingDdlActions
                    onDismiss={() => dismissProposal(executableProposal.paths)}
                    disabled={isReadOnly || isLoading}
                    dismissLabel={t('chat.ddl.reject')}
                  />
                }
              />
            ) : lastAssistant?.cancelled ? (
              <CanceladoCard
                steps={lastAssistant.stepsSnapshot ?? []}
                completedCount={lastAssistant.stepsCompletedSnapshot ?? 0}
              />
            ) : lastAssistant?.errorType ? (
              <ErrorCard
                key={lastAssistantIndex}
                text={lastAssistant.content}
                errorDetail={lastAssistant.errorDetail}
              />
            ) : lastAssistant?.closeCard ? (
              <RetoqueCard
                key={lastAssistantIndex}
                text={lastAssistant.closeCard.failed ? '' : stripDdlMarks(lastAssistant.content)}
                card={lastAssistant.closeCard}
                steps={lastAssistant.stepsSnapshot ?? []}
                kinds={lastAssistant.stepKinds}
                seconds={lastAssistant.durationSeconds}
                disabled={isReadOnly || isLoading}
                onUndo={onUndo}
                onProbe={(goal) => sendMessage(`${TEST_PROBE_PREFIX}${goal}`)}
              />
            ) : lastAssistant?.reply ? (
              <RespuestaCard
                text={lastAssistant.content}
                onOpenHistory={() => setHistoryOpen(true)}
              />
            ) : lastAssistant ? (
              <ResumenCard
                key={lastAssistantIndex}
                warning={lastAssistant.warning ? {
                  text: lastAssistant.warning, kind: lastAssistant.warningKind,
                  suggestedAction: lastAssistant.suggestedAction, onSuggestedAction: (action) => sendToBuild(action),
                } : undefined}
                offer={lastAssistant.offer}
                isLoading={isLoading}
                onOffer={action => sendToBuild(action)}
                text={stripDdlMarks(lastAssistant.content)}
                filesCount={lastAssistant.filesModifiedCount ?? 0}
                durationSeconds={lastAssistant.durationSeconds ?? 0}
                steps={lastAssistant.stepsSnapshot ?? []}
                completedCount={lastAssistant.stepsSnapshot?.length ?? 0}
                onOpenHistory={() => setHistoryOpen(true)}
              />
            ) : null}
            {!lastAssistant?.errorType && !lastAssistant?.cancelled && siteFactsCard}
            </>
          ) : lastAssistant && lastAssistant.content !== INITIAL_GREETING ? (
            // Reposo con historial (p. ej. recién abierto el proyecto): el
            // último mensaje de la IA + acceso al historial completo.
            // K3: el cierre de la primera generación cae aquí (no trae conteo de
            // archivos): los pendientes van debajo.
            <>
              {lastAssistant.closeCard ? (
                <RetoqueCard
                  text={lastAssistant.closeCard.failed ? '' : stripDdlMarks(lastAssistant.content)}
                  card={lastAssistant.closeCard}
                  steps={lastAssistant.stepsSnapshot ?? []}
                  kinds={lastAssistant.stepKinds}
                  seconds={lastAssistant.durationSeconds}
                  disabled={isReadOnly || isLoading}
                  onUndo={onUndo}
                  onProbe={(goal) => sendMessage(`${TEST_PROBE_PREFIX}${goal}`)}
                />
              ) : (
              <UltimoMensajeCard
                text={stripDdlMarks(lastAssistant.content)}
                onOpenHistory={() => setHistoryOpen(true)}
                // El cierre de la primera generación (lo hecho + pendientes + preguntas) se lee completo.
                full={!!lastAssistant.questions?.length || !!lastAssistant.offer || lastAssistant.content.length <= 600 || isDdlOutcomeMessage(lastAssistant.content)}
                offer={lastAssistant.offer}
                onOffer={action => sendToBuild(action)}
                isLoading={isLoading}
              />
              )}
              {siteFactsCard}
            </>
          ) : null}
          {lastAssistant?.reconnect && !isLoading && (
            <div className="fc-pieza" data-testid="reconnect-card" style={{ padding: '10px 14px' }}>
              <button type="button" className="fc-btn" style={{ color: 'inherit', fontWeight: 600, textDecoration: 'underline' }}
                onClick={() => { const text = lastAssistant.reconnect ?? ''; setInput(text); try { sessionStorage.setItem('forge_chat_input', text); } catch { /* ignore */ } inputRef.current?.focus(); }}>
                {t('design.reconnect')}
              </button>
            </div>
          )}
        </div>

        {pickerOpen && projectId && (
          <div className="fc-stack">
            <AssetPicker
              projectId={projectId}
              excludeIds={attachments.flatMap((a) => (a.asset ? [a.asset.id] : []))}
              onPick={handlePickExisting}
              onClose={() => setPickerOpen(false)}
            />
          </div>
        )}

        <Typebar
          value={input}
          onChange={handleInputChange}
          onSend={handleSend}
          isBusy={isBusy}
          isCancelling={isCancelling}
          mode={mode}
          onModeChange={handleModeChange}
          onModeMenuOpenChange={setModeMenuOpen}
          inputRef={inputRef}
          attachments={attachments}
          onAttach={projectId && !isReadOnly ? handleAttach : undefined}
          onToggleReference={pointer && !isReadOnly ? handleToggleReference : undefined}
          onRemoveAttachment={handleRemoveAttachment}
          onPickExisting={projectId && !isReadOnly ? () => setPickerOpen(true) : undefined}
          onProbe={canProbe && !isReadOnly ? handleProbe : undefined}
          pointer={isReadOnly ? undefined : pointer}
        />
      </div>

      {/* Una sola capa flotante: se agarra de la tarjeta (esquina izquierda) o
          del centro de la barra; z 75 = sobre el chat (70), bajo el Historial (79). */}
      <WyrdOwlPerch
        ref={owl.ref}
        state={owl.state}
        anchor={owlAnchor}
        align={owlAnchor && owlAnchor.classList.contains('typebar') ? 'center' : 'left'}
        visible={chatPresent && !typebarHidden && !historyOpen && !modeMenuOpen}
        size={150}
        zIndex={75}
      />

      <HistoryOverlay
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
        messages={messages.filter(m => !(m.role === 'assistant' && m.content === INITIAL_GREETING))}
        projectName={projectName}
        returnFocusRef={inputRef}
      />
    </div>
  );
}
