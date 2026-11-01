import { platformService } from './PlatformService';
import type { CompileErrorDetail, TypeIssue } from './PlatformService';
import { isAbortError } from '../utils/abort';
import { groupCompileErrors, labelForError } from '../utils/groupCompileErrors';
import type { RepairBatch } from '../utils/groupCompileErrors';
import {
  planDeterministicRestore,
  missingReferencedPaths,
  repairWriteScope,
  mergeRepairBlocks,
  absentFilesTelemetry,
} from '../utils/deterministicRestore';
import { planExportShapeFix } from '../utils/exportShapeFix';
import { planApostropheFix } from '../utils/apostropheFix';
import { findDanglingRefs, syntheticDanglingErrors } from '../utils/danglingRefs';
import type { DanglingRef } from '../utils/danglingRefs';
import { runTypeRepair } from '../utils/typeRepairLoop';
import { findColumnMismatches, findMissingPasswordRecovery, contractErrorMessage } from '../utils/columnContract';
import type { ColumnMismatch } from '../utils/columnContract';
import { findPublicFormIssues, fakeFallbackMessage, fixedFieldMessage, insertReadBackMessage } from '../utils/publicFormGuard.js';
import { findingInstruction } from '../utils/securityFix.js';
import { findValueMismatches, applyValueFixes, valueMismatchMessage } from '../utils/valueContract.js';
import type { PublicFormIssue } from '../utils/publicFormGuard.js';
import type { TypeRepairOutcome } from '../utils/typeRepairLoop';
import { allowedFromDesign, setHeroForm } from '../utils/heroForms.js';
import { lintFiles, lintCounts, autoFixButtons, autoFixFadedPhotos, autoFixOmittedSections, autoFixDraftCatalog, autoFixDuplicateCity, autoFixMapBlock, autoFixGridLayout, autoFixPalette, lintRepairMessage } from '../utils/directionLint.js';
import { renameJsxTsFiles } from '../utils/jsxInTs.js';
import { findingsToRepairs, findingCounts, describeFinding, REPAIRABLE, locate, isSevere, kitMetricKey, compareMeasurements, judgeRepairsByFile, measureRoutes } from '../utils/visualMeasure.js';
import { VisualReview } from './VisualReview';
import type { VisualFinding } from './VisualReview';

/**
 * N3 (2026-10-31, Samuel): la revisión visual (pinta la página en laptop y celular, mide y repara con IA) es lentísima y no se nota la
 * diferencia: apagada en los dos carriles (construcción y edición). Poner `true` la vuelve a encender sin tocar nada más.
 */
export const VISUAL_REVIEW_ENABLED = false;
import { cachedSystemBlocks } from './promptCache';
import { buildProjectContextPrefix, buildBlueprintBlock } from './promptRules';
import type { PatternSet } from './PatternRetriever';
import { auditLinks, linkRepairMessage } from '../utils/linkAudit.js';
import { checkProject, errorsOf, newErrors, unusedAssets, type CheckFinding } from '../utils/wyrdChecks.js';
import { assembleApp } from '../utils/appAssembler.js';
import type { DeclaredRoutes } from '../utils/appAssembler.js';
import { readModuleManifest, installedKinds, declaredRoutesOf } from '../utils/moduleMaterialize.js';
import { MODULES, MODULE_MANIFEST_PATH } from './modules/catalog.js';

/** Enlaces internos a rutas que el sitio no tiene (2026-10-20): se cambian a una ruta de la lista, o se quitan. */
const LINK_REPAIR_LABEL =
  'Internal link rule (a link or navigate() in the cited file goes to a route the site does not have: change ONLY the ' +
  'cited links to a route from the list in the message, or remove the link if none fits — do not invent routes and do not ' +
  'change anything else)';

/** Revisión automática del sitio (qa/WYRD_REFINADOR_Y_GENERADOR.md, C): se corrige solo lo citado. */
const CHECK_REPAIR_LABEL =
  'Site quality rule (each cited line is a concrete defect found by an automatic check: fix ONLY the cited defects exactly as ' +
  'the message says; do not change anything else, do not restyle, do not rename, do not touch files that are not cited)';

/** Tope de patrones en una reparación que recrea archivos (capa 3). */
const RECREATE_PATTERN_MAX_CHARS = 10000;

// ---------------------------------------------------------------------------
// CAMBIO 3 — ruteo de reparación por clase de error.
//
// Los errores de sintaxis y los de nombre import/export son fallos MECÁNICOS:
// un corchete que falta, un `import { Foo }` que no coincide con el export. Un
// modelo pequeño (Haiku) los repara con la misma fiabilidad y a una fracción
// del coste. El resto de clases (módulo no resuelto, referencia indefinida,
// declaración duplicada, error genérico) pueden requerir juicio sobre QUÉ debe
// existir, así que se quedan en Sonnet.
//
// Las etiquetas provienen de groupCompileErrors.labelForError (única fuente de
// clasificación), así que este ruteo se mantiene alineado con el batching.
// ---------------------------------------------------------------------------
const HAIKU_MODEL = 'claude-haiku-4-5-20251001';
const SONNET_MODEL = 'claude-sonnet-4-6';

/**
 * Etiqueta del lote de errores de TIPOS (segunda puerta, bucket 6). Va al
 * prompt de reparación como la "clase" del lote, así que dice qué se espera:
 * pasar `tsc` estricto sin amputar nada. No está en HAIKU_REPAIR_CLASSES: los
 * errores de tipos requieren juicio (qué prop falta, qué tipo es el correcto),
 * así que van a Sonnet.
 */
const TYPE_REPAIR_LABEL =
  'TypeScript type error (the project must pass strict `tsc`: add the missing prop/field to the ' +
  'SOURCE component or type instead of deleting its usage; unused locals/parameters may be ' +
  'removed or prefixed with _)';

/** Contrato código ↔ base (2026-10-13): corregir el CÓDIGO, no la migración. */
const DIRECTION_REPAIR_LABEL =
  'Art direction rule (the code breaks a rule of the project\'s art direction: fix ONLY the cited spots with the ' +
  'theme tokens — hsl(var(--brand-*)), var(--header-h), font-display/font-sans — without changing content or layout)';

// 2026-10-29 (medido en una pizzería: 8 llamadas, ≈$0,25 por generación): las reparaciones del revisor de dirección son
// ediciones acotadas («reescribe SOLO esta frase», «cambia este color»): van a Haiku. Los errores de tipos siguen en Sonnet.
const HAIKU_REPAIR_CLASSES = new Set<string>([
  'syntax error',
  'export/import name mismatch',
  DIRECTION_REPAIR_LABEL,
]);

/** Bloque D (2026-10-18): la página se cae al pintarse; se arregla la causa, no el diseño. */
const CRASH_REPAIR_LABEL =
  'Runtime crash (the page throws while rendering in the browser: fix the CAUSE in the cited file — a wrong prop type, ' +
  'undefined data or a missing import — without changing the content or the layout)';

/** Revisión visual (O-A, 2026-10-15): lo medido en la página pintada, en palabras. */
const VISUAL_REPAIR_LABEL =
  'Visual layout problem (measured on the RENDERED page at the stated screen size: fix ONLY the cited element so the ' +
  'problem disappears at that size — spacing, sizing, stacking or a background — without changing the text, the ' +
  'content or the rest of the layout)';

/** Resultado de la revisión visual (consola + marca del pedido). */
export interface VisualReviewReport {
  skipped?: string;
  /** La pestaña estaba oculta: la revisión corre al volver (StudioEngine). */
  deferred?: boolean;
  found: Record<string, number>;
  /** Hallazgos con origen en un kit, por pieza y versión (kit-escena-scrollscenes-1.1.0). */
  kits: Record<string, number>;
  repaired: number;
  remaining: Record<string, number>;
  ms: number;
  /**
   * 2026-10-18: la pestaña se ocultó ANTES de comprobar la reparación ya pagada.
   * Los archivos reparados (sólo los que cambiaron) quedan en espera: se miden al
   * volver, sin IA, y se aplican sólo si pasan la comprobación.
   */
  pendingRepair?: Record<string, string>;
}

type VisualMeasurement = {
  m: Awaited<ReturnType<typeof VisualReview.measure>>;
  oidMap: Record<string, string>;
  oidLines: Record<string, (number | null)[]>;
  at: (f: { owner: string | null }) => { path: string; line: number | null } | null;
};

/** Resultado del revisor por dirección (también va a forge_lint_runs). */
export interface DirectionLintReport {
  direction: string;
  found: Record<string, number>;
  autoFixed: number;
  repaired: number;
  remaining: Record<string, number>;
  /** 6D-4b: la portada quedó en una forma no permitida distinta de la elegida (el mensaje final lo dice). */
  heroMismatch?: { expected: string; detected: string };
}

const CONTRACT_REPAIR_LABEL =
  'Database contract error (the code uses a column or table the migrations do not create: fix the CODE ' +
  'to use the exact table, column names and values of the migration; do not rename things in the migration)';

/** Login sin recuperar contraseña (2026-10-14): AÑADIR lo que falta, sin quitar nada. */
const RECOVERY_REPAIR_LABEL =
  'Missing password recovery (the site has a login: ADD "Forgot your password?" and the /reset-password page; ' +
  'do not remove or rewrite anything else)';

