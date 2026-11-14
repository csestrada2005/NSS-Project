// El verbo de estado del chat de un sitio importado (B4.1). Antes siempre decía «Creando». Aquí solo se decide qué frase va en cada caso;
// el carril de proyectos generados conserva sus verbos de siempre (chat.verb.*).
import type { ForgeKey } from '@/i18n/forge/en';
import { TEST_PROBE_PREFIX } from './staticTestFlow';

/** retoque → «Pensando…» (luego van los pasos reales del servidor) · prueba → «Probando…» · arreglo (automático de B3 o botón «Arreglar») → «Arreglando…» */
export function staticVerbKey({ message, isFix = false, repair = false, testOn = true }: { message: string; isFix?: boolean; repair?: boolean; testOn?: boolean }): ForgeKey {
  if (repair || isFix) return 'studio.verb.fixing';
  if (testOn && message.startsWith(TEST_PROBE_PREFIX)) return 'studio.test.working';
  return 'studio.static.thinking';
}
