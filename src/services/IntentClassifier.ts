import { platformService } from './PlatformService';
import type { ProjectMemory } from './ProjectMemoryService';
import { PATTERN_SUMMARY } from './patterns/registry';
import { promptNeedsServer } from '../utils/serverLogicSignals.js';
import { cleanStatusLine } from '../utils/statusLine.js';
import { parseClassifierJson } from '../utils/classifierJson.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Intent {
  type:
    | 'new_feature'
    | 'modify_existing'
    | 'fix_bug'
    | 'style_change'
    | 'add_page'
    | 'database_change'
    | 'refactor'
    | 'question';
  affected_files: string[];
  needs_new_files: boolean;
  risk: 'low' | 'medium' | 'high';
  reasoning: string;
  /**
   * Frase corta para la tarjeta de progreso (2026-10-08, P2 de Samuel):
   * "Analizando si la foto sirve para la página". Opcional: sin ella la
   * tarjeta muestra la etapa genérica.
   */
  status_line?: string;
  requiredPatternIds?: string[];
  domain?: 'auth' | 'payments' | 'realtime' | 'forms' | 'data' | 'ui' | 'general';
  /**
   * Cuál de los cuatro caminos de default disparó, o `undefined` si la
   * clasificación fue normal. Los cuatro devuelven el MISMO DEFAULT_INTENT
   * —mismo type, mismo risk, mismo reasoning literal—, así que desde el objeto
   * retornado eran indistinguibles entre sí y de un 'modify_existing' legítimo.
   * Este marcador es la única diferencia observable; viaja hasta la columna
   * `classifier_default` de forge_intent_log (NULL = clasificación normal).
   */
  classifierDefault?: 'api_error' | 'invalid_type' | 'missing_risk' | 'parse_error';
  /**
   * Eje independiente del type: ¿esta petición necesita lógica que NO puede
   * vivir en el navegador (roles/permisos, API keys de terceros, envío de
   * email, agregación de datos, moderación de contenido)? Cualquiera de los
   * 8 types puede llevar needs_server=true.
   */
  needs_server: boolean;
  /** Una frase corta con el disparador que aplica, o '' si needs_server es false. */
  server_reason: string;
  /**
   * Candado de infraestructura (2026-10-16): por cada infraestructura que el
   * usuario PIDE, la frase exacta de su mensaje que lo pide. utils/infraLock.js
   * verifica que la cita esté tal cual; sin cita válida no se construye.
   */
  infraClaims?: { kind: string; quote: string; fragments?: string[] }[];
  /** Infraestructura útil que el usuario NO pidió: se ofrece al final, nunca se construye sola. */
  infraSuggestion?: { kind: string; feature: string } | null;
  /**
   * K3 (2026-10-17): datos de SU negocio que el mensaje da (teléfono, correo…),
   * copiados tal cual. Sólo una propuesta: el candado de utils/siteData.js
   * (verifiedChatFacts) los verifica contra el mensaje y Wyrd escribe site.json.
   */
  siteFacts?: Record<string, unknown> | null;
  /** El mensaje SÓLO da datos del negocio (no pide ningún otro cambio). */
  factsOnly?: boolean;
  /**
   * K3b (2026-10-18): contenido REAL que el mensaje da para una sección
   * (productos, historia, testimonios, equipo, preguntas frecuentes), citado
   * tal cual. utils/siteContent.js verifica la cita; sin cita válida, catálogo
   * e historia son borrador y testimonios/equipo/preguntas se omiten.
   */
  contentClaims?: { kind: string; quote: string }[];
  /** K4b: operaciones sobre los productos que PROPONE el clasificador (Wyrd las verifica contra el mensaje). */
  productOps?: Record<string, unknown>[];
}

const DEFAULT_INTENT: Intent = {
  type: 'modify_existing',
  affected_files: [],
  needs_new_files: false,
  risk: 'medium',
  reasoning: 'Could not classify intent; using safe default.',
  requiredPatternIds: [],
  domain: 'general',
  needs_server: false,
  server_reason: '',
};