/** Devuelve el modelo de reparación adecuado para una etiqueta de clase. */
function pickRepairModel(label: string): string {
  return HAIKU_REPAIR_CLASSES.has(label) ? HAIKU_MODEL : SONNET_MODEL;
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type RetryCallback = (attempt: number, errorSummary: string) => void;

export interface VerifyResult {
  success: boolean;
  error?: string;
  files: Map<string, string>;
  /** Fallo definitivo: el proyecto con lo generado (no compila), para el borrador. */
  draftFiles?: Map<string, string>;
  tokensInput?: number;
  tokensOutput?: number;
  /**
   * Archivo culpable del último intento fallido (el resultado de
   * identifyErrorFile en el intento final). Campo aditivo: los callers del
   * heavy lane lo ignoran; el simple lane lo usa para un mensaje honesto.
   */
  errorFile?: string | null;
  /**
   * Total de tryCompile ejecutados en este verify. Una pasada limpia a la
   * primera es 1; cada fixError seguido de recompilación suma 1. Campo aditivo
   * usado por los lanes para distinguir "compiló limpio" de "hubo reparación".
   */
  attempts: number;
  /**
   * Paths cuyo contenido en `files` difiere del original al terminar el verify
   * (steps del plan Y reparaciones fuera del plan). Vacío cuando el verify
   * falla, porque en ese caso `files` es el original intacto.
   */
  repairedFiles: string[];
  /**
   * Telemetría de reparación por lotes (CAMBIO 2). `totalErrors` suma todos los
   * errores que esbuild reportó a lo largo de los compiles fallidos;
   * `fixCalls` cuenta las llamadas LLM de reparación realmente emitidas. El
   * ahorro del batching es totalErrors − fixCalls (una cascada de 3 exports que
   * antes costaba 3 llamadas ahora cuesta 1).
   */
  totalErrors: number;
  fixCalls: number;
  /**
   * Paths que una reparación ESCRIBIÓ estando ausentes del proyecto al empezar
   * ese fix: recreaciones. Un path que además venía en `deletedPaths` es un
   * delete del plan que el repair revirtió — la recreación es la corrección del
   * plan, así que el caller debe sacarlo de sus borrados antes de persistir (si
   * no, el archivo recreado se vuelve a borrar en forge_files).
   */
  recreatedPaths: string[];
  /**
   * Paths que el verify RESTAURÓ de forma determinista desde `originalFiles`,
   * sin pasar por el modelo: el error citaba un módulo ausente que existía
   * antes de este intent, así que el plan lo borró de más y su contenido
   * EXACTO sigue disponible. Se distingue de `recreatedPaths` (contenido
   * inventado por el modelo bajo la regla 4, para módulos que nunca
   * existieron), pero tiene el mismo efecto sobre los borrados del caller: un
   * path restaurado deja de ser un borrado y debe salir de `deletedPaths`
   * antes de persistir.
   */
  restoredPaths: string[];
  /**
   * Referencias VIVAS a archivos borrados que el escaneo determinista post-delete
   * encontró en algún momento de este verify (ver `scanDanglingRefs`). Acumulativo
   * y sólo informativo: que aparezcan aquí NO significa que el verify fallara —
   * una ronda de repair puede haberlas descableado y el resultado seguir en verde.
   * Alimentan el sufijo [DANGLING_REF:...] del intent log, cuyo objetivo es medir
   * la frecuencia real del diff de descableado incompleto.
   */
  danglingRefs: DanglingRef[];
  /**
   * Segunda puerta (bucket 6): resultado de la revisión de tipos sobre el
   * proyecto ya en verde. 'errors' = compila y funciona en el editor pero
   * `tsc -b` (Vercel) todavía falla; 'unavailable' = no se pudo revisar.
   * Ausente cuando el verify falla.
   */
  typeCheck?: 'clean' | 'errors' | 'unavailable';
  /** Errores de tipos que quedaron tras el arreglo automático y la reparación. */
  typeErrors?: TypeIssue[];
}

// ---------------------------------------------------------------------------
// Verifier — compile-check loop with LLM-powered self-correction
// ---------------------------------------------------------------------------

export class Verifier {
  static async verify(
    modifiedFiles: Map<string, string>,
    originalFiles: Map<string, string>,
    onRetry?: RetryCallback,
    signal?: AbortSignal,
    // CAMBIO 1 — el tope de intentos es configurable: el plan lane conserva 3
    // (compile inicial + 2 rondas de reparación); el simple lane pasa 2, porque
    // una edición puntual sólo justifica una ronda de reparación por lotes.
    maxRetries: number = 3,
    // CAMBIO 1 (caching) — el design brief y el blueprint de esta generación.
    // Cuando llegan, las reparaciones Sonnet comparten byte-a-byte el prefijo
    // cacheado que escribieron el Architect y el Implementer, así que se sirven
    // desde cache_read en vez de re-facturarse como input fresco. Vacíos por
    // defecto: un caller que no los pase conserva el system prompt de hoy.
    designContext: string = '',
    blueprint: string = '',
    // Paths removed by executed 'delete' steps. Without them the rebuild below
    // resurrects every deleted file (it starts from the ORIGINAL map, where the
    // file still exists), so the compile — and everything downstream — would
    // still see a page the plan just deleted.
    deletedPaths: string[] = [],
    // Capa 3 (2026-10-12): si una reparación tiene que RECREAR un archivo,
    // recibe los patrones de su ruta, igual que el Implementer.
    patterns?: PatternSet
  ): Promise<VerifyResult> {
    const MAX_RETRIES = Math.max(1, maxRetries);
    // Compilar el proyecto COMPLETO con los cambios aplicados encima.
    // Compilar solo modifiedFiles causa "No entrypoint found" porque
    // main.tsx no suele estar entre los archivos modificados.
    let currentFiles = new Map<string, string>(originalFiles);
    for (const [path, content] of modifiedFiles) {
      currentFiles.set(path, content);
    }
    // Deletions are applied AFTER the merge: they are the one change that is
    // expressed by an absence, which the merge above cannot carry.
    for (const path of deletedPaths) {
      currentFiles.delete(path);
    }
    // JSX en un .ts nuevo (2026-10-16, Raw Paw): se renombra a .tsx sin IA antes
    // de compilar; la reparación con IA no puede cambiar extensiones.
    const preJsx = renameJsxTsFiles(currentFiles, originalFiles);
    if (preJsx.renamed.length > 0) {
      currentFiles = preJsx.files;
      console.log('[Verifier] JSX en .ts → .tsx (sin IA):', preJsx.renamed.map(([a, b]) => `${a} → ${b}`).join(', '));
    }
    let jsxFreeRetries = 0;

    // CAMBIO 2 — telemetría del batching, acumulada a lo largo de los intentos.
    let totalErrors = 0;
    let fixCalls = 0;
    // Medición (2026-10-01): dónde se va el tiempo de verify (camino simple
    // 13–35 s vs plan ~5.5 s). Sólo mide.
    let compileMs = 0;
    let compileCount = 0;
    let typeMs = 0;
    const verifyStart = Date.now();
    // Paths que una reparación escribió estando ausentes (recreaciones). Los
    // deletes se aplican UNA sola vez, arriba, y el bucle no vuelve a tocarlos:
    // un archivo recreado por el repair sobrevive dentro del verify. Lo que hay
    // que impedir es que el caller lo re-borre al persistir, y para eso viaja
    // en el resultado.
    const recreatedPaths: string[] = [];
    // Paths restaurados byte-a-byte desde `originalFiles` antes de llamar al
    // modelo (el plan los borró de más). Se acumulan aparte de las
    // recreaciones: el descuento de borrados del caller aplica a ambos, pero
    // la telemetría debe poder decir cuál fue determinista y cuál la escribió
    // el modelo.
    const restoredPaths: string[] = [];
    // Pares (borrado -> superviviente) que el escaneo post-delete detectó en
    // CUALQUIER intento, aunque una ronda posterior los descablease. Es la
    // medida de frecuencia del diff incompleto, no el estado final.
    const danglingRefs: DanglingRef[] = [];

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      // Cancelación: si el run fue abortado, no arrancamos otro compile ni fix.
      // Propagamos como AbortError para que el caller lo distinga de un fallo de
      // compilación y NO persista ni lance fixes post-cancelación.
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');

      const compileStart = Date.now();
      const result = await this.tryCompile(currentFiles, signal);
      compileMs += Date.now() - compileStart;
      compileCount++;

      // ------------------------------------------------------------------
      // ESCANEO DETERMINISTA DE REFERENCIAS POST-DELETE — la puerta al verde.
      //
      // esbuild no reporta identificadores no definidos: un descableado a
      // medias (el import de Menu se fue, `<Menu />` se quedó) compila LIMPIO y
      // revienta en runtime con "Menu is not defined". El compile verde no es
      // por tanto evidencia suficiente de que un delete quedó bien descableado,
      // así que antes de dar verde se comprueba, sin modelo y sin red, que
      // ningún superviviente siga apuntando a lo que este intent borró.
      //
      // Sólo se ejecuta sobre un compile EXITOSO: mientras hay errores reales,
      // ésos mandan y el recompile del siguiente intento vuelve a pasar por aquí.
      // ------------------------------------------------------------------
      const dangling = result.success
        ? this.scanDanglingRefs(deletedPaths, currentFiles, originalFiles)
        : [];
      for (const ref of dangling) {
        if (!danglingRefs.some((r) => r.deleted === ref.deleted && r.survivor === ref.survivor)) {
          danglingRefs.push(ref);
        }
      }

      if (result.success && dangling.length === 0) {
        // SEGUNDA PUERTA (bucket 6) — el proyecto ya compila; ahora los tipos,
        // como `tsc -b` en Vercel. Nunca empeora el resultado (ver
        // typeRepairLoop): parte de esta versión en verde y sólo la cambia por
        // otra que también compila y tiene menos errores. Las rondas de tipos
        // siguen la proporción del lane: plan 3 intentos → 2 rondas, simple
        // 2 → 1.
        const typeStart = Date.now();
        const typed = await this.typePhase(
          currentFiles, originalFiles, signal, designContext, blueprint,
          new Set(restoredPaths), Math.max(0, MAX_RETRIES - 1)
        );
        typeMs += Date.now() - typeStart;
        const sec = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
        console.log(`[Verifier] tiempos | compilar ${sec(compileMs)} (${compileCount}×) · tipos ${sec(typeMs)} · ` +
          `reparar ${sec(Date.now() - verifyStart - compileMs - typeMs)} · total ${sec(Date.now() - verifyStart)}`);
        currentFiles = typed.files;
        fixCalls += typed.fixCalls;
        console.log('[Verifier] telemetry | totalErrors:', totalErrors, '| fixCalls:', fixCalls,
          '| saved:', Math.max(0, totalErrors - fixCalls),
          absentFilesTelemetry(restoredPaths, recreatedPaths),
          '| types:', typed.status, typed.errors.length, 'left,', typed.autoFixed, 'auto-fixed,',
          typed.rounds, 'rounds');
        return {
          success: true,
          files: currentFiles,
          attempts: attempt,
          repairedFiles: this.diffPaths(currentFiles, originalFiles),
          totalErrors,
          fixCalls,
          recreatedPaths,
          restoredPaths,
          danglingRefs,
          typeCheck: typed.status,
          typeErrors: typed.errors,
        };
      }

      // CAMBIO 2 — cancelación durante el compile: si la señal se abortó mientras
      // corría tryCompile, NO contamos el intento como un fallo de compilación ni
      // disparamos el retry-handler (onRetry pinta "Fixing compile error…"). Se
      // intercepta ANTES del conteo de retries y de cualquier mensaje de fallo,
      // propagando el AbortError para que el caller cierre como cancelado.
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');

      // Un compile en verde con referencias colgantes NO es un verde: se trata
      // como fallo de verificación con errores SINTÉTICOS, y a partir de aquí
      // recorre exactamente el mismo camino que un error de esbuild (batching,
      // repair, recompile). Si el ciclo agota intentos, el fail-closed de
      // siempre: `files: originalFiles` y el caller no persiste los deletes.
      const synthetic: CompileErrorDetail[] = dangling.length > 0
        ? syntheticDanglingErrors(dangling)
        : [];
      if (synthetic.length > 0) {
        console.warn('[Verifier] dangling_refs=[' +
          dangling.map((r) => `${r.deleted}->${r.survivor}`).join(',') +
          '] (compile was green; deleted file still referenced — refusing to pass verify)');
      }

      const errorMsg = synthetic.length > 0
        ? synthetic.map((e) => e.message).join(' | ')
        : (result.error ?? 'Unknown compilation error');
      const errorDetail = synthetic.length > 0
        ? synthetic[0]
        : (result.errorDetail ?? null);

      // Lista COMPLETA de errores de este compile (esbuild los entrega todos).
      // Fallback: si el servidor no propagó la lista, usamos el errorDetail
      // singular; y si tampoco existe, sintetizamos uno del texto plano.
      const errorList: CompileErrorDetail[] =
        synthetic.length > 0
          ? synthetic
          : result.errorDetailList && result.errorDetailList.length > 0
            ? result.errorDetailList
            : errorDetail
              ? [errorDetail]
              : [{ message: errorMsg, file: null, line: null, lineText: null }];
      totalErrors += errorList.length;

      // Resolver de antemano el archivo culpable para poder loguearlo por intento.
      const errorFile = this.identifyErrorFile(errorMsg, errorDetail, currentFiles);
      console.log('[Verifier] attempt', attempt, '| errors:', errorList.length,
        '| first error file:', errorFile ?? 'UNKNOWN');

      // Respaldo: el compilador se queja de JSX en un .ts nuevo → .tsx y se vuelve
      // a compilar sin gastar un intento (como mucho 3 veces).
      const jsxFix = renameJsxTsFiles(currentFiles, originalFiles, { errorFile, errorMessage: errorMsg });
      if (jsxFix.renamed.length > 0 && jsxFreeRetries < 3) {
        jsxFreeRetries++;
        currentFiles = jsxFix.files;
        console.log('[Verifier] JSX en .ts → .tsx (sin IA, tras el error):', jsxFix.renamed.map(([a, b]) => `${a} → ${b}`).join(', '));
        attempt--;
        continue;
      }

      onRetry?.(attempt, errorMsg.slice(0, 200));

      if (attempt === MAX_RETRIES) {
        console.log('[Verifier] telemetry | totalErrors:', totalErrors, '| fixCalls:', fixCalls,
          '| saved:', Math.max(0, totalErrors - fixCalls),
          absentFilesTelemetry(restoredPaths, recreatedPaths), '| result: FAILED');
        // Fallo definitivo: devolvemos el original intacto, así que no hay
        // reparaciones persistibles (repairedFiles vacío).
        return {
          success: false,
          error: errorMsg,
          files: originalFiles,
          // F2-A (2026-10-16): lo generado, para guardarlo como borrador sin aplicar.
          draftFiles: currentFiles,
          errorFile,
          attempts: attempt,
          repairedFiles: [],
          totalErrors,
          fixCalls,
          recreatedPaths,
          restoredPaths,
          danglingRefs,
        };
      }

      // CAMBIO 2 — reparación POR LOTES: agrupar todos los errores por clase y
      // reparar cada clase en una sola llamada LLM (con los contenidos completos
      // de todos los archivos implicados). Una cascada de 3 exports = 1 llamada.
      const batches = groupCompileErrors(
        errorList,
        (path) => currentFiles.get(path),
      );

      if (batches.length === 0) {
        // Ningún error resolvió a un archivo reparable: caer al fix de archivo
        // único histórico (usa regex sobre el texto) como último recurso.
        const fixed = await this.fixError(
          errorMsg, errorDetail, currentFiles, signal, designContext, blueprint,
          new Set(restoredPaths)
        );
        if (fixed) {
          fixCalls += 1;
          currentFiles = fixed;
        }
        continue;
      }

      for (const batch of batches) {
        // RESTAURACIÓN DETERMINISTA — antes de pedirle nada al modelo.
        //
        // Si el módulo ausente que cita el error existía en `originalFiles`,
        // el plan lo borró de más y su contenido EXACTO sigue a mano: pedirle
        // al modelo que lo "recree" es tirar la fuente de la verdad y aceptar
        // una reinvención (rutas y dependencias que el original no tenía).
        // Lo reponemos tal cual y el fixBatch ya lo ve presente, así que sólo
        // los ausentes que NUNCA existieron llegan al modelo bajo la regla 4.
        const restore = planDeterministicRestore(batch, currentFiles, originalFiles);
        if (restore.restored.length > 0) {
          currentFiles = restore.files;
          for (const path of restore.restored) {
            if (!restoredPaths.includes(path)) restoredPaths.push(path);
          }
          console.log('[Verifier] restored_files=[' + restore.restored.join(',') +
            '] (deterministic, exact content from originalFiles)' +
            (restore.skipModel ? ' | batch repaired with no model call' : ''));
        }

        // La reposición resolvió TODOS los errores del lote: no queda nada que
        // reparar y la llamada al modelo deja de ser inútil para pasar a ser
        // peligrosa. El modelo recibiría un "Cannot resolve" cuya causa ya no
        // existe, sin bloque del módulo repuesto (ya está presente, así que no
        // entra en `missingRefs` ni en `known`) y con la regla 5 —quitar la
        // referencia— como única salida aparente. Saltamos el fix: el recompile
        // del siguiente intento es quien confirma la reparación.
        if (restore.skipModel) continue;

        // EXPORT CON OTRA FORMA (2026-10-08) — "No matching export in X for
        // import Y" con Y declarado en X (named vs default): una línea al final
        // de X, sin modelo. Una reescritura del modelo le cambiaba el diseño.
        const shape = planExportShapeFix(batch, currentFiles, restoredPaths);
        if (shape) {
          currentFiles = shape.files;
          console.log('[Verifier] arreglo sin IA:', shape.fixes.join(' · '));
          continue;
        }

        // APÓSTROFO SIN ESCAPAR (2026-10-12) — 'Earth's…' rompe el texto: una
        // barra en esa línea, sin modelo. Haiku reescribía el archivo entero.
        const apostrophe = planApostropheFix(batch, currentFiles, restoredPaths);
        if (apostrophe) {
          currentFiles = apostrophe.files;
          console.log('[Verifier] arreglo sin IA:', apostrophe.fixes.join(' · '));
          continue;
        }

        const before = currentFiles;
        const fixed = await this.fixBatch(
          batch, before, originalFiles, signal, designContext, blueprint,
          // Todo lo restaurado en este verify —no sólo en este lote— viaja como
          // protegido: la restauración es imborrable durante el resto del run.
          new Set(restoredPaths),
          patterns
        );
        fixCalls += 1;
        if (fixed) {
          const created = [...fixed.keys()].filter((p) => !before.has(p));
          for (const path of created) {
            if (!recreatedPaths.includes(path)) recreatedPaths.push(path);
          }
          if (created.length > 0) {
            console.log('[Verifier] repair recreated absent file(s):', created.join(', '));
          }
          currentFiles = fixed;
        }
      }
    }

    return {
      success: false,
      error: 'Max retries exceeded',
      files: originalFiles,
      attempts: MAX_RETRIES,
      repairedFiles: [],
      totalErrors,
      fixCalls,
      recreatedPaths,
      restoredPaths,
      danglingRefs,
    };
  }

  /**
   * Segunda puerta: revisión de tipos + arreglo automático + reparación con el
   * modelo, a través de runTypeRepair (que garantiza no empeorar). Aditiva y
   * fail-open: cualquier fallo que no sea una cancelación devuelve la entrada
   * intacta como 'unavailable'.
   */
  /**
   * Contrato código ↔ base (2026-10-13, Fisio Norte): si el código de este
   * pedido usa columnas o tablas que las migraciones no crean, UN intento de
   * reparación por el mismo camino que los errores de tipos (fixBatch, la
   * migración va adjunta como referencia porque el mensaje la cita). Si el
   * arreglo no compila, se descarta y queda lo de antes. Nunca lanza salvo
   * abort.
   */
  static async repairContract(
    files: Map<string, string>,
    originalFiles: Map<string, string>,
    changedPaths: string[],
    turnHasMigration: boolean,
    signal?: AbortSignal,
    designContext: string = '',
    blueprint: string = '',
  ): Promise<{ files: Map<string, string>; before: number; after: number; formIssues: PublicFormIssue[] }> {
    // rpcAllFiles (2026-10-27): si el pedido trae migración, las páginas que NO cambió también se revisan contra las firmas de las
    // funciones (una migración nueva puede cambiar la función que una página vieja llama: Pilates, crear_reserva).
    const opts = { onlyPaths: changedPaths, checkUnknownTables: turnHasMigration, rpcAllFiles: turnHasMigration };
    // Valores del formulario ≠ valores que la base acepta (2026-10-21, Pilates Brisa: mandaba "pilates-mat" y la función sólo
    // aceptaba "Pilates Mat"): lo que se puede leer se arregla SIN IA; lo demás va a la reparación de abajo.
    const valueFixed = applyValueFixes(files, findValueMismatches(files, changedPaths));
    if (valueFixed.size > 0) {
      files = new Map([...files, ...valueFixed]);
      console.log('[Verifier] valores del formulario ajustados a los que acepta la base (sin IA):', [...valueFixed.keys()].join(', '));
    }
    const valueMessages = new Map<string, string>();
    const valueLeft = (fs: Map<string, string>): ColumnMismatch[] =>
      findValueMismatches(fs, changedPaths).filter((m) => !m.fixKey).map((m) => {
        valueMessages.set(`${m.path}:${m.line}`, valueMismatchMessage(m));
        return { kind: 'value', path: m.path, line: m.line, table: m.fn, column: m.param, migration: '', known: m.closed } as ColumnMismatch;
      });
    const forms = (fs: Map<string, string>) => findPublicFormIssues(fs, { onlyPaths: changedPaths });
    // Formularios públicos (2026-10-21): sólo el respaldo falso de @/data se repara aquí (es código);
    // "debe ser función", update/delete público y "no verificable" se reportan (la función llega en la entrega 2).
    // + (B-2) un estatus que la base ya fija (default + política): se quita del formulario.
    const REPAIRABLE_FORM = new Set(['fake-fallback', 'send-fixed-field', 'insert-read-back']);
    const fallbacks = (fs: Map<string, string>): ColumnMismatch[] =>
      forms(fs).filter((i) => REPAIRABLE_FORM.has(i.kind)).map((i) => ({
        kind: i.kind === 'fake-fallback' ? 'fallback' : i.kind === 'insert-read-back' ? 'readback' : 'fixedfield', path: i.path, line: i.line,
        table: i.kind === 'fake-fallback' ? i.detail : i.table, column: i.kind === 'fake-fallback' ? null : i.detail, migration: '', known: [],
      }));
    const reported = (fs: Map<string, string>) => {
      const issues = forms(fs).filter((i) => !REPAIRABLE_FORM.has(i.kind));
      if (issues.length) console.warn('[Verifier] formularios públicos:', issues.map((i) => `${i.kind} ${i.path}:${i.line} ${i.table} ${i.detail}`).join(' | '));
      return issues;
    };
    // + login sin "¿Olvidaste tu contraseña?" (2026-10-14): misma reparación, un intento.
    const check = (fs: Map<string, string>) => [...findColumnMismatches(fs, opts), ...findMissingPasswordRecovery(fs), ...fallbacks(fs), ...valueLeft(fs)];
    const mismatches = check(files);
    if (mismatches.length === 0) return { files, before: 0, after: 0, formIssues: reported(files) };
    console.warn('[Verifier] contrato código↔base:', mismatches.map((m) => `${m.path}:${m.table}.${m.column ?? '(tabla)'}`).join(', '));
    try {
      const details: CompileErrorDetail[] = mismatches.map((m) => ({
        message: m.kind === 'fallback'
          ? fakeFallbackMessage({ path: m.path, line: m.line, detail: m.table })
          : m.kind === 'readback'
            ? insertReadBackMessage({ path: m.path, line: m.line, table: m.table })
          : m.kind === 'fixedfield'
            ? fixedFieldMessage({ path: m.path, line: m.line, table: m.table, detail: m.column ?? '' })
            : m.kind === 'value'
              ? valueMessages.get(`${m.path}:${m.line}`) ?? contractErrorMessage(m)
              : contractErrorMessage(m),
        file: m.path,
        line: m.line,
        lineText: files.get(m.path)?.split('\n')[m.line - 1] ?? null,
      }));
      const isRecovery = (message: string) => (message ?? '').includes('no password recovery');
      const batches = groupCompileErrors(details, (p) => files.get(p), {
        classify: (message) => (isRecovery(message) ? 'recovery' : 'contract'),
        label: (message) => (isRecovery(message) ? RECOVERY_REPAIR_LABEL : CONTRACT_REPAIR_LABEL),
      });
      let current = files;
      for (const batch of batches) {
        const fixed = await this.fixBatch(batch, current, originalFiles, signal, designContext, blueprint);
        if (fixed) current = fixed;
      }
      if (current === files || !(await this.tryCompile(current, signal)).success) {
        console.warn('[Verifier] contrato: la reparación no compiló o no cambió nada; se conserva lo anterior');
        return { files, before: mismatches.length, after: mismatches.length, formIssues: reported(files) };
      }
      const after = check(current).length;
      console.log(`[Verifier] contrato reparado: ${mismatches.length} → ${after}`);
      return { files: current, before: mismatches.length, after, formIssues: reported(current) };
    } catch (e) {
      if (isAbortError(e)) throw e;
      console.error('[Verifier] contrato: la reparación falló', e);
      return { files, before: mismatches.length, after: mismatches.length, formIssues: reported(files) };
    }
  }

  /**
   * Reparación de UNA migración con una función que un visitante puede ejecutar y el guard marcó grave
   * (2026-10-21). Un solo intento, una sola llamada: devuelve el SQL corregido o null si no sirve. Nunca
   * lanza salvo abort. El que llama vuelve a revisar y, si sigue grave, quita la función (respaldo A).
   * Se rechaza una respuesta que pierda alguna tabla de la migración original.
   */
  static async repairPublicFunctions(
    sql: string,
    findings: { kind: string; fn: string; detail?: string }[],
    signal?: AbortSignal,
    designContext: string = '',
    blueprint: string = '',
  ): Promise<string | null> {
    const list = findings
      .map((f) => findingInstruction({ kind: f.kind.replace(/-/g, '_'), table: f.fn, detail: f.detail }))
      .join('\n');
    const systemPrompt =
      'You are a PostgreSQL / Supabase security engineer. A migration has problems found by a security review ' +
      '(functions that anonymous website visitors can execute, status columns of tables visitors can insert into, or ' +
      'client-panel tables that need a policy so each client reads only their own rows). ' +
      'Rewrite ONLY what the problems list.\n' +
      'RULES for a function visitors can call: SECURITY DEFINER with "set search_path = public"; language plpgsql with $$ quoting; ' +
      'no dynamic SQL (no execute); never touch user_roles, the auth schema, grants or site settings; ONLY insert ' +
      '(on conflict (key) do nothing, then read the existing id; never update, delete or do update); validate every input ' +
      'and raise an exception on invalid data; return only the new id (uuid) or a boolean, never rows; the only grant to ' +
      'anon is "grant execute on function ... to anon" for that function.\n' +
      'Keep EVERYTHING else in the file exactly as it is (every table, policy, index). Keep the function names and parameter names ' +
      'so the website code that calls them keeps working.\n' +
      'OUTPUT: the COMPLETE corrected migration file, no markdown fences, no explanation.';
    const userMessage = `PROBLEMS FOUND:\n${list}\n\nMIGRATION FILE:\n${sql}`;
    const stablePrefix = (designContext || blueprint) ? buildProjectContextPrefix(designContext) : '';
    try {
      const response = await platformService.callForgeChat({
        model: SONNET_MODEL,
        max_tokens: 8192,
        system: cachedSystemBlocks(stablePrefix, buildBlueprintBlock(blueprint), systemPrompt),
        messages: [{ role: 'user', content: userMessage }],
      }, signal);
      const data = await response.json();
      console.log('[Verifier] repairPublicFunctions usage:', data.usage?.input_tokens ?? 0, 'in /', data.usage?.output_tokens ?? 0, 'out');
      if (data.error) return null;
      const raw: string = data.content?.[0]?.text ?? '';
      const fixed = (raw.match(/```(?:sql|pgsql|postgresql)?\s*([\s\S]*?)```/)?.[1] ?? raw).trim();
      const tables = (text: string) => new Set([...text.matchAll(/\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?([\w."]+)/gi)].map((m) => m[1].toLowerCase()));
      const before = tables(sql);
      const after = tables(fixed);
      if (fixed.length === 0 || [...before].some((t) => !after.has(t))) return null;
      return fixed;
    } catch (e) {
      if (isAbortError(e)) throw e;
      console.error('[Verifier] repairPublicFunctions falló', e);
      return null;
    }
  }

  /**
   * Revisor por dirección (2c, 2026-10-15). UNA vez al final de la construcción:
   * arreglo sin IA de los radios de botón y de las fotos apagadas → una sola
   * reparación para lo demás, de a un archivo por llamada
   * → una pasada más del revisor. Lo que quede se anota; no se vuelve a pedir.
   * Los avisos (cajitas) no se reparan.
   */
  static async repairDirection(
    files: Map<string, string>,
    originalFiles: Map<string, string>,
    changedPaths: string[],
    signal?: AbortSignal,
    designContext: string = '',
    blueprint: string = '',
    plannedForms: Record<string, string> = {},
  ): Promise<{ files: Map<string, string>; report: DirectionLintReport | null }> {
    const opts = { onlyPaths: changedPaths, plannedForms };
    const first = lintFiles(files, opts);
    if (!first.direction) return { files, report: null };
    const found = lintCounts(first.violations);
    if (first.violations.length === 0) {
      return { files, report: { direction: first.direction, found, autoFixed: 0, repaired: 0, remaining: {} } };
    }
    console.warn(`[lint] ${first.direction} · encontrado: ${JSON.stringify(found)}`);
    // 2026-10-19: colores de la paleta genérica → los de la marca, sin IA (antes: reparación pagada).
    const palette = autoFixPalette(files, changedPaths);
    const buttons = autoFixButtons(palette.files, changedPaths);
    const photos = autoFixFadedPhotos(buttons.files, changedPaths);
    // K3b: testimonios / equipo / preguntas frecuentes sin contenido del usuario → no se pintan.
    const omitted = autoFixOmittedSections(photos.files, changedPaths);
    // K3c: catálogo de ejemplo con más de 4 productos → los primeros 4.
    const catalog = autoFixDraftCatalog(omitted.files, changedPaths);
    // K3d: la ciudad aparte de una dirección que ya la incluye → se quita.
    const city = autoFixDuplicateCity(catalog.files, changedPaths);
    // El marco del mapa en su propio bloque (se esconde sin dirección real).
    const map = autoFixMapBlock(city.files, changedPaths);
    // Galería y tarjeta destacada con la forma de la dirección.
    const grid = autoFixGridLayout(map.files, changedPaths);
    const auto = { files: grid.files, fixed: palette.fixed + buttons.fixed + photos.fixed + omitted.fixed + catalog.fixed + city.fixed + map.fixed + grid.fixed };
    let current = auto.files;
    const afterAuto = lintFiles(current, opts).violations;
    const toRepair = afterAuto.filter((v) => !v.warn);
    if (toRepair.length > 0) {
      try {
        const details: CompileErrorDetail[] = toRepair.map((v) => ({
          message: lintRepairMessage(v),
          file: v.path,
          line: v.line,
          lineText: current.get(v.path)?.split('\n')[v.line - 1] ?? null,
        }));
        // De a un archivo (2026-10-15): en lote, la respuesta reescribía 4 archivos
        // enteros, topaba los 8192 tokens de salida y se perdía a medias. Los
        // tokens de salida son los mismos; la entrada repetida va en caché.
        const batches = groupCompileErrors(details, (p) => current.get(p), {
          classify: () => 'direction',
          label: () => DIRECTION_REPAIR_LABEL,
          maxFiles: 1,
        });
        let repaired = current;
        for (const batch of batches) {
          const fixed = await this.fixBatch(batch, repaired, originalFiles, signal, designContext, blueprint);
          if (fixed) repaired = fixed;
        }
        current = await this.keepCompilingRepairs(current, repaired, signal);
      } catch (e) {
        if (isAbortError(e)) throw e;
        console.error('[lint] la reparación falló', e);
      }
    }
    // Una sola pasada más: lo que quede se anota.
    let last = lintFiles(current, opts).violations.filter((v) => !v.warn);
    // 6D-4b: si la reparación de la portada no quedó y lo construido es OTRA forma permitida, DESIGN.md se corrige para que coincida;
    // si no está permitida, se avisa en el mensaje final. Una sola reparación, nunca en ciclo.
    let heroMismatch: { expected: string; detected: string } | undefined;
    // 4b-2b: si la reparación de una sección no quedó, se queda la forma construida (la tabla de DESIGN.md la dirá); solo se anota.
    for (const v of last.filter((x) => x.rule === 'section-form')) console.warn(`[Formas] la reparación no quedó en ${v.path}: se queda la construida (${v.text})`);
    last = last.filter((v) => v.rule !== 'section-form');
    const heroLeft = last.find((v) => v.rule === 'hero-form') as ({ expected?: string; detected?: string } & { rule: string }) | undefined;
    if (heroLeft?.detected && heroLeft.expected) {
      const md = current.get('DESIGN.md') ?? '';
      if (allowedFromDesign(md).includes(heroLeft.detected)) {
        current = new Map(current);
        current.set('DESIGN.md', setHeroForm(md, heroLeft.detected));
        console.log(`[Portada] la reparación no quedó y lo construido (${heroLeft.detected}) está permitido: DESIGN.md se corrige (esperada ${heroLeft.expected})`);
        last = last.filter((v) => v.rule !== 'hero-form');
      } else {
        heroMismatch = { expected: heroLeft.expected, detected: heroLeft.detected };
        console.warn(`[Portada] la reparación no quedó y lo construido (${heroLeft.detected}) NO está permitido (esperada ${heroLeft.expected}): se avisa`);
      }
    }
    const remaining = lintCounts(last);
    const report: DirectionLintReport = {
      direction: first.direction,
      found,
      autoFixed: auto.fixed,
      repaired: Math.max(0, toRepair.length - last.length),
      remaining,
      ...(heroMismatch ? { heroMismatch } : {}),
    };
    console.log(`[lint] ${report.direction} · sin IA ${report.autoFixed} · reparado ${report.repaired}/${toRepair.length}` +
      (last.length ? ` · queda ${JSON.stringify(remaining)}` : ''));
    return { files: current, report };
  }

  /**
   * Enlaces internos que van a una ruta que el sitio no tiene y que la revisión sin IA no pudo
   * corregir de forma inequívoca (2026-10-20). Cada archivo se repara por separado con la lista de
   * rutas del sitio; si no cabe ninguna, la IA quita el enlace. Sólo en proyectos armados por Wyrd.
   */
  static async repairLinks(
    files: Map<string, string>,
    originalFiles: Map<string, string>,
    signal?: AbortSignal,
    designContext: string = '',
    blueprint: string = '',
    onlyPaths?: string[],
  ): Promise<{ files: Map<string, string>; found: number; remaining: number }> {
    const manifest = readModuleManifest(files, MODULE_MANIFEST_PATH);
    if (!manifest) return { files, found: 0, remaining: 0 };
    const accounts = installedKinds(manifest, MODULES, { includePending: true }).has('auth');
    const table = (map: Map<string, string>) =>
      assembleApp(map, { accounts, routes: declaredRoutesOf(manifest) as DeclaredRoutes }).routes;
    const routes = table(files);
    // onlyPaths (ediciones rápidas): sólo los archivos que tocó el pedido; un enlace roto viejo no cuesta una llamada en cada edición.
    const scope = <T extends { file: string }>(list: T[]): T[] => (onlyPaths ? list.filter((p) => onlyPaths.includes(p.file)) : list);
    const first = scope(auditLinks(files, routes).needsAi);
    if (first.length === 0) return { files, found: 0, remaining: 0 };
    console.warn(`[links] ${first.length} enlace(s) a rutas que no existen → reparación con IA`);
    let current = files;
    try {
      const details: CompileErrorDetail[] = first.slice(0, 12).map((p) => ({
        message: linkRepairMessage(p, routes),
        file: p.file,
        line: p.line,
        lineText: files.get(p.file)?.split('\n')[p.line - 1] ?? null,
      }));
      const batches = groupCompileErrors(details, (p) => files.get(p), {
        classify: () => 'links',
        label: () => LINK_REPAIR_LABEL,
        maxFiles: 1,
      });
      let repaired = files;
      for (const batch of batches) {
        const fixed = await this.fixBatch(batch, repaired, originalFiles, signal, designContext, blueprint);
        if (fixed) repaired = fixed;
      }
      current = await this.keepCompilingRepairs(files, repaired, signal);
    } catch (e) {
      if (isAbortError(e)) throw e;
      console.error('[links] la reparación falló', e);
    }
    const remaining = scope(auditLinks(current, table(current)).needsAi).length;
    console.log(`[links] reparado ${Math.max(0, first.length - remaining)}/${first.length}` + (remaining ? ` · quedan ${remaining}` : ''));
    return { files: current, found: first.length, remaining };
  }

  /**
   * Revisión automática del sitio (wyrdChecks): los errores se le devuelven al generador, máximo `maxRounds` vueltas.
   * Después de cada vuelta se revisa TODO otra vez; si la vuelta metió errores que no había, se descarta y se para.
   * Nunca bloquea: devuelve lo que quedó para que el orquestador lo avise.
   */
  static async repairSiteChecks(
    files: Map<string, string>,
    originalFiles: Map<string, string>,
    signal?: AbortSignal,
    designContext: string = '',
    blueprint: string = '',
    maxRounds: number = 2,
  ): Promise<{ files: Map<string, string>; found: CheckFinding[]; remaining: CheckFinding[]; rounds: number; unused: string[] }> {
    let current = files;
    let findings: CheckFinding[];
    try {
      findings = checkProject(current);
    } catch (e) {
      // Un fallo del propio revisor nunca rompe una generación: se sigue sin revisar y queda en la consola.
      console.error('[Checks] el revisor falló (se sigue sin revisar)', e);
      return { files, found: [], remaining: [], rounds: 0, unused: [] };
    }
    const found = errorsOf(findings);
    // Avisos que no se mandan a corregir: los archivos subidos que el sitio no usa (se dicen al dueño).
    const unused = unusedAssets(findings);
    for (const name of unused) console.warn(`[Checks] aviso [asset-sin-usar] ${name}`);
    if (found.length === 0) return { files, found, remaining: [], rounds: 0, unused };
    console.warn(`[Checks] ${found.length} error(es) en el sitio generado`);
    for (const x of found) console.warn(`[Checks]   [${x.rule}] ${x.file}:${x.line} ${x.msg}`);
    let rounds = 0;
    for (let round = 1; round <= maxRounds; round++) {
      const errors = errorsOf(findings);
      if (errors.length === 0 || signal?.aborted) break;
      try {
        const details: CompileErrorDetail[] = errors.slice(0, 24).map((x) => ({
          message: `[${x.rule}] ${x.msg}`,
          file: x.file,
          line: x.line,
          lineText: current.get(x.file)?.split('\n')[x.line - 1] ?? null,
        }));
        const batches = groupCompileErrors(details, (p) => current.get(p), {
          classify: () => 'site-checks',
          label: () => CHECK_REPAIR_LABEL,
        });
        let repaired = current;
        for (const batch of batches) {
          const fixed = await this.fixBatch(batch, repaired, originalFiles, signal, designContext, blueprint);
          if (fixed) repaired = fixed;
        }
        rounds = round;
        const kept = await this.keepCompilingRepairs(current, repaired, signal);
        const after = checkProject(kept);
        const fresh = newErrors(findings, after);
        if (fresh.length > 0) {
          console.warn(`[Checks] vuelta ${round} descartada: metió ${fresh.length} error(es) nuevo(s)`);
          for (const x of fresh) console.warn(`[Checks]   nuevo [${x.rule}] ${x.file}:${x.line} ${x.msg}`);
          break;
        }
        current = kept;
        findings = after;
        console.log(`[Checks] vuelta ${round}: quedan ${errorsOf(after).length} de ${found.length}`);
      } catch (e) {
        if (isAbortError(e)) throw e;
        console.error('[Checks] la reparación falló (se conserva lo anterior)', e);
        break;
      }
    }
    const remaining = errorsOf(findings);
    for (const x of remaining) console.warn(`[Checks] sin corregir [${x.rule}] ${x.file}:${x.line} ${x.msg}`);
    return { files: current, found, remaining, rounds, unused };
  }

  /**
   * Revisión visual (O-A, 2026-10-15). Mide la página PINTADA en dos copias
   * invisibles (laptop y celular). Se reparan solos, una llamada por archivo:
   * primera pantalla, menú encimado, desborde lateral, texto cortado, texto
   * encimado (sobre texto o sobre un visual) e imágenes rotas. El contraste
   * sólo se reporta. Con origen en un kit sólo se repara en el sitio lo grave
   * (contenido inaccesible); el resto se registra con la versión del kit. Se
   * mide UNA vez más y la reparación se queda sólo si ningún grupo (tipo,
   * pantalla, archivo) subió y hay al menos un hallazgo menos. Pestaña oculta:
   * `deferred` (la corre StudioEngine al volver). Nunca en bucle.
   */
  static async reviewVisual(
    files: Map<string, string>,
    originalFiles: Map<string, string>,
    changedPaths: string[],
    signal?: AbortSignal,
    designContext: string = '',
    blueprint: string = '',
  ): Promise<{ files: Map<string, string>; report: VisualReviewReport | null }> {
    if (!VISUAL_REVIEW_ENABLED || !VisualReview.available()) return { files, report: null };
    if (document.visibilityState !== 'visible') {
      return { files, report: { deferred: true, found: {}, kits: {}, repaired: 0, remaining: {}, ms: 0 } };
    }
    const measure = (current: Map<string, string>) => this.measureFiles(current, signal);
    const repairable = (fs: VisualFinding[]) => fs.filter((f) => REPAIRABLE.includes(f.kind));
    let manifest: { pieces?: Record<string, { status: string; version?: string }> } | null = null;
    try { manifest = JSON.parse(files.get('src/kits/manifest.json') ?? 'null'); } catch { manifest = null; }
    const kitsOf = (fs: VisualFinding[]) => {
      const out: Record<string, number> = {};
      for (const f of fs) {
        const k = kitMetricKey(f, manifest);
        if (k) out[k] = (out[k] ?? 0) + 1;
      }
      return out;
    };
    try {
      const first = await measure(files);
      if (!first) return { files, report: null };
      const { m } = first;
      if (m.skipped) {
        if (m.hidden) return { files, report: { deferred: true, found: {}, kits: {}, repaired: 0, remaining: {}, ms: m.ms } };
        console.log(`[Visual] medición saltada: ${m.skipped}`);
        return { files, report: { skipped: m.skipped, found: {}, kits: {}, repaired: 0, remaining: {}, ms: m.ms } };
      }
      const found = findingCounts(m.findings);
      const kits = kitsOf(m.findings);
      console.log(`[Visual] laptop 1366×768 · celular 390×844 · ${m.findings.length} hallazgos ${JSON.stringify(found)} · ${(m.ms / 1000).toFixed(1)}s`);
      for (const f of m.findings) {
        const origin = f.kit ? ` · origen: kit (${f.kit})${REPAIRABLE.includes(f.kind) ? (isSevere(f) ? ' · grave: se repara en el sitio' : ' · se registra, no se repara') : ''}` : '';
        console.log(`[Visual]   ${describeFinding(f).es}${origin}`);
      }

      const details: CompileErrorDetail[] = findingsToRepairs(m.findings, first.oidMap, first.oidLines, { onlyPaths: changedPaths, files });
      const base = { found, kits, ms: m.ms };
      if (details.length === 0) {
        return { files, report: { ...base, repaired: 0, remaining: findingCounts(repairable(m.findings)) } };
      }
      // De a un archivo por llamada (como el revisor por dirección).
      const batches = groupCompileErrors(details, (p) => files.get(p), {
        classify: (msg: string) => (msg.startsWith('Visual review (page-crash)') ? 'crash' : 'visual'),
        label: (msg: string) => (msg.startsWith('Visual review (page-crash)') ? CRASH_REPAIR_LABEL : VISUAL_REPAIR_LABEL),
        maxFiles: 1,
      });
      let repaired = files;
      for (const batch of batches) {
        const fixed = await this.fixBatch(batch, repaired, originalFiles, signal, designContext, blueprint);
        if (fixed) repaired = fixed;
      }
      const keep = { files, report: { ...base, repaired: 0, remaining: findingCounts(repairable(m.findings)) } };
      const repairedPaths = [...repaired.keys()].filter((p) => repaired.get(p) !== files.get(p));
      if (repairedPaths.length === 0) return keep;
      // Una sola medición más (y a lo más otra si se quedan unos archivos y otros no).
      const second = await measure(repaired);
      if (second?.m.skipped && second.m.hidden) {
        // 2026-10-18: ya se pagó; no se tira. Se comprueba al volver a la pestaña.
        console.log(`[Visual] reparación en espera: la pestaña se ocultó antes de comprobarla (${repairedPaths.join(', ')})`);
        return { files, report: { ...keep.report, pendingRepair: Object.fromEntries(repairedPaths.map((p) => [p, repaired.get(p)!])) } };
      }
      if (!second || second.m.skipped) {
        console.warn(`[Visual] la reparación no se pudo volver a medir${second?.m.skipped ? ` (${second.m.skipped})` : ' (no compiló)'}: se conserva lo anterior`);
        return keep;
      }
      return this.settleRepairs(files, repaired, repairedPaths, first, second, measure, base);
    } catch (e) {
      if (isAbortError(e)) throw e;
      console.error('[Visual] la revisión falló (se conserva lo anterior)', e);
      return { files, report: null };
    }
  }

  /** Compila y mide en la copia invisible (nunca en la vista previa). */
  private static async measureFiles(current: Map<string, string>, signal?: AbortSignal): Promise<VisualMeasurement | null> {
    const compiled = await platformService.compileSrc(Object.fromEntries(current), signal);
    if (compiled.error || !compiled.html) return null;
    const m = await VisualReview.measure(compiled.html, signal, measureRoutes(current));
    const oidMap = compiled.oidMap ?? {};
    const oidLines = compiled.oidLines ?? {};
    return { m, oidMap, oidLines, at: (f: { owner: string | null }) => locate(f.owner, oidMap, oidLines) };
  }

  /**
   * Juicio archivo por archivo (2026-10-18, Samuel): se quedan los archivos cuya
   * reparación no empeoró nada; el que empeoró se descarta. Si se quedan unos y
   * otros no, esa combinación se mide UNA vez más antes de aplicarla. Nunca en bucle.
   */
  private static async settleRepairs(
    files: Map<string, string>,
    repaired: Map<string, string>,
    repairedPaths: string[],
    first: VisualMeasurement,
    second: VisualMeasurement,
    measure: (current: Map<string, string>) => Promise<VisualMeasurement | null>,
    base: { found: Record<string, number>; kits: Record<string, number>; ms: number },
  ): Promise<{ files: Map<string, string>; report: VisualReviewReport }> {
    const repairable = (fs: VisualFinding[]) => fs.filter((f) => REPAIRABLE.includes(f.kind));
    const kept = { files, report: { ...base, repaired: 0, remaining: findingCounts(repairable(first.m.findings)), ms: base.ms + second.m.ms } };
    const verdict = judgeRepairsByFile(first.m.findings, second.m.findings, first.at, second.at, repairedPaths);
    if (verdict.keep.length === 0) {
      console.warn(`[Visual] la reparación ${verdict.reason}: se conserva lo anterior`);
      return kept;
    }
    let final = repaired;
    let finalM = second;
    let ms = base.ms + second.m.ms;
    if (verdict.measureAgain) {
      final = new Map(files);
      for (const p of verdict.keep) final.set(p, repaired.get(p)!);
      const third = await measure(final);
      if (!third || third.m.skipped) {
        console.warn(`[Visual] ${verdict.reason}; lo demás no se pudo volver a medir: se conserva lo anterior`);
        return kept;
      }
      ms += third.m.ms;
      const cmp = compareMeasurements(first.m.findings, third.m.findings, first.at, third.at);
      if (!cmp.improved) {
        console.warn(`[Visual] ${verdict.reason}; sin ${verdict.revert.join(', ')} tampoco mejoró (${cmp.before} → ${cmp.after}): se conserva lo anterior`);
        return { ...kept, report: { ...kept.report, ms } };
      }
      console.log(`[Visual] se quedan ${verdict.keep.join(', ')} · descartado ${verdict.revert.join(', ')} (${verdict.reason})`);
      finalM = third;
    }
    const before = repairable(first.m.findings).length;
    const after = repairable(finalM.m.findings).length;
    const remaining = findingCounts(repairable(finalM.m.findings));
    console.log(`[Visual] reparado ${before - after}/${before}` + (after ? ` · queda ${JSON.stringify(remaining)}` : '') + ` · ${(ms / 1000).toFixed(1)}s de medición`);
    return { files: final, report: { ...base, repaired: before - after, remaining, ms } };
  }

  /**
   * Reparación en espera (2026-10-18): se mide lo de antes y lo reparado (sin
   * IA, en la copia invisible) y se aplica sólo lo que pasa el juicio por archivo.
   * `deferred`: la pestaña se volvió a ocultar; sigue en espera.
   */
  static async checkPendingRepair(
    files: Map<string, string>,
    candidate: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<{ files: Map<string, string>; report: VisualReviewReport | null }> {
    if (!VisualReview.available()) return { files, report: null };
    const deferred = { files, report: { deferred: true, found: {}, kits: {}, repaired: 0, remaining: {}, ms: 0 } as VisualReviewReport };
    if (document.visibilityState !== 'visible') return deferred;
    const measure = (current: Map<string, string>) => this.measureFiles(current, signal);
    const repaired = new Map(files);
    for (const [p, c] of Object.entries(candidate)) repaired.set(p, c);
    const repairedPaths = Object.keys(candidate).filter((p) => files.get(p) !== candidate[p]);
    try {
      const first = await measure(files);
      if (first?.m.skipped && first.m.hidden) return deferred;
      if (!first || first.m.skipped) return { files, report: null };
      const second = await measure(repaired);
      if (second?.m.skipped && second.m.hidden) return deferred;
      if (!second || second.m.skipped) return { files, report: null };
      const found = findingCounts(first.m.findings);
      return await this.settleRepairs(files, repaired, repairedPaths, first, second, measure, { found, kits: {}, ms: first.m.ms });
    } catch (e) {
      if (isAbortError(e)) throw e;
      console.error('[Visual] la reparación en espera falló (se conserva lo anterior)', e);
      return { files, report: null };
    }
  }

  private static async typePhase(
    files: Map<string, string>,
    originalFiles: Map<string, string>,
    signal: AbortSignal | undefined,
    designContext: string,
    blueprint: string,
    protectedPaths: ReadonlySet<string>,
    maxRounds: number
  ): Promise<TypeRepairOutcome> {
    const toObj = (m: Map<string, string>) => Object.fromEntries(m);
    try {
      return await runTypeRepair({
        files,
        typecheck: (fs, opts) => platformService.typecheck(toObj(fs), signal, opts),
        compile: async (fs) => (await this.tryCompile(fs, signal)).success,
        repair: async (fs, errors) => {
          const details: CompileErrorDetail[] = errors
            .filter((e) => e.file && fs.has(e.file))
            .map((e) => ({
              message: `${e.file}(${e.line ?? 0},${e.column ?? 0}): error TS${e.code}: ${e.message}`,
              file: e.file,
              line: e.line,
              lineText: e.line ? (fs.get(e.file!)?.split('\n')[e.line - 1] ?? null) : null,
            }));
          // Todos los errores de tipos en UN lote (partido sólo por los topes
          // de tamaño): una llamada por ronda, no una por forma de mensaje.
          const batches = groupCompileErrors(details, (p) => fs.get(p), {
            classify: () => 'typescript',
            label: () => TYPE_REPAIR_LABEL,
          });
          let current = fs;
          let calls = 0;
          for (const batch of batches) {
            const fixed = await this.fixBatch(
              batch, current, originalFiles, signal, designContext, blueprint, protectedPaths
            );
            calls += 1;
            if (fixed) current = fixed;
          }
          return { files: current === fs ? null : current, calls };
        },
        maxRounds,
        isAborted: () => !!signal?.aborted,
      });
    } catch (e) {
      if (isAbortError(e)) throw e;
      console.error('[Verifier] type phase failed (ignored):', e);
      return { status: 'unavailable', files, errors: [], unverifiable: [], autoFixed: 0, fixCalls: 0, rounds: 0 };
    }
  }

  /**
   * ESCANEO DE REFERENCIAS POST-DELETE — el hueco que el compilador no cubre.
   *
   * Para cada path que este intent borró y que sigue ausente del mapa (uno que
   * el repair ya restauró o recreó vuelve a estar presente y deja de ser un
   * borrado), busca en los supervivientes:
   *   (a) imports que resuelvan a ese path — vía candidatePathsFor, la misma
   *       política del plugin virtual del compilador; y
   *   (b) usos de los símbolos que el archivo borrado EXPORTABA, extraídos de
   *       su contenido en `originalFiles` de forma determinista, y sólo cuando
   *       el superviviente no tiene ninguna ligadura para ese nombre.
   *
   * Determinista: sin modelo, sin red. Envuelto en try/catch porque es un
   * guard aditivo — si el escaneo se rompiese, el verify debe seguir
   * comportándose como antes, nunca tumbar un intent por un fallo del guard.
   */
  private static scanDanglingRefs(
    deletedPaths: string[],
    files: Map<string, string>,
    originalFiles: Map<string, string>
  ): DanglingRef[] {
    if (!deletedPaths || deletedPaths.length === 0) return [];
    try {
      return findDanglingRefs(deletedPaths, files, originalFiles);
    } catch (e) {
      console.error('[Verifier] dangling-ref scan failed (ignored):', e);
      return [];
    }
  }

  /**
   * Paths de `files` cuyo contenido difiere del que tenían en `original`
   * (contenido distinto o archivo nuevo). Orden estable de inserción.
   */
  private static diffPaths(
    files: Map<string, string>,
    original: Map<string, string>
  ): string[] {
    const diff: string[] = [];
    for (const [path, content] of files) {
      if (!original.has(path) || original.get(path) !== content) {
        diff.push(path);
      }
    }
    return diff;
  }

  /**
   * Juicio por archivo de la reparación del lint (2026-10-18, Samuel): un archivo
   * que la IA rompió ya no tira las demás reparaciones pagadas. Primero todo junto
   * (una compilación); si no compila, se suma archivo por archivo y se queda cada
   * uno que compile con lo ya aceptado. Render dice cuál se descartó y por qué.
   */
  private static async keepCompilingRepairs(
    current: Map<string, string>,
    repaired: Map<string, string>,
    signal?: AbortSignal,
  ): Promise<Map<string, string>> {
    const changed = [...repaired.keys()].filter((p) => repaired.get(p) !== current.get(p));
    if (changed.length === 0) return current;
    if ((await this.tryCompile(repaired, signal)).success) return repaired;
    let accepted = current;
    for (const path of changed) {
      const candidate = new Map(accepted);
      candidate.set(path, repaired.get(path)!);
      const result = await this.tryCompile(candidate, signal);
      if (result.success) accepted = candidate;
      else console.warn(`[lint] la reparación de ${path} no compiló: se conserva lo anterior · ${(result.error ?? '').split('\n')[0].slice(0, 200)}`);
    }
    return accepted;
  }

  private static async tryCompile(
    files: Map<string, string>,
    signal?: AbortSignal
  ): Promise<{ success: boolean; error?: string; errorDetail?: CompileErrorDetail | null; errorDetailList?: CompileErrorDetail[] | null }> {
    try {
      console.log('[Verifier] COMPILING KEYS:', [...files.keys()]);
      const filesObj: Record<string, string> = {};
      for (const [path, content] of files) {
        filesObj[path] = content;
      }

      const result = await platformService.compileSrc(filesObj, signal);

      if (result.error) {
        return {
          success: false,
          error: result.error,
          errorDetail: result.errorDetail ?? null,
          errorDetailList: result.errorDetailList ?? null,
        };
      }

      return { success: true };
    } catch (e) {
      // Una cancelación durante el compile debe propagarse, no disfrazarse de
      // error de compilación (que dispararía un fixError post-cancelación).
      if (isAbortError(e)) throw e;
      return { success: false, error: String(e) };
    }
  }

  /**
   * Resuelve el archivo culpable de un error de compilación. Prefiere el
   * errorDetail estructurado que propaga esbuild (file exacto); cae al regex
   * sobre el texto del error sólo como fallback cuando no hay location.
   */
  private static identifyErrorFile(
    error: string,
    errorDetail: CompileErrorDetail | null,
    files: Map<string, string>
  ): string | null {
    // 1. Preferir el archivo exacto que reporta esbuild vía errorDetail.
    if (errorDetail?.file && files.has(errorDetail.file)) {
      return errorDetail.file;
    }

    // 2. Fallback: regex sobre el texto del error (comportamiento histórico).
    const fileMatch = error.match(/(?:src\/[\w/.-]+\.[tj]sx?|[\w/.-]+\.[tj]sx?)/);
    const regexFile = fileMatch?.[0];
    if (regexFile && files.has(regexFile)) {
      return regexFile;
    }

    return null;
  }

  /**
   * REFORMA DEL CONTRATO — archivos del proyecto CITADOS en el texto de los
   * errores del lote, distintos de los que esbuild culpó.
   *
   * Para "No matching export in "virtual:src/pages/Foo.tsx" for import
   * "default"", esbuild sitúa el error en el importador y nombra el módulo
   * ofensor dentro del mensaje, con el prefijo del namespace virtual. Esa es la
   * única pista del archivo que DEBE recibir el export; sin resolverla y
   * adjuntar su contenido, la regla de dirección del prompt es inejecutable y
   * la única salida que le queda al modelo es borrar el import.
   *
   * Sólo devuelve paths que existen realmente como key del proyecto — un módulo
   * inexistente (Could not resolve "./nope") no resuelve a nada y cae, por
   * diseño, en la regla 4 (última instancia, con reporte explícito).
   */
  private static referencedProjectFiles(
    batch: RepairBatch,
    files: Map<string, string>
  ): { path: string; content: string }[] {
    const blamed = new Set(batch.files.map((f) => f.path));
    const out: { path: string; content: string }[] = [];
    const seen = new Set<string>();

    for (const err of batch.errors) {
      const message = err.message ?? '';
      // Todo segmento entrecomillado del mensaje es candidato a path.
      for (const m of message.matchAll(/"([^"]+)"|'([^']+)'/g)) {
        const raw = (m[1] ?? m[2] ?? '').trim();
        if (!raw) continue;
        const path = raw.replace(/^virtual:/, '');
        if (blamed.has(path) || seen.has(path)) continue;
        const content = files.get(path);
        if (content == null) continue; // no es un archivo del proyecto
        seen.add(path);
        out.push({ path, content });
      }
    }

    return out;
  }

  /**
   * CAMBIO 2 — reparación por lotes. Repara TODOS los errores de una misma
   * clase en una única llamada LLM, pasando los contenidos completos de cada
   * archivo implicado. El modelo devuelve cada archivo corregido delimitado; los
   * parseamos y los mezclamos sobre `files`. El recompile del bucle valida todo
   * junto.
   */
  /** site.ts y patrones para los archivos que una reparación va a recrear. */
  private static recreateContext(
    paths: string[],
    files: Map<string, string>,
    patterns?: PatternSet
  ): string {
    const parts: string[] = [];
    const siteTs = files.get('src/data/site.ts');
    if (siteTs && !paths.includes('src/data/site.ts')) {
      parts.push(files.has('src/components/SiteFact.tsx')
        ? `SITE DATA (src/data/site.ts, generated by Wyrd — read only; null = pending). Render these facts ONLY with <SiteFact field="…" /> from '@/components/SiteFact':\n${siteTs}`
        : `SITE DATA CONTRACT (src/data/site.ts — import facts from here; use these EXACT field shapes):\n${siteTs}`);
    }
    const seen = new Set<string>();
    let patternText = '';
    for (const path of paths) {
      const { text, ids } = patterns?.forStep(path, '') ?? { text: '', ids: [] };
      const key = ids.join(',');
      if (!text || seen.has(key) || patternText.length + text.length > RECREATE_PATTERN_MAX_CHARS) continue;
      seen.add(key);
      patternText += (patternText ? '\n\n' : '') + text;
    }
    if (patternText) {
      parts.push(`REFERENCE PATTERNS for the recreated files (structural guidance, do not copy verbatim):\n${patternText}`);
    }
    return parts.length > 0 ? `${parts.join('\n\n')}\n\n` : '';
  }

  private static async fixBatch(
    batch: RepairBatch,
    files: Map<string, string>,
    // Mapa PREVIO al intent: la única fuente que conoce el path exacto de un
    // archivo que el plan borró y que el error sigue citando.
    universe: Map<string, string>,
    signal?: AbortSignal,
    designContext: string = '',
    blueprint: string = '',
    // Paths que el verify repuso byte a byte desde `universe`. Son la fuente de
    // la verdad del proyecto, no un borrador: viajan como contexto de SOLO
    // LECTURA y salen de `known`, así que ninguna vía —culpado, referenciado o
    // ausente— permite al modelo pisarlos.
    protectedPaths: ReadonlySet<string> = new Set(),
    patterns?: PatternSet
  ): Promise<Map<string, string> | null> {
    if (batch.files.length === 0) return null;

    // REFORMA DEL CONTRATO — archivos REFERENCIADOS por el error.
    //
    // esbuild reporta "No matching export in X for import Y" en el archivo
    // IMPORTADOR (location.file = src/App.tsx), no en X. El lote sólo lleva los
    // archivos que esbuild culpó, así que hasta ahora el modelo recibía
    // únicamente el consumidor: la única "reparación" que podía escribir era
    // borrar el import (y con él la ruta). Resolvemos los paths del proyecto
    // citados en el texto del error — esbuild los escribe con el prefijo del
    // namespace virtual ("virtual:src/pages/Foo.tsx") — y los adjuntamos al
    // prompt para que la regla de dirección (corregir X, no sus importadores)
    // sea EJECUTABLE y no una instrucción imposible de cumplir.
    const allRefFiles = this.referencedProjectFiles(batch, files);
    // Y los citados que NO existen (borrados por un delete excesivo o nunca
    // escritos): sin declararlos escribibles, la recreación que devuelve el
    // modelo se descarta en el merge y el compile repite el mismo error.
    const allMissingRefs = missingReferencedPaths(batch, files, universe);

    // ALCANCE DE ESCRITURA — lo restaurado es contexto, no material editable.
    //
    // Un archivo repuesto vuelve a estar en `files`, y en cuanto un error
    // POSTERIOR cita su path resuelto ("No matching export in
    // "virtual:src/pages/Menu.tsx" for import "Menu"") entraba como bloque
    // editable: la regla 3 manda corregir ESE archivo, el merge aceptaba la
    // reescritura y la restauración quedaba pisada por contenido reinventado.
    // Sale de `known` por todas las vías; el modelo sigue viéndolo para poder
    // corregir a su consumidor.
    const {
      editableBatchFiles,
      editableRefs: refFiles,
      readOnlyRefs,
      missingRefs,
      known,
    } = repairWriteScope({
      batchFiles: batch.files,
      refFiles: allRefFiles,
      missingRefs: allMissingRefs,
      protectedPaths,
    });

    // Nada editable en el lote: todo lo implicado es contenido restaurado, que
    // no se toca. No hay reparación que pedir.
    if (editableBatchFiles.length === 0 && refFiles.length === 0 && missingRefs.length === 0) {
      console.log('[Verifier] fixBatch skipped: every implicated file is restored ' +
        '(read-only): ' + readOnlyRefs.map((f) => f.path).join(', '));
      return null;
    }

    const systemPrompt =
      `You are an expert React + TypeScript engineer fixing compilation errors.\n` +
      `Several files share the SAME class of error ("${batch.label}") — apply the ` +
      `same kind of fix to each.\n\n` +
      `NON-DESTRUCTIVE REPAIR CONTRACT — these rules override everything else:\n` +
      `1. PRESERVE INTENT. A repair fixes how the code is WIRED, never what it ` +
      `DOES. Every feature, route, screen and behaviour present in the input must ` +
      `still be present in your output.\n` +
      `2. NEVER DELETE TO SILENCE AN ERROR. You are FORBIDDEN to remove an ` +
      `import, a route, a JSX usage, a prop, a handler or any other reference to ` +
      `a symbol in order to make the compiler stop complaining. Deleting the ` +
      `consumer is never a valid repair — it compiles clean and amputates the ` +
      `feature. If your fix makes a file shorter by dropping functionality, it is ` +
      `the WRONG fix.\n` +
      `3. FIX THE SOURCE, NOT THE CONSUMER. For "No matching export in X for ` +
      `import Y", the file to correct is X: ADD the missing export Y to X (for ` +
      `import "default", add \`export default <Component>\` to X). Do NOT edit the ` +
      `files that import X. Rewriting the import shape in the consumer is only ` +
      `acceptable when X genuinely exports the symbol under another shape (named ` +
      `vs default) — and even then the symbol must keep being imported and used.\n` +
      `4. AN ABSENT MODULE IS RECREATED, NOT UNWIRED. If the module file ` +
      `itself is missing from the project, the repair is to WRITE IT at the ` +
      `exact path given below, with a complete, working implementation ` +
      `consistent with how it is imported and used. Emit it as one more ` +
      `===FILE: <path>=== block.\n` +
      `5. LAST RESORT, AND REPORT IT. Only if the referenced symbol exists ` +
      `NOWHERE in the project AND recreating the module is impossible may you ` +
      `remove the reference. When you do, you MUST ` +
      `emit, before any file block, a line exactly like:\n` +
      `===REPAIR-NOTE=== removed <symbol> from <path>: <module> does not exist in ` +
      `the project\n\n` +
      `OUTPUT: return the COMPLETE corrected content of EVERY file you were ` +
      `given, each wrapped EXACTLY as:\n` +
      `===FILE: <path>===\n<full file content>\n===END===\n` +
      `No markdown fences, no explanation outside the markers. Preserve every ` +
      `file's path exactly. If a file needs no change, still return it unchanged.`;

    const errorLines = batch.errors
      .map((e) => {
        const at = e.line != null ? ` (line ${e.line})` : '';
        const hint = e.lineText ? `\n    → ${e.lineText.trim()}` : '';
        return `- [${e.file ?? 'unknown'}]${at} ${e.message ?? ''}${hint}`;
      })
      .join('\n');

    // Preferir el contenido VIVO del map (un lote previo en este mismo intento
    // pudo tocar un archivo compartido); caer al snapshot del agrupador si falta.
    const fileBlocks = editableBatchFiles
      .map((f) => `===FILE: ${f.path}===\n${files.get(f.path) ?? f.content}\n===END===`)
      .join('\n\n');

    // Los archivos citados en el error (el X de "No matching export in X") van
    // en la MISMA lista de bloques editables: son, por la regla de dirección, el
    // destino natural de la corrección.
    const refBlocks = refFiles
      .map((f) => `===FILE: ${f.path}===\n${f.content}\n===END===`)
      .join('\n\n');

    // CONTEXTO DE SOLO LECTURA — lo que el verify repuso desde el mapa previo.
    // Marcadores distintos a propósito: no son bloques editables, y así ni el
    // modelo los confunde con material a devolver ni la telemetría del server
    // los cuenta como enviados.
    const readOnlyBlocks = readOnlyRefs
      .map((f) => `===READ-ONLY FILE: ${f.path}===\n${files.get(f.path) ?? f.content}\n===END===`)
      .join('\n\n');
    const readOnlyNote = readOnlyRefs.length > 0
      ? `${readOnlyRefs.map((f) => f.path).join(', ')} ${readOnlyRefs.length === 1 ? 'was' : 'were'} ` +
        `RESTORED verbatim from this project's state before the change: that content is the ` +
        `source of truth and is already correct. ${readOnlyRefs.length === 1 ? 'It is' : 'They are'} ` +
        `READ-ONLY CONTEXT — do NOT return a ===FILE:=== block for ` +
        `${readOnlyRefs.length === 1 ? 'it' : 'them'}, and do not rewrite, shorten or ` +
        `"improve" ${readOnlyRefs.length === 1 ? 'it' : 'them'}. If the mismatch is between one of ` +
        `these files and the code that uses it, fix the CONSUMER so it matches the restored file.\n\n`
      : '';

    // Los ausentes no pueden llevar bloque (no hay contenido): van nombrados,
    // con la instrucción explícita de recrearlos en ese path exacto.
    const missingNote = missingRefs.length > 0
      ? `The error text references ${missingRefs.length} module(s) that are ` +
        `ABSENT from the project: ${missingRefs.map((r) => r.path).join(', ')}. ` +
        `The code that imports them must keep working, so per rule 4 the fix is ` +
        `to RECREATE each one at that EXACT path — a complete implementation ` +
        `matching how it is imported and used (props, default vs named export, ` +
        `the JSX it renders) — and return it as its own ===FILE: <path>=== ` +
        `block. Do NOT remove the imports or the usages.` +
        (missingRefs.some((r) => r.wasDeleted)
          ? ` ${missingRefs.filter((r) => r.wasDeleted).map((r) => r.path).join(', ')} ` +
            `existed in this project until this change removed it, so restore ` +
            `equivalent content, not a placeholder.`
          : '') +
        `\n\n`
      : '';

    // Capa 3 (2026-10-12, clínica dental): lo que se recrea se escribe con la
    // forma real de site.ts y los patrones de su ruta. Sin esto el Verifier
    // pintó siteInfo.address (un objeto) y el sitio se cayó.
    const recreateContext = missingRefs.length > 0
      ? this.recreateContext(missingRefs.map((r) => r.path), files, patterns)
      : '';

    const directionNote = refFiles.length > 0
      ? `The error text points at ${refFiles.length} other project file(s), ` +
        `included below: ${refFiles.map((f) => f.path).join(', ')}. Per rule 3, ` +
        `these are most likely where the fix belongs (add the missing export ` +
        `there) — NOT the file esbuild reported the error in.\n\n`
      : '';

    const userMessage =
      `${batch.errors.length} compilation error(s) of the same class ` +
      `("${batch.label}") across ${batch.files.length} file(s):\n${errorLines}\n\n` +
      `These files all exhibit the same mismatch — fix them all consistently.\n` +
      `Repair by ADDING what is missing, never by removing what is used.\n\n` +
      directionNote +
      missingNote +
      recreateContext +
      readOnlyNote +
      `FILES:\n${fileBlocks}${refBlocks ? `\n\n${refBlocks}` : ''}` +
      `${readOnlyBlocks ? `\n\n${readOnlyBlocks}` : ''}\n\n` +
      `Return the complete corrected content of every file, each wrapped in its ` +
      `===FILE: <path>=== / ===END=== markers:`;

    // CAMBIO 3 — ruteo por clase: sintaxis/import-mismatch → Haiku; resto → Sonnet.
    const model = pickRepairModel(batch.label);

    // Prompt caching (REMATE): system = [ stablePrefix, blueprintBlock,
    // systemPrompt ]. El stablePrefix (reglas + brief) es idéntico al del
    // Architect y el Implementer y estable ENTRE intents; el blueprintBlock
    // (mutable) va aparte para no romper ese cache_read cruzado. En reparaciones
    // Sonnet se sirve desde cache_read; en Haiku el prefijo se cachea aparte (por
    // modelo). Sólo se antepone cuando el caller aportó brief/blueprint — si no,
    // cachedSystemBlocks colapsa a un solo bloque = system prompt de hoy.
    const stablePrefix = (designContext || blueprint)
      ? buildProjectContextPrefix(designContext)
      : '';
    const blueprintBlock = buildBlueprintBlock(blueprint);

    try {
      // CAMBIO 2 (telemetría de repairs) — los archivos que ORIGINARON el error
      // (los que esbuild culpó) viajan como cabecera; server.js compara la
      // respuesta del modelo contra los bloques enviados y emite en Render el
      // sufijo `[repair] error_files=[...] modified_files=[...]`. Un
      // modified_files con archivos fuera de error_files (o, en el caso que nos
      // ocupa, un modified_files que sólo toca el importador) queda visible sin
      // inspección manual.
      const errorFilePaths = [...new Set(
        batch.errors.map((e) => e.file).filter((f): f is string => !!f)
      )];
      // Los paths ausentes viajan en su propia cabecera: server.js marca como
      // `recreated_files` los bloques que el modelo devuelve para ellos, así que
      // una recreación queda visible en el log de Render igual que un modify.
      const repairHeaders: Record<string, string> = {};
      if (errorFilePaths.length > 0) {
        repairHeaders['x-forge-repair-error-files'] = errorFilePaths.join(',');
      }
      if (missingRefs.length > 0) {
        repairHeaders['x-forge-repair-missing-files'] =
          missingRefs.flatMap((r) => r.writable).join(',');
      }
      const response = await platformService.callForgeChat({
        model,
        max_tokens: 8192,
        system: cachedSystemBlocks(stablePrefix, blueprintBlock, systemPrompt),
        messages: [{ role: 'user', content: userMessage }],
      }, signal, Object.keys(repairHeaders).length > 0 ? repairHeaders : undefined);

      const data = await response.json();
      console.log('[Verifier] fixBatch model=' + model + ' class="' + batch.label + '" usage:',
        data.usage?.input_tokens ?? 0, 'in /',
        data.usage?.output_tokens ?? 0, 'out |',
        'cache_read', data.usage?.cache_read_input_tokens ?? 0, '|',
        batch.files.length, 'file(s),',
        batch.errors.length, 'error(s)');

      if (data.error) {
        console.error('[Verifier] Batch fix API error:', data.error);
        return null;
      }

      const text: string = data.content?.[0]?.text ?? '';
      const parsed = this.parseBatchResponse(text);

      // Fallback: exactamente un archivo y el modelo devolvió el crudo sin
      // marcadores → tratar la respuesta entera como ese archivo.
      // (con refFiles presentes la respuesta cruda es ambigua: podría ser
      // cualquiera de los archivos, así que el fallback se desactiva).
      if (parsed.size === 0 && editableBatchFiles.length === 1 && refFiles.length === 0 &&
          missingRefs.length === 0 && readOnlyRefs.length === 0) {
        const only = editableBatchFiles[0].path;
        const newFiles = new Map<string, string>(files);
        newFiles.set(only, this.stripCodeFences(text));
        return newFiles;
      }

      if (parsed.size === 0) {
        console.warn('[Verifier] fixBatch: no parseable files in response');
        return null;
      }

      // `known` (de repairWriteScope) acepta los archivos del lote MÁS los
      // referenciados por el error —sin eso último, la corrección dirigida al
      // archivo X se descartaba en silencio— y los ausentes citados, cuya
      // recreación es la única salida que no pasa por amputar el import. Lo
      // restaurado NO está: el modelo no puede pisarlo.
      const merged = mergeRepairBlocks(files, parsed, known);
      const clobbered = merged.rejected.filter((p) => protectedPaths.has(p));
      if (clobbered.length > 0) {
        console.warn('[Verifier] repair tried to rewrite restored file(s), rejected:',
          clobbered.join(', '));
      }
      return merged.files;
    } catch (e) {
      if (isAbortError(e)) throw e; // cancelación: no seguir intentando.
      console.error('[Verifier] Batch fix attempt failed:', e);
      return null;
    }
  }

  /**
   * Parsea la respuesta multi-archivo del fixBatch. Formato:
   *   ===FILE: <path>===\n<content>\n===END===
   * Tolerante: recorta fences accidentales alrededor del bloque completo.
   */
  private static parseBatchResponse(text: string): Map<string, string> {
    const out = new Map<string, string>();
    const re = /===FILE:\s*(.+?)\s*===\r?\n([\s\S]*?)\r?\n===END===/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const path = m[1].trim();
      const content = this.stripCodeFences(m[2]);
      if (path) out.set(path, content);
    }
    return out;
  }

  private static async fixError(
    error: string,
    errorDetail: CompileErrorDetail | null,
    files: Map<string, string>,
    signal?: AbortSignal,
    designContext: string = '',
    blueprint: string = '',
    // Mismo blindaje que en fixBatch: este camino mergea SIN filtro `known`
    // (escribe directamente el archivo culpado), así que un path restaurado
    // aquí sería otra vía para pisar la restauración.
    protectedPaths: ReadonlySet<string> = new Set()
  ): Promise<Map<string, string> | null> {
    const errorFile = this.identifyErrorFile(error, errorDetail, files);
    const fileContent = errorFile ? (files.get(errorFile) ?? '') : '';

    if (errorFile && protectedPaths.has(errorFile)) {
      console.warn('[Verifier] fixError skipped: ' + errorFile +
        ' was restored from the original and is read-only');
      return null;
    }

    if (!errorFile || !fileContent) {
      console.warn(
        '[Verifier] fixError: could not identify offending file for error:',
        error.slice(0, 200)
      );
      return null;
    }

    const systemPrompt = `You are an expert React + TypeScript engineer fixing a compilation error.
Return ONLY the complete corrected file content. No markdown fences, no explanation. Just the raw file.`;

    // Incluir línea y lineText exactos cuando esbuild los propaga: le da al
    // modelo el punto preciso del error en lugar de sólo el mensaje.
    const locationHint =
      errorDetail?.line != null && errorDetail.lineText
        ? `ERROR AT LINE ${errorDetail.line}: ${errorDetail.lineText}\n\n`
        : '';

    const userMessage =
      `COMPILATION ERROR:\n${error.slice(0, 1000)}\n\n` +
      locationHint +
      `FILE: ${errorFile}\n` +
      `CURRENT CONTENT:\n${fileContent}\n\n` +
      `Fix the error and return the complete corrected file content:`;

    // CAMBIO 3 — misma política de ruteo que fixBatch, clasificando el mensaje
    // suelto con la misma función que usa el agrupador.
    const model = pickRepairModel(labelForError(error));

    // Mismo prefijo cacheado compartido que fixBatch (REMATE): stable aparte del
    // blueprint mutable para preservar el cache_read entre intents.
    const stablePrefix = (designContext || blueprint)
      ? buildProjectContextPrefix(designContext)
      : '';
    const blueprintBlock = buildBlueprintBlock(blueprint);

    try {
      const response = await platformService.callForgeChat({
        model,
        max_tokens: 8192,
        system: cachedSystemBlocks(stablePrefix, blueprintBlock, systemPrompt),
        messages: [{ role: 'user', content: userMessage }],
      }, signal);

      const data = await response.json();
      console.log('[Verifier] fixError model=' + model + ' usage:',
        data.usage?.input_tokens ?? 0, 'in /',
        data.usage?.output_tokens ?? 0, 'out |',
        'cache_read', data.usage?.cache_read_input_tokens ?? 0);

      if (data.error) {
        console.error('[Verifier] Fix API error:', data.error);
        return null;
      }

      const text: string = data.content?.[0]?.text ?? '';
      const fixedContent = this.stripCodeFences(text);

      const newFiles = new Map<string, string>(files);
      newFiles.set(errorFile, fixedContent);
      return newFiles;
    } catch (e) {
      if (isAbortError(e)) throw e; // cancelación: no seguir intentando.
      console.error('[Verifier] Fix attempt failed:', e);
      return null;
    }
  }

  private static stripCodeFences(text: string): string {
    const fenced = text.match(/```(?:tsx?|jsx?|typescript|javascript)?\s*([\s\S]*?)```/);
    if (fenced) return fenced[1].trim();
    return text.trim();
  }
}
