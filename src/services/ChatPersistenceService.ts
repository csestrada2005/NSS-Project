import { SupabaseService } from './SupabaseService';
import type { Message } from '../components/chat/types';

// ---------------------------------------------------------------------------
// ChatPersistenceService — persistencia real del historial de chat de Wyrd.
//
// El chatHistory de Wyrd vive en useState de StudioEngine: sobrevive a la
// navegación dentro de la SPA (StudioEngine no remonta) pero muere en
// refresh/cierre. Este servicio lo respalda en la tabla `forge_chat_messages`
// de Supabase.
//
// IMPORTANTE: `forge_chat_messages` es la tabla de Wyrd Forge. NO confundir con
// `ai_studio_messages`, que pertenece a Nebu Studio — este servicio jamás la
// toca.
//
// Filosofía: la escritura es fire-and-forget con catch silencioso a log. Un
// fallo de guardado JAMÁS bloquea el chat. La tabla guarda TODO; la memoria
// (slice -30) y el contexto al pipeline (slice -10) siguen acotados aparte.
// ---------------------------------------------------------------------------

// Detalles de la tarjeta de resultado que sobreviven a recargar (2026-10-12):
// columna `meta` (jsonb). Lista cerrada: sólo lo que pinta una tarjeta.
// planSteps no entra: el plan pendiente no sobrevive a recargar (el turno muere).
const META_KEYS = [
  'warning', 'typeErrors', 'reply', 'errorType', 'errorDetail', 'suggestedAction',
  'actionLabel', 'filesModifiedCount', 'durationSeconds', 'cancelled',
  'stepsSnapshot', 'stepsCompletedSnapshot', 'retry', 'offer',
  'siteSaved', 'siteUndone', 'pendingData', 'questions', 'warningKind', 'stepKinds', 'closeCard',
] as const;
export type PersistedMeta = Partial<Pick<Message, typeof META_KEYS[number]>>;

/** Los detalles de `message` que se guardan, o null si no tiene ninguno. */
export function pickPersistedMeta(message: Partial<Message> | null | undefined): PersistedMeta | null {
  if (!message || typeof message !== 'object') return null;
  const meta: Record<string, unknown> = {};
  for (const key of META_KEYS) {
    if (message[key] !== undefined) meta[key] = message[key];
  }
  return Object.keys(meta).length > 0 ? (meta as PersistedMeta) : null;
}

// Fila que devuelve la lectura: {role, content} más los detalles guardados. Es
// asignable al Message de ChatInterface, así que StudioEngine puede setearla
// directamente en chatHistory. Mensajes de antes de `meta`: sólo texto.
export type PersistedChatMessage = { role: 'user' | 'assistant'; content: string } & PersistedMeta;

// Cuántos mensajes rehidratamos al abrir el proyecto.
const LOAD_LIMIT = 50;

export class ChatPersistenceService {
  /**
   * Inserta un mensaje DEFINITIVO en forge_chat_messages.
   *
   * Fire-and-forget: nunca hagas `await` de esto en una ruta que bloquee la UI.
   * Resuelve siempre (nunca rechaza) — cualquier error se traga a console.warn.
   * Persistir un mensaje jamás debe interrumpir el chat.
   *
   * Sólo persiste mensajes definitivos: el prompt del usuario al enviarse, la
   * respuesta final del assistant al cerrar el intent y los mensajes de sistema
   * visibles (cancelación, error de runtime). Los estados de progreso
   * transitorios ("Generando step 2/6…") NO llegan aquí.
   */
  static async persistMessage(
    projectId: string,
    role: 'user' | 'assistant',
    content: string,
    message?: Partial<Message>,
  ): Promise<void> {
    try {
      const supabase = SupabaseService.getInstance().client;
      const user = await SupabaseService.getInstance().getSessionUser();
      if (!user) return; // sin sesión no hay a quién atribuir el mensaje.

      const row = { project_id: projectId, user_id: user.id, role, content };
      const meta = pickPersistedMeta(message);
      let { error } = await supabase
        .from('forge_chat_messages')
        .insert(meta ? { ...row, meta } : row);
      // Sin la columna `meta` (migración aún no aplicada) el texto se guarda
      // igual: perder los detalles es aceptable, perder el mensaje no.
      if (error && meta) {
        console.warn('[ChatPersistenceService] persist with meta failed, retrying text only:', error.message);
        ({ error } = await supabase.from('forge_chat_messages').insert(row));
      }
      if (error) {
        console.warn('[ChatPersistenceService] persist failed:', error.message);
      }
    } catch (err) {
      console.warn('[ChatPersistenceService] persist threw:', err);
    }
  }

  /**
   * Lee los últimos LOAD_LIMIT mensajes del proyecto, ordenados por created_at
   * ascendente (los más antiguos primero) para rehidratar el chat en orden
   * cronológico natural.
   *
   * Devuelve [] ante cualquier fallo — la ausencia de historial nunca debe
   * romper la carga del proyecto.
   */
  static async loadRecent(projectId: string): Promise<PersistedChatMessage[]> {
    try {
      const supabase = SupabaseService.getInstance().client;
      // Tomamos los LOAD_LIMIT más RECIENTES (created_at desc) para no traer el
      // proyecto entero, y luego los invertimos a orden cronológico ascendente
      // para pintarlos como una conversación.
      const query = (columns: string) =>
        supabase
          .from('forge_chat_messages')
          .select(columns)
          .eq('project_id', projectId)
          .order('created_at', { ascending: false })
          .limit(LOAD_LIMIT);
      let { data, error } = await query('role, content, meta, created_at');
      // Sin la columna `meta`, el historial se carga como antes (sólo texto).
      if (error) {
        console.warn('[ChatPersistenceService] load with meta failed, retrying text only:', error.message);
        ({ data, error } = await query('role, content, created_at'));
      }

      if (error) {
        console.warn('[ChatPersistenceService] load failed:', error.message);
        return [];
      }
      if (!data) return [];

      // El select con columnas variables pierde el tipo de la fila.
      const rows = data as unknown as { role: string; content: string; meta?: unknown }[];
      return rows
        .slice()
        .reverse()
        .map((row) => ({
          ...pickPersistedMeta(row.meta as Partial<Message> | null),
          role: row.role as 'user' | 'assistant',
          content: row.content as string,
        }));
    } catch (err) {
      console.warn('[ChatPersistenceService] load threw:', err);
      return [];
    }
  }
}