/** `infra` del clasificador, con forma válida (el candado verifica las citas después). */
function readInfraClaims(raw: unknown): { kind: string; quote: string; fragments: string[] }[] {
  if (!Array.isArray(raw)) return [];
  const out: { kind: string; quote: string; fragments: string[] }[] = [];
  for (const c of raw as { kind?: unknown; quote?: unknown; fragments?: unknown }[]) {
    if (!c || typeof c !== 'object' || typeof c.kind !== 'string') continue;
    // 2026-10-22: `fragments` (esquema nuevo); la `quote` de siempre vale como un solo fragmento.
    const fragments = Array.isArray(c.fragments)
      ? c.fragments.filter((f): f is string => typeof f === 'string').map((f) => f.slice(0, 200)).slice(0, 8)
      : typeof c.quote === 'string' ? [c.quote.slice(0, 200)] : [];
    if (fragments.length > 0) out.push({ kind: c.kind, quote: fragments.join(' … '), fragments });
  }
  return out;
}

function readContentClaims(raw: unknown): { kind: string; quote: string }[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((c): c is { kind: string; quote: string } =>
      !!c && typeof c === 'object' && typeof (c as { kind?: unknown }).kind === 'string' && typeof (c as { quote?: unknown }).quote === 'string')
    .map((c) => ({ kind: c.kind, quote: c.quote.slice(0, 400) }));
}

function readProductOps(raw: unknown): Record<string, unknown>[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((o): o is Record<string, unknown> => !!o && typeof o === 'object' && typeof (o as { op?: unknown }).op === 'string').slice(0, 30);
}

function readSiteFacts(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === 'object' && !Array.isArray(raw) && Object.keys(raw).length > 0
    ? (raw as Record<string, unknown>)
    : null;
}

function readInfraSuggestion(raw: unknown): { kind: string; feature: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const { kind, feature } = raw as { kind?: unknown; feature?: unknown };
  return typeof kind === 'string' && typeof feature === 'string' && feature.trim()
    ? { kind, feature: feature.trim().slice(0, 80) }
    : null;
}

// ---------------------------------------------------------------------------
// IntentClassifier — single fast Haiku call
// ---------------------------------------------------------------------------

