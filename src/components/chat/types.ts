import type { Question } from '../../utils/questionQueue.js';
/**
 * Tipos compartidos entre ChatInterface.tsx y los subcomponentes de
 * src/components/chat/ — separados de ChatInterface.tsx para que las
 * tarjetas puedan importar estos tipos sin crear un ciclo de módulos con el
 * propio ChatInterface (que a su vez importa las tarjetas). ChatInterface.tsx
 * re-exporta ambos desde aquí, así que el import externo de StudioEngine.tsx
 * (`import { ChatInterface, type ChatPlanStep, type Message } from
 * '../components/ChatInterface'`) no cambia.
 */

import type { TypeIssue } from '../../services/PlatformService';
import type { SavedFact } from '../../utils/siteData.js';

/**
 * CIRUGÍA B1 — forma de un paso del plan tal como lo consume el chat.
 *
 * Declarado aquí, estructural, y NO importado de services/Architect: el chat
 * pinta lo que le llega y no debe acoplarse al módulo que genera el plan. Si el
 * BuildStep del Architect gana campos, este render sigue compilando.
 */
export interface ChatPlanStep {
  order: number;
  description: string;
  /** Resumen para el usuario en su idioma (Architect); si falta, se muestra `description`. */
  summary?: string;
  file_path: string;
  action: 'create' | 'modify' | 'delete';
}

// Los detalles de la tarjeta de resultado (warning, typeErrors, pasos,
// cancelado, error…) se guardan en forge_chat_messages.meta y vuelven al
// recargar: lista exacta en ChatPersistenceService (META_KEYS). planSteps no.
/** E4: lo que muestra la tarjeta de cierre de un retoque de sitio importado (se guarda con el mensaje y sobrevive a recargar). */
export interface CloseCard {
  /** Renglones «dónde · qué» (los del editor o, si no vinieron, las páginas tocadas). */
  changes: { where: string; what: string }[];
  /** Un renglón por cambio en la base, en la IA o en las cuentas. */
  extras: string[];
  /** Lo que la revisión de acomodo dejó mal, en palabras simples. */
  layout: string[];
  /** El retoque falló: una frase con lo que pasó; nada se guardó. */
  failed?: string;
  canUndo?: boolean;
  /** Hay pruebas declaradas: lo que probará «Probar el flujo». */
  testGoal?: string;
}

export interface Message {
  role: 'user' | 'assistant';
  content: string;
  /**
   * Plan ejecutado por el pipeline (plan lane). Efímero en sesión: appendMessage
   * persiste sólo `content`, así que tras un refresh el mensaje se rehidrata sin
   * plan — mismo trato que suggestedAction.
   */
  planSteps?: ChatPlanStep[];
  warning?: string;
  /**
   * Bucket 6 — errores de tipos que quedaron tras la segunda puerta del
   * Verifier: funciona en el editor pero Vercel no podría construirlo.
   * Se guarda en `meta` y sobrevive a recargar (2026-10-12).
   */
  typeErrors?: TypeIssue[];
  /**
   * El turno terminó con TEXTO de la IA (respuesta a una pregunta o pregunta de
   * aclaración), no con cambios: la tarjeta final muestra ese texto.
   */
  reply?: boolean;
  /** C2: texto que el botón «Reconectar» deja escrito en la caja del chat (no se envía solo). Solo de esta sesión. */
  reconnect?: string;
  errorType?: 'insufficient_credits' | 'compile_error' | 'generic';
  /**
   * Botón de la tarjeta de error (2026-10-16): 'chat' reenvía el mismo pedido;
   * 'first-generation' reintenta la primera generación con el brief guardado;
   * 'restart' vuelve a correr el brief con el mismo pedido.
   */
  retry?: 'chat' | 'first-generation' | 'restart';
  /**
   * Pregunta del final (2026-10-16, candado de infraestructura): "¿La creo?" /
   * "¿Quieres que tus clientes puedan reservar en línea?". El botón manda `action`.
   */
  offer?: { text: string; action: string; label: string; typed?: boolean };
  /** 2026-10-19: 'security' (permisos, claves) o 'attention' (pasos fallidos, despliegue…); sin valor = mensajes viejos. */
  warningKind?: 'security' | 'attention';
  /**
   * Cola de preguntas (2026-10-18, Samuel): las abiertas al final del mensaje (en
   * el texto, sin botón). El usuario contesta; el pipeline lee a cuál y actúa.
   */
  questions?: Question[];
  /**
   * K3 (2026-10-17): datos del negocio que este turno guardó en site.json desde
   * el mensaje (con su valor anterior: "Deshacer").
   */
  siteSaved?: SavedFact[];
  /** Este mensaje deshizo lo guardado del turno (la tarjeta ya no ofrece Deshacer). */
  siteUndone?: boolean;
  /** Primera generación: los datos que quedaron pendientes ("Llenar datos"). */
  pendingData?: string[];
  errorDetail?: string;
  suggestedAction?: string;
  // Etiqueta corta opcional para el botón de acción. Cuando está presente, el
  // botón muestra este texto en vez del prompt completo de `suggestedAction`
  // (que puede ser largo, p.ej. un error de runtime + stack). El onClick sigue
  // enviando `suggestedAction` íntegro al pipeline.
  actionLabel?: string;

  // --- Rediseño del modal de chat (2026-09-20) ---------------------------
  /** Cuántos archivos modificó este turno. Sólo en mensajes de éxito. */
  filesModifiedCount?: number;
  /** Cuánto tardó el turno, en segundos. Sólo en mensajes de éxito. */
  durationSeconds?: number;
  /** Este turno terminó porque el usuario canceló a mitad de camino. */
  cancelled?: boolean;
  /**
   * Las líneas de progreso EN VIVO de este turno (mismo lenguaje llano que se
   * mostró en la tarjeta de proceso), congeladas al terminar — es la fuente
   * del bloque colapsable "N pasos completados" de la tarjeta de resultado.
   * Se guarda en `meta` y sobrevive a recargar (2026-10-12).
   */
  stepsSnapshot?: string[];
  /** E4: tipo de cada paso de `stepsSnapshot` (mismo orden). */
  stepKinds?: string[];
  /** E4: tarjeta de cierre de un retoque de sitio importado. */
  closeCard?: CloseCard;
  /** Cuántas de `stepsSnapshot` llegaron a 'done'. */
  stepsCompletedSnapshot?: number;
}
