import { GRANTABLE_ROLES } from './roleGrant.js';
import { createLimiter } from './formInbox.js';

// Modelos de las llamadas directas a Anthropic (/api/chat y /api/ai-action): UN solo lugar.
export const CHAT_MODEL_REPORT = process.env.CHAT_MODEL_REPORT || 'claude-sonnet-4-6';
export const CHAT_MODEL_FAST = process.env.CHAT_MODEL_FAST || 'claude-haiku-4-5-20251001';
export const AI_ACTION_MODEL = process.env.AI_ACTION_MODEL || 'claude-sonnet-4-6';

export const AI_LIMITS = { messages: 30, chars: 40_000, perUserDay: 200 };

export const isTeamRole = (role) => GRANTABLE_ROLES.includes(role);

/** shortcut: en memoria, se reinicia con cada despliegue; pasar a tabla si alguien lo aprovecha. Un solo contador por usuario para las dos rutas. */
export const aiDayLimit = createLimiter(AI_LIMITS.perUserDay, 24 * 3600_000);

/** @returns {{ ok: true } | { ok: false, error: string }} */
export function checkMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return { ok: false, error: 'messages must be a non-empty array' };
  if (messages.length > AI_LIMITS.messages) return { ok: false, error: `At most ${AI_LIMITS.messages} messages per call` };
  if (messages.some((m) => !m || (m.role !== 'user' && m.role !== 'assistant'))) return { ok: false, error: 'Invalid message role' };
  if (JSON.stringify(messages).length > AI_LIMITS.chars) return { ok: false, error: `At most ${AI_LIMITS.chars} characters per call` };
  return { ok: true };
}