export class IntentClassifier {
  static async classify(
    prompt: string,
    memory: ProjectMemory,
    chatHistory: Array<{ role: string; content: string }> = [],
    signal?: AbortSignal,
    // Idioma de la frase de progreso (status_line): el de la interfaz.
    replyLanguage: 'Spanish' | 'English' = 'Spanish',
    // Modo Plan (2026-10-09, P2): pedir un plan o una propuesta es un cambio.
    planMode = false
  ): Promise<Intent> {
    const registrySummary = memory.component_registry
      .slice(0, 20)
      .map(c => `${c.name} (${c.path})`)
      .join(', ');

    const routeSummary = memory.route_map
      .map(r => `${r.path} → ${r.component}`)
      .join(', ');

    const recentHistory = chatHistory
      .slice(-4)
      .map(msg => `${msg.role.toUpperCase()}: ${msg.content}`)
      .join('\n');

    const systemPrompt = `You MUST respond with ONLY a valid JSON object. No markdown, no explanation, no code fences. Start your response with { and end with }.\n\nYou are an intent classifier for a React web builder AI.
Given a user prompt and project context, classify the intent and return ONLY a JSON object matching this TypeScript interface:

interface Intent {
  type: 'new_feature' | 'modify_existing' | 'fix_bug' | 'style_change' | 'add_page' | 'database_change' | 'refactor' | 'question';
  affected_files: string[];   // file paths likely to be modified
  needs_new_files: boolean;
  risk: 'low' | 'medium' | 'high';
  reasoning: string;          // one sentence explanation
}

INTENT TYPE NOTES:
new_feature: The user commands adding new UI functionality or content (components, sections, forms, widgets) to the app. This includes visual elements that display data on a page.
modify_existing: The user commands changing text, content, or behavior of something that already exists in the project, without creating new pages or components.
fix_bug: The user reports something broken, failing, or behaving incorrectly and wants it repaired.
style_change: The user requests purely visual changes — colors, palette, typography, spacing, rounding, layout appearance — with no content or logic changes.
add_page: The user requests a new page or route (e.g. an about page, a menu page), including wiring its navigation link.
database_change: The user commands creating, altering, or deleting DATABASE structures or stored data: tables with columns, schemas, SQL, or migration files (supabase/migrations/), including deleting migrations. When the user asks to add "a table for X" where X is business data (reviews, orders, users, products), treat it as a DATABASE table → database_change, even though the data could also be displayed in the UI. Only classify as new_feature or modify_existing when the user explicitly asks for a visual/UI element — using words like section, component, grid, page, display, or show — that merely presents data.
refactor: The user wants code restructured, split, or de-duplicated without changing visible behavior or appearance.
question: The user is asking for information, advice, an explanation, or a recommendation — they are NOT requesting a change to the project. An instruction to build or modify something is NEVER question, even when phrased with polite question syntax ('can you add...?'). For type=question always return affected_files=[], needs_new_files=false, risk="low".

SERVER-SIDE LOGIC (independent of type — a request can be any type AND also need server logic):
Output needs_server: true when fulfilling the request requires logic that must NOT run in the user's browser. Trigger cases:
(1) assigning, changing or checking user roles/permissions/admin status; inviting, disabling or deleting users;
(2) calling any third-party API that requires a secret key (AI/LLM APIs, payment providers, email senders);
(3) sending email or notifications;
(4) aggregating, summarising or analysing stored data across many rows (reports, monthly summaries);
(5) moderating, filtering or validating user-submitted content before it is stored.
Output needs_server: false for purely visual work, content edits, page creation, refactors, questions, and for plain table creation with no logic attached.
server_reason: one short sentence naming which trigger applies, or empty string when false.

Return ONLY valid JSON. No markdown fences, no explanation outside the JSON object.

AVAILABLE ARCHITECTURE PATTERNS: ${PATTERN_SUMMARY}

Additionally output these two fields in your JSON response:
* requiredPatternIds: string[] — select EVERY pattern ID from the list above whose code this request will need (up to 8; each build step receives only the ones for its own file). If none apply, return an empty array. Only use IDs exactly as listed above. Do not invent IDs.
* domain: one of 'auth' | 'payments' | 'realtime' | 'forms' | 'data' | 'ui' | 'general'
* infra: array of { "kind": "data" | "auth" | "payments" | "files" | "ai" | "email", "fragments": string[] } — ONLY infrastructure the USER PROMPT ASKS FOR: data = forms or bookings that must be saved, online orders, a database; auth = login, user accounts, an admin or client panel; payments = online payments, cart, checkout; files = users uploading or downloading documents; ai = an AI feature (chatbot, generated text); email = the site sending emails. "fragments" is a LIST of pieces of the USER PROMPT that ask for it. Each fragment is copied EXACTLY and contiguous from the USER PROMPT (2+ words), never paraphrased and never joined with words of your own. If the request is spread over two places of the prompt, give two fragments; NEVER glue them into one string with "y"/"and". Words used in another sense are NOT a request: "paneles solares", "cuenta con 20 años", "registro sanitario", "asistente dental", "roles de canela", "aceptamos tarjeta" (a fact about the shop, not online payments). If the prompt asks for none, return [].
* suggest: { "kind": same kinds, "feature": string } or null — ONE piece of infrastructure the user did NOT ask for but that this business would clearly benefit from (bookings for a restaurant or clinic, online orders for a bakery). "feature" is 2-6 words in ${replyLanguage} naming what the visitors could do online (e.g. "reservar mesa en línea"). null when nothing clearly fits or it was already asked for.
* facts: object or null — contact data of THE USER'S OWN BUSINESS that the USER PROMPT gives, each value copied EXACTLY as written: { "phone"?, "whatsapp"?, "email"?, "street"?, "city"?, "country"?, "hours"?: [{ "days", "open", "close" }], "social"?: { "instagram"?, "facebook"?, "tiktok"?, "x"?, "linkedin"?, "youtube"? } }. Only keys the prompt states; never guess or complete a value. "whatsapp" only when the prompt says WhatsApp. A correction ("no, es 222 765 4321") refers to the field the RECENT CHAT HISTORY just saved. Numbers that belong to someone else (a supplier, a friend, an example) are NOT the business's: leave them out. Delivery cost the business defines goes in "shipping": { "cost"?, "free_from"?, "confirm"?: true } — also in the very first request ("el envío cuesta $40" → cost "$40"; "envío gratis desde $300" → free_from "$300"; "envío gratis" → cost 0; "el envío se confirma por WhatsApp" → confirm true). When the prompt says the WhatsApp is the same number as the phone without writing it ("también es mi WhatsApp", "my WhatsApp is the same"), output "whatsapp": { "same_as": "phone" } (or "phone": { "same_as": "whatsapp" } the other way round). null when the prompt gives none.
* products: array — changes to THE BUSINESS'S OWN product list (its catalog/menu) that the USER PROMPT asks for, every value copied EXACTLY as written: { "op": "add", "name", "price"?, "category"?, "description"?, "variants"? } (ONE PER PRODUCT the prompt names as something the business sells, also in the very first request: "vendemos conchas y pan de masa madre" → two adds, "Conchas" and "Pan de masa madre"; "mis panes son concha, hogaza y pan de campo" → three); { "op": "edit", "match", "name"?, "price"?, "category"?, "description"? } ("cambia el precio de la concha a $15", "la hogaza ahora se llama hogaza de centeno", "la concha va en pan dulce" → category); sizes or flavors of ONE product go in "variants": [{ "name", "price"? }] on add/edit, also in the very first request — they are NOT separate products ("vendemos conchas de vainilla y chocolate" → ONE add "Conchas" with variants [{"name":"Vainilla"},{"name":"Chocolate"}]; "la concha tiene sabor vainilla y chocolate" → edit match "concha" variants [{"name":"Vainilla"},{"name":"Chocolate"}]; "la hogaza grande cuesta $80" → variants [{"name":"Grande","price":"$80"}]); removing one: "remove_variants": ["Chocolate"]; { "op": "remove", "match" }; { "op": "move", "match", "to": "first" | "last" | position number }; { "op": "photo", "match" } (the attached image is that product's photo); { "op": "describe", "match"? } (the user asks you to WRITE descriptions; no "match" = all products). "match" is the product name as the prompt says it. Never add a field the prompt does not state; never invent products. Asking to build or redesign a products section is NOT a product change. [] when none.
* facts_only: boolean — true when the prompt ONLY gives business data like that (contact data and/or product changes) and asks for no other change to the site.
* content: array of { "kind": "catalog" | "story" | "testimonials" | "team" | "faq", "quote": string } — ONLY when the USER PROMPT itself gives the REAL content of that section: the actual products ("vendemos bolillo, concha y telera"), the business's own history ("abrimos en 1998 con la receta de mi abuela"), real reviews with who said them, real team members, real questions with their answers. "quote" is the EXACT words copied from the prompt (the part with the content). Asking for the section without its content ("agrega testimonios", "una sección de productos") is NOT content: return []. If none, return [].
* status_line: string — a short progress phrase (max 9 words) in ${replyLanguage} saying what Wyrd is doing with THIS request, starting with a gerund, shown to the user while it works. It MUST name the concrete subject of the request (which section, which photo, which data, which theme) using the user's own words. Write your own phrase — never reuse the format examples. Format examples only (unrelated topics): "Comparando los horarios del gimnasio con el calendario", "Quitando el banner de rebajas del encabezado". No quotes, no trailing punctuation, no file names.`;

    const userMessage =
      `COMPONENT REGISTRY: ${registrySummary || 'none'}\n` +
      `ROUTES: ${routeSummary || 'none'}\n` +
      (recentHistory ? `RECENT CHAT HISTORY:\n${recentHistory}\n` : '') +
      (planMode
        ? 'MODE: PLAN — the user chose Plan mode: they want a plan to review and then build. Requests to ' +
          'propose, plan, suggest or "how would you improve…" something in the project are NOT question: ' +
          'classify them as the change they imply. Only pure information questions ("what font do we use?") ' +
          'stay question.\n'
        : '') +
      `USER PROMPT: ${prompt}`;

    try {
      const response = await platformService.callForgeChat({
        model: 'claude-haiku-4-5-20251001',
        // 2026-10-16 (Raw Paw): con 768 un pedido grande cortaba la respuesta a
        // media lista de archivos y se perdía TODA la clasificación.
        // K4b: la lista de operaciones de productos también viaja aquí.
        max_tokens: 2000,
        system: systemPrompt,
        messages: [{ role: 'user', content: userMessage }],
      }, signal);

      const data = await response.json();

      if (data.error) {
        console.warn('[IntentClassifier] API error:', data.error);
        return this.withServerBelt({ ...DEFAULT_INTENT, classifierDefault: 'api_error' }, prompt);
      }

      const text: string = data.content?.[0]?.text ?? '';
      const parsed = parseClassifierJson(text) as Partial<Intent> & { salvaged?: boolean };
      if (parsed.salvaged) {
        // Sólo vale el rescate si llegaron completos el tipo Y el riesgo; si no,
        // es una respuesta ilegible como antes ('parse_error').
        if (!parsed.type || !parsed.risk) {
          console.warn('[IntentClassifier] respuesta ilegible (sin tipo y riesgo completos) | raw text preview:', text.slice(0, 200));
          return this.withServerBelt({ ...DEFAULT_INTENT, classifierDefault: 'parse_error' }, prompt);
        }
        console.warn('[IntentClassifier] respuesta cortada: se rescataron', Object.keys(parsed).filter((k) => k !== 'salvaged').join(', '));
      }

      const VALID_TYPES = ['fix_bug', 'style_change', 'refactor', 'new_feature', 'modify_existing', 'add_page', 'database_change', 'question'];
      if (!parsed.type || !VALID_TYPES.includes(parsed.type)) {
        console.warn('[IntentClassifier] Invalid or missing type in response:', parsed.type, '| raw text preview:', text.slice(0, 200));
        return this.withServerBelt({ ...DEFAULT_INTENT, classifierDefault: 'invalid_type' }, prompt);
      }

      if (!parsed.risk) {
        console.warn('[IntentClassifier] Missing risk in response; using safe default.');
        return this.withServerBelt({ ...DEFAULT_INTENT, classifierDefault: 'missing_risk' }, prompt);
      }

      return this.withServerBelt({
        type: parsed.type,
        affected_files: Array.isArray(parsed.affected_files) ? parsed.affected_files : [],
        needs_new_files: parsed.needs_new_files ?? false,
        risk: parsed.risk,
        reasoning: parsed.reasoning ?? '',
        status_line: cleanStatusLine(parsed.status_line),
        requiredPatternIds: Array.isArray(parsed.requiredPatternIds) ? parsed.requiredPatternIds : [],
        domain: parsed.domain ?? 'general',
        needs_server: parsed.needs_server === true,
        server_reason: typeof parsed.server_reason === 'string' ? parsed.server_reason : '',
        infraClaims: readInfraClaims((parsed as { infra?: unknown }).infra),
        infraSuggestion: readInfraSuggestion((parsed as { suggest?: unknown }).suggest),
        siteFacts: readSiteFacts((parsed as { facts?: unknown }).facts),
        factsOnly: (parsed as { facts_only?: unknown }).facts_only === true,
        contentClaims: readContentClaims((parsed as { content?: unknown }).content),
        productOps: readProductOps((parsed as { products?: unknown }).products),
      }, prompt);
    } catch (e) {
      console.warn('[IntentClassifier] Failed to classify:', e);
      return this.withServerBelt({ ...DEFAULT_INTENT, classifierDefault: 'parse_error' }, prompt);
    }
  }

  /**
   * Cinturón determinista sobre needs_server (Cambio 2): OR entre lo que dijo
   * el LLM y promptNeedsServer(prompt) sobre el texto crudo. No sustituye al
   * LLM — se suma, para que needs_server siga funcionando aunque Haiku
   * devuelva error, tipo inválido, risk ausente, o un JSON que no parsea.
   * server_reason sólo se sobreescribe cuando el LLM no dio ninguna razón.
   */
  private static withServerBelt(intent: Intent, prompt: string): Intent {
    if (!promptNeedsServer(prompt)) return intent;
    return {
      ...intent,
      needs_server: true,
      server_reason: intent.server_reason || 'deterministic signal',
    };
  }
}
