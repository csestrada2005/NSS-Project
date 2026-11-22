// ---------------------------------------------------------------------------
// Una corrida del Agente analista (sólo admin; la ruta de server.js ya verificó que quien llama es admin).
//   1. Revisa el límite (5 corridas en las últimas 24 h)  2. Lee el CRM  3. Aplica las reglas fijas  4. Quita lo ya «atendido»
//   5. Pide la lectura a la IA (si falla, el reporte sale igual con las reglas)  6. Guarda el reporte.
// Nunca modifica datos del CRM: lo único que escribe es el propio reporte. `db` y `ai` se inyectan para probarlo sin gastar nada.
// ---------------------------------------------------------------------------
import { buildFindings, dismissFilter, computeStats, buildAnalystPrompt, runsLeft, sortFindings, warningFindings, MAX_RUNS_PER_DAY } from './analyst.js';
import { gatherAnalystData } from './analystData.js';
import { computeCreditsFromTokens } from './credits.js';
import { loggerFor } from './errorLog.js';
const logError = loggerFor('crm');

const NOTHING = 'No encontré nada urgente ni fuera de lugar en lo que reviso. Todo en orden por ahora.';

export async function runAnalyst({ db, ai, userId, now = new Date() }) {
  const since = new Date(now.getTime() - 86_400_000).toISOString();
  const { data: recent, error: recentError } = await db.from('crm_analyst_reports').select('created_at').gte('created_at', since);
  if (recentError) return { status: 500, body: { error: 'No se pudo revisar el límite de corridas.' } };
  const limit = runsLeft((recent ?? []).map((r) => r.created_at), now);
  if (limit.left <= 0) return { status: 429, body: { error: 'LIMIT', limit: MAX_RUNS_PER_DAY, nextAt: limit.nextAt } };

  const { data, warnings } = await gatherAnalystData(db, now);
  const { data: dismissed } = await db.from('crm_analyst_dismissed').select('key');
  const findings = sortFindings([...dismissFilter(buildFindings(data), (dismissed ?? []).map((d) => d.key)), ...warningFindings(warnings)]);
  const stats = computeStats(data, findings);

  let summary = null;
  let aiStatus = 'failed';
  let tokensInput = 0;
  let tokensOutput = 0;
  if (findings.length === 0) {
    summary = NOTHING;                         // nada que priorizar: no se gasta la IA ni se le deja inventar problemas
    aiStatus = 'ok';
  } else {
    try {
      const reply = await ai(buildAnalystPrompt(findings, stats));
      tokensInput = Number(reply?.tokensInput) || 0;
      tokensOutput = Number(reply?.tokensOutput) || 0;
      if (reply?.text?.trim()) { summary = reply.text.trim(); aiStatus = 'ok'; }
    } catch (err) {
      logError('[analyst] AI call failed:', err?.message || err);
    }
  }

  const row = { created_by: userId, findings, summary, ai_status: aiStatus, tokens_input: tokensInput, tokens_output: tokensOutput,
    cost_usd: computeCreditsFromTokens(tokensInput, tokensOutput).totalCostUsd };
  const { data: saved, error: saveError } = await db.from('crm_analyst_reports').insert(row).select().single();
  if (saveError || !saved) {
    logError('[analyst] could not save report:', saveError);
    return { status: 500, body: { error: 'No se pudo guardar el reporte.' } };
  }
  return { status: 200, body: { report: saved, stats, runsLeft: limit.left - 1 } };
}

/** La llamada real a la IA (mismo modelo que los reportes de Novy). Lanza si no responde bien; runAnalyst lo tolera. */
export function anthropicAnalystAI(apiKey, { fetchImpl = fetch, timeoutMs = 60_000, model = 'claude-sonnet-4-6', maxTokens = 1500 } = {}) {
  return async ({ system, user }) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const response = await fetchImpl('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
        signal: ctrl.signal,
      });
      if (!response.ok) throw new Error(`Anthropic HTTP ${response.status}`);
      const json = await response.json();
      return { text: json.content?.find((c) => c.type === 'text')?.text ?? '', tokensInput: json.usage?.input_tokens ?? 0, tokensOutput: json.usage?.output_tokens ?? 0 };
    } finally {
      clearTimeout(timer);
    }
  };
}
