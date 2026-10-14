import { platformService, type SecurityFinding } from './PlatformService';
import { TRIAGE_SYSTEM, buildTriageMessage, decideTriage, type TriageDecision } from '../utils/securityTriage.js';

/**
 * Revisión previa de "Arreglar" en Seguridad (2026-10-14, opción A): UNA
 * llamada a la IA que decide qué se arregla, qué es intencional (aviso: se
 * ignora solo) y qué grave hay que preguntar. Va en su propio pedido, así que
 * se cobra como cualquier llamada (por tokens) y se cierra antes de que
 * empiece el arreglo. Si falla, todo se arregla como antes.
 */
export async function runSecurityTriage(
  projectId: string,
  findings: SecurityFinding[],
  files: Map<string, string>,
  describe: (f: SecurityFinding) => string,
  lang: string,
): Promise<TriageDecision> {
  platformService.beginIntent({ projectId });
  platformService.setIntentType('security_triage');
  try {
    const response = await platformService.callForgeChat({
      model: 'claude-sonnet-4-6',
      max_tokens: 3000,
      system: TRIAGE_SYSTEM,
      messages: [{ role: 'user', content: buildTriageMessage(findings, files, describe, lang) }],
    });
    const data = await response.json();
    return decideTriage(data?.content?.[0]?.text ?? '', findings);
  } catch (err) {
    console.warn('[SecurityTriage] revisión fallida, se arregla todo:', err);
    return decideTriage('', findings);
  } finally {
    await platformService.closeIntent();
  }
}
