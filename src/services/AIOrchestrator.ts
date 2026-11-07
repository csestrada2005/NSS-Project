import { updateCode } from '../utils/ast';
import { sanitizeFileContent } from '../utils/sanitizeFileContent';
import { SupabaseService } from './SupabaseService';
import { platformService } from './PlatformService';
import { projectDBService } from './ProjectDBService';
import { ProjectMemoryService } from './ProjectMemoryService';
import { PatternRetriever, type PatternSet } from './PatternRetriever';
import { buildPatternRulesNote } from './patterns/planRules';
import { KIT_PIECES, FIRMA_BY_DIRECTION, KIT_MANIFEST_PATH } from './kits/catalog.js';
import { materializeKits, offeredKitPieces, buildKitContractsNote, designDirectionOf } from '../utils/kitMaterialize.js';
import { MODULES, MODULE_MANIFEST_PATH, isUncatalogedWyrdSql } from './modules/catalog.js';
import {
  materializeModules, modulesToInstall, readModuleManifest, installedKinds, pendingModules, moduleSqlRetryPaths,
  markSqlApplied, declaredRoutesOf, withDeclaredRoutes, allowedKeepingMode,
} from '../utils/moduleMaterialize.js';
import { errorRules } from '../utils/wyrdChecks.js';
import { assembleApp, panelRouteExists,repairLinks, pageTitle, routesForFile, normalizeDeclared, siteRoutesNote, type DeclaredRoutes } from '../utils/appAssembler.js';
import { auditLinks, applyLinkFixes } from '../utils/linkAudit.js';
import { ensureAccessLinks } from '../utils/accessLinks.js';
import { applyLightArt } from '../utils/lightArt.js';
import { connectOrphans } from '../utils/wiringCheck.js';
import { planAdminPanels } from '../utils/adminPanel.js';
import { planClientPanels } from '../utils/clientPanel.js';
import { findFixLead } from '../utils/fixLead.js';
import { emptyCatalogTables } from '../utils/emptyCatalog.js';
import { siteLangOf, planRouteRenames, linkFixesForRenames } from '../utils/routeLocale.js';
import { rhythmRuns, rhythmRepairNote, isSectionPath, sectionFormRows, withSectionFormsTable, builtRhythm } from '../utils/sectionForms.js';
import { buildDirectionNote, parseArtDirection, buildThemeFile, cleanIndexCss, THEME_FILE } from '../utils/directionTheme.js';
import { directionTelemetry, autoFixPalette } from '../utils/directionLint.js';
import { visualTelemetry } from '../utils/visualMeasure.js';
import { VisualReview, codeHash, MAX_PENDING_ATTEMPTS, MAX_PENDING_AGE_MS } from './VisualReview';
import type { VisualReviewReport } from './Verifier';
import { parseObjects, resolveObjects, matchPhotos, nextMedium, objectPhotosBlock, objectsNote } from '../utils/objectPlan.js';
import { clientPhotosWithRole, GALLERY_MIN } from '../utils/clientPhotos.js';
import { stockPhotosOf } from '../utils/stockPhotos.js';
import { CATALOG_TS, assignIllustrations, currencyStated } from '../utils/catalog.js';
import { verifyProductOps, applyProductOps, productsOnlyMessage } from '../utils/catalogChat.js';
import { cartRequested, cartOfferApplies } from '../utils/cart.js';
import { resolveAnswers, nextQueue, type Question } from '../utils/questionQueue.js';
import { joinList } from '../utils/siteFactsText';
import { userFacingPaths } from '../utils/changedNames';
import { requiredRecipes, mergeRecipes, formsWithoutStorage } from '../utils/requiredRecipes.js';
import { parseProductFacts } from '../utils/productFacts.js';

/** Rutas (sin extensión) de las piezas de kit: no se "construyen" como faltantes. */
const KIT_PATH_BASES = new Set(KIT_PIECES.map((p) => p.path.replace(/\.(tsx?|jsx?)$/, '')));
// Los archivos de los módulos de infraestructura tampoco los construye la IA: los copia Wyrd.
// Archivos de página: src/pages/X.tsx y las carpetas de los paneles.
const PAGE_FILE = /^src\/pages\/(?:[^/]+|admin\/[^/]+|cliente\/[^/]+)\.tsx$/;
const MODULE_PATH_BASES = new Set(MODULES.flatMap((m) => m.files.map((f) => f.path.replace(/\.(tsx?|jsx?)$/, ''))));
import { contractTelemetry } from '../utils/columnContract';
import { DesignContextService } from './DesignContextService';
import { IntentClassifier, type Intent } from './IntentClassifier';
import type { ProjectMemory } from './ProjectMemoryService';
import { Architect, type BuildStep } from './Architect';
import { chromePathsSkipped, exactTextsNote } from '../utils/clientSheet.js';
import { Implementer, type ProgressCallback } from './Implementer';
import { Verifier, type RetryCallback } from './Verifier';
import { CreditService } from './CreditService';
import { buildProjectContextPrefix, buildBlueprintBlock } from './promptRules';
import { buildImportedByBlock } from '../utils/importGraph.js';
import { deletionTargetsTelemetry } from '../utils/deletionGuard.js';
import { danglingRefsTelemetry } from '../utils/danglingRefs.js';
import { detectCreatedOrphans, orphanCreatedTelemetry } from '../utils/orphanDetect.js';
import {
  missingRequiredPaths,
  injectMissingSteps,
  planRepairedTelemetry,
  buildPlanRepairNote,
} from '../utils/planGuard.js';
import { planTruncatedTelemetry } from '../utils/planSalvage.js';
import { sanitizeRequires, dropOwnedSteps } from '../utils/planSanity.js';
import { mountOrphanSections } from '../utils/indexMount.js';
import { parseBlocks } from '../utils/repeatedBlocks.js';
import {
  withSiteData, parseSiteData, verifiedChatFacts, missingCopySources, applyFacts, siteDataFiles, pendingFields,
  SITE_JSON, CHAT_FACT_KEYS, SOCIAL_NETWORKS, withStated, type SavedFact, type SiteData, type Shipping,
} from '../utils/siteData.js';
import {
  factsOnlyMessage, statedClaimKeys, sheetStatedKeys, unstatedClaims, verifiedContentKinds, contentSections, confirmSections, dropOmittedSteps,
  openDrafts, catalogNamedByUser, catalogNames, truncateCatalog, DRAFT_CATALOG_MAX,
} from '../utils/siteContent.js';
import { collectReviewItems, dropLiteralSentences, reviewListing, parseReviewReply, applyReview } from '../utils/factReview.js';
import { savedFactsReply, copyMissingReply, formatShipping } from '../utils/siteFactsText';
import { allowedInfra, infraAsk, infraCiteMark, filterPatterns, planInfraPaths, unrequestedInfraNote, infraUnrequestedTelemetry, dropPoliciesWithUndefinedRoleFns, KIND_LABEL } from '../utils/infraLock.js';
import { planUnreadableNote, planUnreadableTelemetry, architectUnavailableTelemetry, PLAN_ERROR } from '../utils/planUnreadable.js';
import { planNeedsDatabase } from '../utils/planDatabase.js';
import {
  findMissingModules,
  stepForMissing,
  missingBuiltTelemetry,
  MISSING_MODULES_MAX_ROUNDS,
  MISSING_MODULES_MAX_FILES,
} from '../utils/missingModules.js';
import {
  ddlProposedTelemetry,
  misplacedMigrations,
  orphanMigrationCandidates,
  resolveMigrationTargets,
  isMigrationPath,
} from '../utils/migrationPath.js';
import {
  evaluateRlsPolicies,
  removeDangerousPolicies,
  addMissingRls,
  rlsPolicyBlockedTelemetry,
  clientWritePolicyTelemetry,
  rlsFixPrompt,
  rlsEnabledTelemetry,
  rlsUnreadableTelemetry,
  rlsPolicyWarnings,
  tablesWithRoleColumnInSql,
  evaluateAdminTables,
  fixAdminTables,
  adminTableWarnings,
  evaluateClientTables,
  functionDefsOf,
  removeOwnRowPolicies,
  isWyrdMigration,
  evaluateUnknownRoles,
  fixUnknownRoles,
  unknownRoleWarnings,
  hasOwnRowsPolicy,
  schemasOf,
  clientTableWarnings,
} from '../utils/rlsPolicyGuard.js';
import { evaluateStatusPins, applyStatusPins } from '../utils/statusPin.js';
import { reorderMigrations } from '../utils/migrationOrder.js';
import { stripRoleTableWrites, knownRoles, isNewRoleRequest, deriveClientSpec, clientRoleMigration, isWyrdRolesMigration } from '../utils/roleSpec.js';
import { tableSchemas } from '../utils/publicFormGuard.js';
import { roleSystemPrompt, parseRoleAnswer, planRole, describeRole, explainRoleErrors, applyRoleZone } from '../utils/roleRequest.js';
import { functionsInSql, evaluatePublicFunctions, anonInsertTablesInSql, moduleFunctionFingerprints, guardFunctionsInMigration } from '../utils/publicFunctionGuard.js';
import {
  evaluateClientCode,
  clientSecretTelemetry,
  clientRoleWriteTelemetry,
  clientCodeWarnings,
  clientCodeFixPrompt,
} from '../utils/clientCodeGuard.js';
import { edgeFunctionSlug } from '../utils/edgeFunctionPath.js';
import {
  buildMigrationIntentParams,
  intentLogResult,
  type IntentLogResult,
} from '../utils/migrationIntent.js';
import { cachedSystem, cachedSystemBlocks } from './promptCache';
import { DesignBriefService, type PoolImage } from './DesignBriefService';
import { isAbortError } from '../utils/abort';
import { canEnterFastLane, isSimpleEditIntent, planModeRequiresPlanLane, isTypeFixRequest, firstBuildNeverQuestion } from '../utils/laneRouting.js';
import { withTypeErrorContext } from '../utils/typeErrorContext.js';
import { isSecurityFixRequest } from '../utils/securityFix.js';
import { codeReadingTables, piiTablesInProject, stripPiiPublicRead } from '../utils/piiPublicGuard.js';

// Pedidos de los botones "Arreglar ahora" (tipos, Publicar) y "Arreglar"
// (Seguridad, S2 2026-10-01): hay que cambiar código; nunca se contestan como
// pregunta ni caen en el atajo "compila, no hay nada que arreglar".
const isFixButtonRequest = (input: string) => isTypeFixRequest(input) || isSecurityFixRequest(input);
import { createStageTimer, type StageTimer } from '../utils/stageTimer.js';
import { buildAssetsNote } from '../utils/assetsNote.js';
import { buildSavedReadingsNote, pickSavedReadings } from '../utils/savedReadings.js';
import { buildSiteDataNote } from '../utils/siteDataFiles.js';
import { siteJsonWithForms } from '../utils/formRegistry.js';
import { stripEmoji } from '../utils/stripEmoji.js';
import { compactAttachmentsNote } from '../utils/attachmentsNote.js';
import { readAttachments } from './AttachmentReader';
import type { ProjectAsset } from './PlatformService';
import { buildMigrationObjectsNote, buildPendingMigrationNote, checkMigrationPlan } from '../utils/migrationContext.js';
import { applyEditBlocks, describeFailures, parseEditBlocks, wantsFullRewrite } from '../utils/searchReplace.js';
import { extractQuotedTexts, orderPageSeeds, resolveHintedTarget, snippetForTargeting } from '../utils/targetHints.js';
import { KNOWN_DEP_VERSIONS } from '../utils/knownDepVersions';
import { typeCheckTelemetry } from '../utils/typeRepairLoop';
import type { TypeIssue } from './PlatformService';
import { promptNeedsServer } from '../utils/serverLogicSignals.js';
import { touchesMigrations } from '../utils/migrationGate.js';
import { shouldGatePlan, planRejectedTelemetry } from '../utils/planGate.js';
import { addsDeletions, buildEditedPlanInput } from '../utils/planEdit.js';
import { asksForPlan } from '../utils/planModeIntent.js';
import { t as tr, tn as trn, getForgeLang } from '../i18n/forge/lang';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ModifiedFile {
  path: string;
  newContent: string;
}

interface LLMResponse {
  modifiedFiles: ModifiedFile[];
  installCommands?: string[];
  error?: string;
}

/** Etapas que ve la tarjeta de progreso (2026-10-08, P2). */
export type ForgePhase = 'reading' | 'understanding' | 'headline' | 'answering' | 'planning' | 'checking' | 'polishing'
  | 'database' | 'database-ready' | 'database-failed';
export type PhaseCallback = (phase: ForgePhase, detail?: string) => void;
/** Lo que contesta el usuario al plan: construir, rechazar o su versión editada (Revisar). */
export type PlanDecision = 'approved' | 'rejected' | { kind: 'edited'; text: string };

/**
 * La pregunta del final: la base de datos que el pedido necesita y no se creó.
 * Sin sugerencias no pedidas (2026-10-19, Samuel: no ofrecer algo que hoy no
 * funciona completo; regresan con el módulo de tienda, ya apuntando a él).
 */
function infraOffer(input: { holdDatabase: boolean; lang: string }): OrchestratorResult['offer'] {
  if (!input.holdDatabase) return undefined;
  return input.lang !== 'en'
    ? { text: 'Este cambio necesita una base de datos para guardar información. No la creé porque no la pediste. ¿La creo?',
        action: 'Sí, crea la base de datos para guardar la información de este cambio', label: 'Sí, crear la base de datos' }
    : { text: 'This change needs a database to save information. I did not create it because you did not ask for one. Should I?',
        action: 'Yes, create the database to save the information of this change', label: 'Yes, create the database' };
}

export interface OrchestratorResult {
  modifiedFiles: string[];
  /**
   * F2-A (2026-10-16): el verify falló en el plan lane. El proyecto con todo lo
   * generado (no compila), para guardarlo como versión borrador sin aplicarlo.
   */
  draftFiles?: Map<string, string>;
  steps?: BuildStep[];
  outcome?: 'success' | 'failed' | 'cancelled';
  error?: string;
  /**
   * CAMBIO 2c — when error === 'INSUFFICIENT_CREDITS', the server's reason for
   * the 402 ('FREE_PROMPT_SPENT' | 'INSUFFICIENT_BALANCE'), so the UI shows the
   * honest copy (free-build-used only when the free prompt was actually spent
   * without a purchase). Undefined for every other outcome.
   */
  errorReason?: string;
  warning?: string;
  /**
   * BLOQUE 1 (A+B) — sufijo `[FUNCTION_DEPLOY_FAILED:<slug>]` (uno por cada
   * función que no se pudo desplegar), listo para concatenar a `prompt` en
   * forge_intent_log. Mismo mecanismo que [DDL_PROPOSED:...] y
   * [PLAN_REPAIRED:...]. Cadena vacía o undefined cuando no hubo fallos.
   */
  functionDeployFailedMark?: string;
  /**
   * G-6 — sufijo `[CLIENT_SECRET_HARDCODED:path:identifier,...]` (clientCodeGuard,
   * Comprobación 1), listo para concatenar a `prompt` en forge_intent_log. Lo
   * propagan el fast lane y el simple lane, que nunca tocan `.sql` y por eso
   * sólo pueden disparar esta comprobación (nunca `role-table-write`). Cadena
   * vacía o undefined cuando no hubo hallazgos.
   */
  clientSecretMark?: string;
  /**
   * Segunda puerta del Verifier (bucket 6): errores de tipos que quedaron —
   * el proyecto funciona en el editor pero `tsc -b` (Vercel) todavía falla.
   * Vacío/undefined si quedó limpio o no se pudo revisar.
   */
  typeErrors?: TypeIssue[];
  /** Archivos que el turno BORRÓ (plan lane). */
  removedFiles?: string[];
  /**
   * Pregunta al final (2026-10-16, candado de infraestructura): la base que no
   * se creó porque nadie la pidió, o algo útil que no se pidió. El botón manda
   * `action` como mensaje del usuario (la cita que el candado necesitará).
   */
  /** `typed`: sin botón — se contesta escribiendo (sólo lo de base de datos lleva botón, 2026-10-18). */
  offer?: { text: string; action: string; label: string; typed?: boolean };
  /**
   * Cola de preguntas (2026-10-18, Samuel): las que siguen abiertas al final del
   * mensaje, en el texto y sin botón. Lo de base de datos va en `offer`.
   */
  questions?: Question[];
  /** Sufijo ' [TYPE_ERRORS:n]' / ' [TYPECHECK_OFF]' para forge_intent_log (simple lane). */
  typeCheckMark?: string;
  /**
   * Segunda puerta (tipos): 'unavailable' = no se pudo revisar. Nunca en
   * silencio (2026-10-18, Samuel): consola + aviso en Publicar.
   */
  typeCheck?: 'clean' | 'errors' | 'unavailable';
  /** 'security': permisos de la base o claves en el código; 'attention': pasos fallidos, despliegue, contrato. */
  warningKind?: 'security' | 'attention';
  /**
   * K3 (2026-10-17): datos del negocio que Wyrd guardó en site.json desde ESTE
   * mensaje (verificados contra él), con su valor anterior para "Deshacer".
   */
  siteSaved?: SavedFact[];
  /** K3c: una línea más para el mensaje final ("No agregué la sección de preguntas frecuentes: …"). */
  notice?: string;
  tokensInput?: number;
  tokensOutput?: number;
  chatResponse?: string;
  suggestedAction?: string;
  /**
   * Simple-lane targeting asked the user to disambiguate instead of editing.
   * Only used to append a telemetry suffix to the logged prompt — no DB column.
   */
  clarifyAsked?: boolean;
  /**
   * Total de intentos de compilación del Verifier (verifyResult.attempts).
   * Lo propaga el simple lane hacia arriba para que su logIntent cablee
   * compile_attempts sin re-ejecutar el Verifier. undefined si no se verificó.
   */
  compileAttempts?: number;
}

// ---------------------------------------------------------------------------
// File relevance scoring — used by the legacy heavy lane and plan steps
// ---------------------------------------------------------------------------

/** Same directory/extension gate selectRelevantFiles uses for candidates. */
function isEditableSrcPath(path: string): boolean {
  if (path.includes('node_modules') || path.includes('dist/')) return false;
  if (!path.startsWith('src/')) return false;
  return (
    path.endsWith('.tsx') ||
    path.endsWith('.ts') ||
    path.endsWith('.jsx') ||
    path.endsWith('.js')
  );
}

/**
 * Per-file cap for SECONDARY (support) context files. Target files are exempt.
 */
const SECONDARY_FILE_CAP = 3000;
/**
 * Global safety guard for the whole relevant-files block. When the assembled
 * context exceeds this, secondary files are trimmed first — target files are
 * never touched.
 */
const RELEVANT_CONTEXT_TOTAL_CAP = 50_000;

/**
 * CAMBIO 1 — tiered relevant-file context.
 *
 * Historically every file was sliced to 3000 chars, so a target file the intent
 * actually edits (e.g. a 6.7 KB HeroSection) reached the model at ~half its
 * length and the model replied "the code is incomplete" — while the system
 * prompt demands it never truncate output. Now:
 *
 *  - TARGET files (paths the intent will modify: the classifier's affected_files
 *    or a step's file_path) are always included with their COMPLETE content, no
 *    slice.
 *  - SECONDARY files (keyword-scored support context) keep the 3000-char cap.
 *  - A global guard (~50k chars) trims secondaries first — never targets — and
 *    logs once when it acts.
 *
 * `targetPaths` are matched against the project files and the editable-src gate;
 * anything invalid is ignored. With no targets the behavior matches the legacy
 * top-5 keyword selection (now with the global guard as a backstop).
 */
function selectRelevantFiles(
  userMessage: string,
  files: Map<string, string>,
  targetPaths: Iterable<string> = []
): { path: string; content: string }[] {
  const keywords = userMessage
    .split(/[\s\p{P}]+/u)
    .map(w => w.toLowerCase())
    .filter(w => w.length > 3);

  const scored: { path: string; content: string; score: number }[] = [];

  for (const [path, content] of files) {
    if (!isEditableSrcPath(path)) continue;

    const nameLower = path.toLowerCase();
    const contentSnippet = content.slice(0, 2000).toLowerCase();
    let score = 0;
    for (const kw of keywords) {
      if (nameLower.includes(kw)) score += 3;
      if (contentSnippet.includes(kw)) score += 1;
    }
    scored.push({ path, content, score });
  }

  scored.sort((a, b) => b.score - a.score);

  // Zero-score fallback: when no keyword matched anything, a vague UI edit
  // should land on the rendered page rather than a service or config file.
  if (scored.length > 0 && scored[0].score === 0) {
    const preferred =
      scored.find(f => f.path === 'src/pages/Index.tsx') ??
      scored.find(f => f.path === 'src/App.tsx') ??
      scored.find(f => f.path.endsWith('.tsx'));
    if (preferred) {
      const rest = scored.filter(f => f !== preferred);
      scored.length = 0;
      scored.push(preferred, ...rest);
    }
  }

  // Target set: real, editable src files the intent will modify.
  const targetSet = new Set<string>();
  for (const p of targetPaths) {
    if (files.has(p) && isEditableSrcPath(p)) targetSet.add(p);
  }

  // Targets first (full content), then the top secondaries by score (capped),
  // excluding anything already surfaced as a target.
  const targetEntries = [...targetSet].map(p => ({
    path: p,
    content: files.get(p)!,
    isTarget: true,
  }));
  const secondaryEntries = scored
    .filter(f => !targetSet.has(f.path))
    .slice(0, 5)
    .map(f => ({
      path: f.path,
      content: f.content.slice(0, SECONDARY_FILE_CAP),
      isTarget: false,
    }));

  const entries = [...targetEntries, ...secondaryEntries];

  // Global guard: if the whole block is too large, shrink/drop secondaries from
  // the lowest-priority end inward. Target content is never trimmed.
  let total = entries.reduce((n, e) => n + e.content.length, 0);
  if (total > RELEVANT_CONTEXT_TOTAL_CAP) {
    const before = total;
    for (let i = secondaryEntries.length - 1; i >= 0 && total > RELEVANT_CONTEXT_TOTAL_CAP; i--) {
      const e = secondaryEntries[i];
      const over = total - RELEVANT_CONTEXT_TOTAL_CAP;
      if (e.content.length <= over) {
        total -= e.content.length;
        e.content = '';
      } else {
        e.content = e.content.slice(0, e.content.length - over);
        total -= over;
      }
    }
    console.warn(
      `[AIOrchestrator] context guard: relevant-file block ${before} chars > ${RELEVANT_CONTEXT_TOTAL_CAP} cap; ` +
      `trimmed secondary files to ${total} chars (target files kept in full)`
    );
  }

  return entries
    .filter(e => e.isTarget || e.content.length > 0)
    .map(e => ({ path: e.path, content: e.content }));
}

/**
 * Tercera fuente determinista de candidatos para el targeting del simple lane:
 * los archivos importados estáticamente por las páginas ruteadas (+ App.tsx).
 * Estos son los componentes que realmente pintan la UI — creados por el
 * Implementer después del scaffold — y que el scoring por keywords nunca hace
 * subir cuando el prompt no contiene sus nombres (p. ej. un prompt en español).
 *
 * Función pura, sin llamadas de red, un único nivel de profundidad (imports de
 * las páginas, no recursivo). La extracción de cada archivo va envuelta en
 * try/catch: un archivo con contenido raro nunca rompe el targeting.
 */
function getPageImportFiles(files: Map<string, string>): string[] {
  // Mismo filtro de directorio/extensión que selectRelevantFiles.
  const passesFilter = (path: string): boolean => {
    if (path.includes('node_modules') || path.includes('dist/')) return false;
    if (!path.startsWith('src/')) return false;
    return (
      path.endsWith('.tsx') ||
      path.endsWith('.ts') ||
      path.endsWith('.jsx') ||
      path.endsWith('.js')
    );
  };

  // Archivos semilla: páginas ruteadas + App.tsx si existe.
  const seeds: string[] = [];
  for (const path of files.keys()) {
    if (path.startsWith('src/pages/') && path.endsWith('.tsx')) seeds.push(path);
  }
  if (files.has('src/App.tsx')) seeds.push('src/App.tsx');
  // Inicio y App primero, admin / login / 404 al final (ver orderPageSeeds).
  const orderedSeeds = orderPageSeeds(seeds);

  const importRe = /import\s+[^'"]*from\s+['"]([^'"]+)['"]/g;
  const result: string[] = [];
  const seen = new Set<string>();

  for (const seed of orderedSeeds) {
    try {
      const content = files.get(seed) ?? '';
      const seedDir = seed.slice(0, seed.lastIndexOf('/')); // p. ej. 'src/pages'

      importRe.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = importRe.exec(content)) !== null) {
        const spec = match[1];
        let base: string | null = null;

        if (spec.startsWith('@/')) {
          base = 'src/' + spec.slice(2);
        } else if (spec.startsWith('./') || spec.startsWith('../')) {
          // Resolver relativo al directorio de la semilla, normalizando '..'.
          const parts = seedDir.split('/');
          for (const seg of spec.split('/')) {
            if (seg === '' || seg === '.') continue;
            if (seg === '..') { parts.pop(); continue; }
            parts.push(seg);
          }
          base = parts.join('/');
        } else {
          continue; // paquete npm — ignorar
        }

        if (!base) continue;

        // Probar sufijos: tal cual, +'.tsx', +'.ts', +'/index.tsx'.
        for (const suffix of ['', '.tsx', '.ts', '/index.tsx']) {
          const candidate = base + suffix;
          if (files.has(candidate) && passesFilter(candidate) && !seen.has(candidate)) {
            seen.add(candidate);
            result.push(candidate);
            break;
          }
        }
      }
    } catch {
      // Un archivo problemático nunca rompe el targeting.
    }
  }

  return result;
}

/** Parse the heading/body font families out of the project's DESIGN.md. */
function parseFontsFromDesignMd(
  md: string | undefined
): { heading: string; body: string } | null {
  if (typeof md !== 'string') return null;
  const heading = md.match(/\*\*Headings:\*\*\s*(.+)/)?.[1]?.trim();
  const body = md.match(/\*\*Body:\*\*\s*(.+)/)?.[1]?.trim();
  if (!heading || !body) return null;
  return { heading, body };
}

/**
 * Design-brief guard — deterministic backstop for the WHOLE brief block in
 * src/index.css, not just the palette.
 *
 * The scaffold wires three things into index.css: (a) the 5 --brand-* variables
 * under :root, (b) a `body` rule (brand background/foreground + the brief's body
 * font) and (c) an h1–h6 rule with the brief's heading font. When the Implementer
 * rewrites index.css it sometimes drops the palette AND this base wiring, which
 * silently breaks the app's colors and typography. This restores whichever parts
 * were dropped before the file is persisted.
 *
 * Authoritative sources: the brand vars come from the project's CURRENT
 * src/index.css (the scaffolded one); the font families come from DESIGN.md (the
 * persisted brief). If the current CSS has no brand vars — no brief was ever
 * applied — this is a no-op.
 *
 * Returns { guarded: true, restored } listing which parts it restored, so the
 * caller can log a single telemetry line.
 */
function reinjectBrandBriefIfDropped(
  newCss: string,
  originalCss: string | undefined,
  designMd: string | undefined
): { css: string; guarded: boolean; restored: string[] } {
  if (typeof originalCss !== 'string') return { css: newCss, guarded: false, restored: [] };

  // Collect the brief's brand declarations from the scaffolded index.css.
  const declRe = /(--brand-[\w-]+)\s*:\s*([^;]+);/g;
  const briefVars = new Map<string, string>();
  let m: RegExpExecArray | null;
  while ((m = declRe.exec(originalCss)) !== null) {
    if (!briefVars.has(m[1])) briefVars.set(m[1], m[2].trim());
  }
  // A real brief defines exactly 5 --brand-* vars. Fewer means no brief was
  // applied — nothing authoritative to enforce.
  if (briefVars.size < 5) return { css: newCss, guarded: false, restored: [] };

  let css = newCss;
  const restored: string[] = [];

  // --- (a) Brand palette variables in :root ---------------------------------
  const missingVars = [...briefVars.keys()].filter(v => {
    const esc = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return !new RegExp(esc + '\\s*:').test(css);
  });
  if (missingVars.length > 0) {
    const declarations = [...briefVars.entries()]
      .map(([v, hsl]) => `    ${v}: ${hsl};`)
      .join('\n');
    const block = `\n    /* Brand palette (design brief) — re-injected by brief guard */\n${declarations}\n`;
    const rootIdx = css.indexOf(':root {');
    if (rootIdx !== -1) {
      const insertAt = rootIdx + ':root {'.length;
      css = css.slice(0, insertAt) + block + css.slice(insertAt);
    } else {
      css = `:root {${block}}\n\n${css}`;
    }
    restored.push('brand palette');
  }

  // --- (b) body wiring + (c) headings font ----------------------------------
  // Font families come from DESIGN.md. Without them we cannot restore typography
  // (but the palette above is still enforced).
  const fonts = parseFontsFromDesignMd(designMd);
  if (fonts) {
    const hasBodyBg = css.includes('hsl(var(--brand-bg))');
    const hasBodyFg = css.includes('hsl(var(--brand-fg))');
    const hasBodyFont = css.includes(`'${fonts.body}'`);
    const hasHeadingFont = css.includes(`'${fonts.heading}'`);
    if (!hasBodyBg || !hasBodyFg || !hasBodyFont || !hasHeadingFont) {
      // Rebuild the whole base block (idempotent via the sentinel markers).
      css = css.replace(DesignBriefService.baseBlockRegex(), '').trimEnd();
      css = `${css}\n\n${DesignBriefService.buildBaseCss(fonts.heading, fonts.body)}\n`;
      if (!hasBodyBg || !hasBodyFg || !hasBodyFont) restored.push('body wiring');
      if (!hasHeadingFont) restored.push('headings font');
    }
  }

  return { css, guarded: restored.length > 0, restored };
}

function generateBlueprintFromFiles(files: Map<string, string>): string {
  return Array.from(files.keys())
    .filter(p => !p.includes('node_modules') && !p.includes('dist/'))
    .sort()
    .join('\n');
}

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------

const FORMAT_INSTRUCTION = `
CRITICAL OUTPUT FORMAT: Respond with ONLY a raw JSON object. No markdown. No code fences. No explanation before or after. The object must have this exact shape:
{"modifiedFiles":[{"path":"src/components/Foo.tsx","newContent":"...full file content..."}],"installCommands":[]}
If you cannot fulfill the request, respond with: {"modifiedFiles":[],"installCommands":[],"error":"reason"}
Never truncate file content. Never use placeholder comments like "// rest of file here".
`;

const AVAILABLE_RUNTIME_CONTEXT =
  'AVAILABLE RUNTIME (the preview resolves these — use them for richer UI):\n' +
  '- Locally bundled (fastest, always prefer): react, react-dom, react-router-dom,\n' +
  '  lucide-react (icons), clsx, tailwind-merge. For classNames use\n' +
  "  import { cn } from '@/lib/utils' (named import).\n" +
  '- Any other well-known npm package (framer-motion, class-variance-authority,\n' +
  '  date-fns, recharts, zustand, etc.) resolves automatically via CDN at compile\n' +
  '  time. Prefer popular, browser-compatible packages.\n' +
  '- NEVER import Node-only modules (fs, path, http, express) or packages that\n' +
  '  require a server — the preview runs entirely in the browser.\n' +
  '- For animations, framer-motion is available and encouraged for hero sections,\n' +
  '  transitions, and micro-interactions.';

// REACT_TAILWIND_RULES and BACKEND_RULES are imported from ./promptRules —
// the single shared constants used by every generation lane (plan, simple
// and the per-step Implementer), including the anti-template / brand
// rules.

// ---------------------------------------------------------------------------
// Dependency audit (P0-2) — deterministic, no LLM
// ---------------------------------------------------------------------------


/** Node built-in module names never added as npm deps by the audit. */
const NODE_BUILTINS = new Set([
  'fs', 'path', 'http', 'https', 'os', 'crypto', 'stream', 'util', 'events',
  'child_process', 'url', 'querystring', 'zlib', 'net', 'tls', 'dns', 'buffer',
  'assert', 'process',
]);

/**
 * Resolve a bare import specifier to its npm package name, or null when the
 * specifier is not an npm package (relative path, `@/` alias, protocol URL,
 * Node builtin-shaped, or malformed). Scoped packages keep `@scope/name`;
 * subpaths (e.g. `framer-motion/dist`) collapse to the package root.
 */
function packageNameFromSpecifier(spec: string): string | null {
  if (!spec) return null;
  if (spec.startsWith('.') || spec.startsWith('/')) return null; // relative / absolute
  if (spec.startsWith('@/')) return null;                        // path alias
  if (spec.includes('://') || spec.startsWith('node:') || spec.startsWith('data:')) return null;
  if (spec.startsWith('@')) {
    const parts = spec.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : null;
  }
  const name = spec.split('/')[0];
  return /^[a-z0-9~][a-z0-9-._]*$/.test(name) ? name : null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function trackAICall(projectId: string): Promise<void> {
  const supabase = SupabaseService.getInstance().client;
  try {
    const { data } = await supabase
      .from('forge_projects')
      .select('ai_call_count')
      .eq('id', projectId)
      .single();
    await supabase
      .from('forge_projects')
      .update({
        ai_call_count: (data?.ai_call_count ?? 0) + 1,
        last_active_at: new Date().toISOString(),
      })
      .eq('id', projectId);
  } catch {
    // non-critical
  }
}

// ---------------------------------------------------------------------------
// AIOrchestrator — wires all 5 layers + legacy plan/step commands
// ---------------------------------------------------------------------------

/**
 * La revisión de tipos del servidor está apagada a propósito (2026-09-30: Render
 * 512 MB se quedaba sin memoria); los revisa Vercel al publicar y, si encuentra
 * algo, Publicar lo arregla solo una vez y vuelve a intentar (H, 2026-10-18).
 * La línea dice eso, no "no se pudo".
 */
function warnIfTypesUnchecked(status: string | undefined) {
  if (status === 'unavailable') {
    console.info('[Tipos] se revisan al publicar (Vercel); si hay un error, Publicar lo arregla y vuelve a intentar.');
  }
}

/** Las piezas que el clasificador propuso (para la consola: cuáles rechazó el candado). */
function proposedFactKeys(raw: Record<string, unknown> | null | undefined): string[] {
  if (!raw) return [];
  const has = (v: unknown) => (typeof v === 'string' && v.trim() !== '') || (Array.isArray(v) && v.length > 0) ||
    (!!v && typeof v === 'object' && 'same_as' in v);
  const social = raw.social && typeof raw.social === 'object' ? (raw.social as Record<string, unknown>) : {};
  return CHAT_FACT_KEYS.filter((k) => ((SOCIAL_NETWORKS as string[]).includes(k) ? has(social[k]) : has(raw[k])));
}

export class AIOrchestrator {
  private static lastModifiedFiles: string[] = [];
  private static retryCount = 0;
  private static maxRetries = 2;

  /** Callback invoked for every file the AI writes. Registered by StudioEngine. */
  private static fileUpdateCallback: ((path: string, content: string) => void) | null = null;

  static setFileUpdateCallback(cb: (path: string, content: string) => void) {
    this.fileUpdateCallback = cb;
  }

  /**
   * Revisión visual (O-A): métrica en forge_lint_runs (lane 'visual') y, si la
   * pestaña estaba oculta, la revisión queda pendiente para cuando vuelva (D1-A:
   * cobrada a esta misma generación).
   */
  private static afterVisualReview(
    report: VisualReviewReport | null,
    projectId: string | undefined,
    files: Map<string, string>,
    changedPaths: string[],
    designContext: string,
    blueprint: string,
    lane: 'plan' | 'edit',
  ) {
    if (!report || !projectId) return;
    if (report.deferred || report.pendingRepair) {
      VisualReview.setPending({
        id: VisualReview.newPendingId(),
        kind: report.pendingRepair ? 'repair' : 'review',
        projectId,
        intent: platformService.currentIntentSnapshot(),
        codeHash: codeHash(files),
        changedPaths,
        designContext,
        blueprint,
        lane,
        ...(report.pendingRepair ? { candidate: report.pendingRepair } : {}),
        attempts: 0,
        createdAt: new Date().toISOString(),
      });
      console.log(report.pendingRepair
        ? '[Visual] reparación en espera: se comprobará (sin IA) al volver a la pestaña'
        : '[Visual] pendiente: la pestaña no está visible; correrá al volver a ella');
      // R4 (2026-10-28): antes quedaba pendiente EN SILENCIO; ahora el mensaje final lo dice.
      const pendingMsg = tr(report.pendingRepair ? 'visual.repairPending' : 'visual.reviewPending');
      this.contentNotice = this.contentNotice ? `${this.contentNotice}\n${pendingMsg}` : pendingMsg;
      return;
    }
    if (!report.skipped) this.postVisualRun(projectId, files, report);
  }

  private static postVisualRun(projectId: string, files: Map<string, string>, report: VisualReviewReport) {
    const d = parseArtDirection(files.get('DESIGN.md') ?? '');
    void platformService.postLintRun(projectId, {
      direction: d ? `${d.id}@${d.version}` : 'none@0',
      lane: 'visual',
      found: { ...report.found, ...report.kits },
      autoFixed: 0,
      repaired: report.repaired,
      remaining: report.remaining,
    });
  }

  /**
   * Revisión visual diferida (D1-A): corre al volver a la pestaña, sobre el
   * código actual, SÓLO si nadie lo tocó desde que terminó la generación y no
   * hay otra generación en curso. Se cobra a la generación original (mismo
   * intent). Devuelve cuántas cosas reparó (null si no corrió).
   */
  static async runDeferredVisualReview(
    projectId: string,
    getFiles: () => Map<string, string>,
    onChecking?: (checking: boolean) => void,
  ): Promise<{ repaired: number } | null> {
    const p = await VisualReview.takePending(projectId);
    const currentFiles = getFiles();
    if (!p) return null;
    const outcome = (o: string, detail?: string) => void platformService.reportPendingVisualOutcome(projectId, p.kind, o, detail);
    // Tope (Samuel, 2026-10-18): 3 intentos interrumpidos o 7 días, y se descarta con su desenlace.
    const attempts = p.attempts ?? 0;
    const ageMs = p.createdAt ? Date.now() - Date.parse(p.createdAt) : 0;
    if (attempts >= MAX_PENDING_ATTEMPTS || ageMs > MAX_PENDING_AGE_MS) {
      const why = attempts >= MAX_PENDING_ATTEMPTS ? `${attempts} intentos interrumpidos` : `${Math.floor(ageMs / 86_400_000)} días`;
      console.log(`[Visual] pendiente descartada por tope: ${why}`);
      outcome('expired', why);
      return null;
    }
    // Se vuelve a dejar en espera: con el motivo en el log (sin abrir la consola).
    const startedAt = Date.now();
    const pendAgain = (next: typeof p) => {
      const n = attempts + 1;
      VisualReview.setPending({ ...next, attempts: n });
      outcome('still-pending', `pestaña oculta a los ${Math.round((Date.now() - startedAt) / 1000)} s (intento ${n} de ${MAX_PENDING_ATTEMPTS})`);
    };
    if (platformService.currentIntentSnapshot()) {
      // Otra generación en curso: se descarta (su propia revisión mide el resultado nuevo).
      console.log('[Visual] diferida descartada: hay otra generación en curso');
      outcome('other-generation');
      return null;
    }
    if (codeHash(currentFiles) !== p.codeHash) {
      console.log('[Visual] diferida descartada: el código cambió desde que terminó la generación');
      outcome('code-changed');
      return null;
    }
    console.log(p.kind === 'repair'
      ? '[Visual] reparación en espera: la pestaña volvió a estar visible, comprobando (sin IA)'
      : '[Visual] diferida: la pestaña volvió a estar visible, midiendo');
    // 'repair' no llama a la IA: no hace falta reabrir la generación para cobrar.
    if (p.kind === 'review' && p.intent) platformService.resumeIntent(p.intent);
    onChecking?.(true);
    try {
      const visual = p.kind === 'repair'
        ? await Verifier.checkPendingRepair(currentFiles, p.candidate ?? {})
        : await Verifier.reviewVisual(currentFiles, currentFiles, p.changedPaths, undefined, p.designContext, p.blueprint);
      if (visual.report?.deferred) {
        // Se volvió a ocultar a medio camino: queda pendiente otra vez.
        pendAgain(p);
        console.log('[Visual] la pestaña se ocultó otra vez: sigue pendiente');
        return null;
      }
      if (visual.report?.pendingRepair) {
        // La revisión entera corrió pero su comprobación se quedó a medias: ahora es una reparación en espera.
        pendAgain({ ...p, id: VisualReview.newPendingId(), kind: 'repair', candidate: visual.report.pendingRepair });
        console.log('[Visual] la pestaña se ocultó antes de comprobar: la reparación sigue en espera');
        return null;
      }
      // Mientras medía y reparaba pudo empezar otra generación o cambiar el código: entonces no se aplica nada.
      const ours = p.kind === 'repair' ? !platformService.currentIntentSnapshot() : (!p.intent || platformService.currentIntentSnapshot()?.id === p.intent.id);
      if (!ours || codeHash(getFiles()) !== p.codeHash) {
        console.log('[Visual] diferida descartada al aplicar: el proyecto cambió mientras se revisaba');
        outcome(ours ? 'code-changed' : 'other-generation', 'al aplicar');
        return null;
      }
      let changed = 0;
      for (const [path, c] of visual.files) {
        if (currentFiles.get(path) !== c) { this.notifyFileUpdate(path, c); changed++; }
      }
      if (visual.report && !visual.report.skipped) this.postVisualRun(projectId, visual.files, visual.report);
      if (!visual.report) outcome('failed');
      else outcome(changed > 0 ? 'applied' : 'not-better', changed > 0 ? `${changed} archivo(s), reparado ${visual.report.repaired}` : undefined);
      return { repaired: changed > 0 ? visual.report?.repaired ?? 0 : 0 };
    } finally {
      onChecking?.(false);
      // Sólo se cierra el intent si sigue siendo el de esta revisión (no el de una generación nueva).
      if (p.kind === 'review' && p.intent && platformService.currentIntentSnapshot()?.id === p.intent.id) void platformService.closeIntent();
    }
  }

  /** 6E-F · Y2: los archivos de datos que Wyrd escribió desde la ficha (src/data/<bloque>.ts). La IA no los planea ni los reescribe. */
  private static wyrdDataPaths(files: Map<string, string>): string[] {
    return parseBlocks(files.get('DESIGN.md') ?? '').map((b) => `src/data/${b.slug}.ts`);
  }

  /** Repone, desde el mapa original, los archivos de datos de Wyrd que algún paso (plan, reparación, revisión) haya cambiado. */
  private static pinWyrdData(map: Map<string, string>, original: Map<string, string>, notify = false): string[] {
    const restored: string[] = [];
    for (const p of this.wyrdDataPaths(original)) {
      const mine = original.get(p);
      if (typeof mine !== 'string' || map.get(p) === mine) continue;
      map.set(p, mine);
      restored.push(p);
      if (notify) this.notifyFileUpdate(p, mine);
    }
    if (restored.length > 0) console.warn(`[Datos] la IA cambió un archivo de Wyrd: repuesto desde la ficha (${restored.join(', ')})`);
    return restored;
  }

  private static notifyFileUpdate(path: string, content: string) {
    this.runWrites.set(path, content);
    this.fileUpdateCallback?.(path, content);
  }

  /**
   * K3b: al final del pedido, las secciones de catálogo / historia que se
   * escribieron con contenido del usuario (cita verificada) quedan confirmadas
   * con la huella de su texto: no son borrador. Otra reescritura sin contenido
   * vuelve a serlo.
   */
  private static confirmUserContent(baseFiles: Map<string, string>, input: string) {
    const kinds: string[] = this.contentKinds.filter((k) => k === 'catalog' || k === 'story');
    if (kinds.length === 0) return;
    const merged = new Map([...baseFiles, ...this.runWrites]);
    let data = parseSiteData(merged.get(SITE_JSON));
    if (!data) return;
    let sections = contentSections(merged).filter((s) => kinds.includes(s.kind));
    // K3d: un catálogo es del usuario sólo si nombró CADA producto. Si no, sigue
    // siendo borrador, con su tope de productos de ejemplo (recorte sin IA).
    const invented = sections.filter((s) => s.kind === 'catalog' && s.data && !catalogNamedByUser(merged.get(s.data) ?? '', input));
    if (invented.length > 0) {
      sections = sections.filter((s) => !invented.includes(s));
      if (!sections.some((s) => s.kind === 'catalog') && data.content?.catalog) {
        const { catalog: _drop, ...content } = data.content;
        data = { ...data, content };
      }
      for (const dataPath of new Set(invented.map((s) => s.data!))) {
        const src = merged.get(dataPath) ?? '';
        const cut = truncateCatalog(src, DRAFT_CATALOG_MAX);
        if (cut !== src) this.notifyFileUpdate(dataPath, cut);
      }
      console.warn('[Contenido] catálogo con productos que no nombraste: queda como borrador (' +
        invented.map((s) => catalogNames(merged.get(s.data!) ?? '').join(', ')).join(' · ') + ')');
    }
    const next = sections.length > 0 ? confirmSections(data, sections) : data;
    const json = siteDataFiles(next).get(SITE_JSON)!;
    if (json === merged.get(SITE_JSON)) return;
    this.notifyFileUpdate(SITE_JSON, json);
    if (sections.length > 0) console.log('[Contenido] con contenido del usuario (no es borrador): ' + sections.map((s) => `${s.kind} ${s.file}`).join(', '));
  }

  /**
   * 2026-10-18 (Samuel): sin franjas de borrador. Si este pedido agregó un
   * catálogo o una historia sin contenido del usuario, el mensaje final lo dice
   * en una línea ("Los productos y la historia son de ejemplo…"). No bloquea.
   */
  /**
   * 2026-10-18 (Samuel): con 1–2 fotos marcadas Galería no se arma la galería,
   * pero nunca en silencio: el mensaje final lo dice (en la primera generación
   * o cuando el pedido nombra la galería). Con 3+ la Galería toma su forma.
   */
  private static galleryShortNotice(baseFiles: Map<string, string>, input: string): string | null {
    const merged = new Map([...baseFiles, ...this.runWrites]);
    const count = clientPhotosWithRole(merged.get('DESIGN.md') ?? '', 'gallery').length;
    if (count < 1 || count >= GALLERY_MIN) return null;
    if ([...merged.values()].some((c) => typeof c === 'string' && /<Gallery[\s/>]/.test(c))) return null;
    const firstBuild = ![...baseFiles.keys()].some((p) => p.startsWith('src/components/sections/'));
    if (!firstBuild && !/galer[ií]a|gallery/i.test(input)) return null;
    return tr('content.galleryShort', { count, min: GALLERY_MIN });
  }

  /**
   * K4b (2026-10-18, Samuel): productos dichos en el chat. El clasificador
   * propone; el candado (catalogChat.js) verifica contra ESTE mensaje; si hay
   * ambigüedad se pregunta. "Escríbeme descripciones" → las redacta la IA
   * (pedido explícito) sin afirmaciones de nivel 1 que el usuario no hizo.
   */
  private static async chatProducts(
    input: string,
    raw: Record<string, unknown>[],
    data: SiteData,
    designMd: string,
    attachments: ProjectAsset[],
    signal?: AbortSignal,
  ): Promise<{ saved: SavedFact | null; questions: string[]; note: string | null }> {
    const current = data.products ?? [];
    const photoUrl = attachments.find((a) => a.kind === 'image')?.public_url ?? null;
    const v = verifyProductOps(input, raw, current, { photoUrl, describeAnswered: this.answerYes.has('descriptions') });
    const names = joinList(current.map((p) => p.name));
    const questions = [
      ...v.ambiguous.map((a) => tr('products.ambiguous', { match: a.match, names: joinList(a.names) })),
      ...v.notFound.map((m) => (current.length ? tr('products.notFound', { match: m, names }) : tr('products.noneYet'))),
    ];
    const dropped = raw.length - v.ops.length - (v.describe ? 1 : 0) - v.ambiguous.length - v.notFound.length;
    if (dropped > 0) console.warn(`[Productos] ${dropped} operación(es) propuestas por la IA sin respaldo en el mensaje: no se guardan`);
    let { products, changes } = applyProductOps(current, v.ops);
    let note: string | null = null;
    if (v.describe && v.describe.length > 0) {
      const written = await this.writeProductDescriptions(products.filter((p) => v.describe!.includes(p.id)), data, signal);
      if (written.size > 0) {
        products = products.map((p) => (written.has(p.id) ? { ...p, description: written.get(p.id)! } : p));
        changes = [...changes, ...[...written.keys()].map((id) => ({ op: 'describe', name: products.find((p) => p.id === id)!.name }))];
        note = tr('products.describedNote');
      }
    }
    if (changes.length === 0) return { saved: null, questions, note: null };
    products = assignIllustrations({ ...data, products }, designMd).products;
    const KEY: Record<string, Parameters<typeof tr>[0]> = {
      add: 'products.added', edit: 'products.edited', remove: 'products.removed', move: 'products.moved',
      photo: 'products.photo', describe: 'products.described',
    };
    const parts = Object.entries(KEY)
      .map(([op, key]) => {
        const list = [...new Set(changes.filter((c) => c.op === op).map((c) => c.name))];
        return list.length ? tr(key, { list: joinList(list) }) : '';
      })
      .filter(Boolean);
    console.log('[Productos] guardado desde el chat: ' + changes.map((c) => `${c.op} ${c.name}`).join(', '));
    this.productsSaved = true;
    return {
      saved: { field: 'products', value: products, previous: current, wasNotApplicable: false, summary: tr('products.summary', { list: joinList(parts) }) },
      questions,
      note,
    };
  }

  /**
   * R2 · D3 (2026-10-28): una llamada chica lista cada frase del texto que esta generación escribió y reescribe la que afirme un dato que ni
   * el pedido ni el material dieron (origen, fundadores, tallas, materiales, coberturas…). Funciona para cualquier giro. Si falla, no pasa nada.
   */
  private static async reviewFacts(written: Map<string, string>, source: string, stated: string[], signal?: AbortSignal): Promise<void> {
    const all = collectReviewItems(written);
    const items = dropLiteralSentences(all, source);
    if (items.length < all.length) console.log(`[Datos] revisión: ${all.length - items.length} frases literales del material o de la ficha no se revisan`);
    if (items.length === 0) return;
    try {
      const response = await platformService.callForgeChat({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 2500,
        system:
          'You fact-check the copy of a small business website. SOURCE is everything the owner actually said (request, documents, brand brief). ' +
          'Each numbered line is a sentence from the site. For every sentence that states a fact SOURCE does not support (origin or founding story, founders, ' +
          'years, sizes or ranges, materials or fabrics, certifications, coverage, guarantees, medical or legal promises, delivery, prices, customers), ' +
          'rewrite it with the same language, tone and about the same length, REMOVING the unsupported fact instead of inventing another. ' +
          'Keep warm, specific wording. Leave supported sentences, opinions and generic invitations alone. ' +
          'Respond with ONLY a JSON object {"<id>": "<rewritten sentence>"} containing just the sentences that must change ({} if none). No quotes, braces or HTML in rewrites.',
        messages: [{ role: 'user', content: `SOURCE:\n${source.slice(0, 9000)}\n\nSENTENCES:\n${reviewListing(items)}` }],
      }, signal);
      const body = await response.json();
      const reply = parseReviewReply(body?.content?.[0]?.text ?? '', items, stated);
      const { files, changed } = applyReview(written, items, reply);
      for (const [path, content] of files) written.set(path, content);
      console.log(`[Datos] revisión: ${items.length} frases, ${changed.length} reescritas`);
      for (const c of changed) console.log(`[Datos] ${c.path}: «${c.from}» → «${c.to}»`);
      if (changed.length > 0) {
        const msg = tr('content.factsReviewed', { count: changed.length });
        this.contentNotice = this.contentNotice ? `${this.contentNotice}\n${msg}` : msg;
      }
    } catch (e) {
      if (isAbortError(e)) throw e;
      console.warn('[Datos] no se pudo revisar el texto', e);
    }
  }

  /**
   * Descripciones que el usuario PIDIÓ: cortas, en el idioma del sitio, sólo con
   * lo que el negocio dijo (nombre, categoría, precio, lo que afirmó). Una
   * descripción con una afirmación de nivel 1 sin respaldo se descarta.
   */
  private static async writeProductDescriptions(products: { id: string; name: string; category: string | null }[], data: SiteData, signal?: AbortSignal): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (products.length === 0) return out;
    const lang = data.lang === 'en' ? 'English' : 'Spanish';
    const system = `You write short product descriptions for a small business website, in ${lang}. One or two sentences per product (max 160 characters), warm and concrete, ` +
      'about how it is or how to enjoy it. NEVER state facts the owner did not give: no ingredients claims ("sin conservadores", "orgánico", "sin gluten"), ' +
      'no years, figures, times or percentages, no awards, no delivery or ordering promises, no health claims. Return ONLY JSON: {"<id>": "<description>"}.';
    const user = `Business: ${data.name ?? ''}${data.tagline ? ` — ${data.tagline}` : ''}\nProducts:\n` +
      products.map((p) => `- ${p.id}: ${p.name}${p.category ? ` (${p.category})` : ''}`).join('\n');
    try {
      const response = await platformService.callForgeChat({
        model: 'claude-sonnet-4-6', max_tokens: 1200, system, messages: [{ role: 'user', content: user }],
      }, signal);
      const body = await response.json();
      const text: string = body?.content?.[0]?.text ?? '';
      const json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as Record<string, unknown>;
      for (const p of products) {
        const d = typeof json[p.id] === 'string' ? stripEmoji(String(json[p.id])).trim().slice(0, 280) : '';
        if (!d) continue;
        const claims = unstatedClaims(d, data.stated);
        if (claims.length > 0) { console.warn(`[Productos] descripción de ${p.name} descartada: afirma ${claims.map((c) => c.match).join(', ')}`); continue; }
        out.set(p.id, d);
      }
    } catch (e) {
      if (isAbortError(e)) throw e;
      console.warn('[Productos] no se pudieron escribir las descripciones', e);
    }
    return out;
  }

  /**
   * K4 (Samuel): los productos que nombró el pedido se guardan sin descripción
   * (no la dio); el mensaje final ofrece escribirlas — si dice que sí, es un
   * pedido explícito.
   */
  private static describeOffer(baseFiles: Map<string, string>): boolean {
    if (!this.productsSaved) return false;
    const data = parseSiteData(new Map([...baseFiles, ...this.runWrites]).get(SITE_JSON));
    this.describeOfferPending = (data?.products ?? []).some((p) => !p.description);
    return this.describeOfferPending;
  }

  /** K5: la pregunta del carrito (y site.json la recuerda: no se vuelve a hacer). */
  private static cartOffer(baseFiles: Map<string, string>): string | null {
    const merged = new Map([...baseFiles, ...this.runWrites]);
    if (!merged.has(CATALOG_TS)) return null;
    const data = parseSiteData(merged.get(SITE_JSON));
    if (!data || !cartOfferApplies(data)) return null;
    this.notifyFileUpdate(SITE_JSON, siteDataFiles({ ...data, cart: 'offered' }).get(SITE_JSON)!);
    console.log('[Carrito] pregunta hecha (una vez por proyecto): ¿pedidos por WhatsApp?');
    return tr('cart.offer');
  }

  private static exampleContentNotice(baseFiles: Map<string, string>): string | null {
    if (this.runWrites.size === 0) return null;
    const merged = new Map([...baseFiles, ...this.runWrites]);
    const data = parseSiteData(merged.get(SITE_JSON));
    if (!data) return null;
    const key = (s: { kind: string; file: string; section: number }) => `${s.kind}|${s.file}|${s.section}`;
    const before = new Set(openDrafts(baseFiles, data).map(key));
    const kinds = new Set(openDrafts(merged, data).filter((s) => !before.has(key(s))).map((s) => s.kind));
    if (kinds.size === 0) return null;
    return tr(kinds.has('catalog') && kinds.has('story') ? 'content.examples.both'
      : kinds.has('catalog') ? 'content.examples.catalog' : 'content.examples.story');
  }

  /**
   * Kits (2026-10-14): justo antes de verificar, se copian las piezas de
   * `@/kits/…` que el código importa (y sus dependencias) y se actualiza el
   * manifiesto. Va en el mapa que se verifica, así que compila y se guarda con
   * lo demás. Lo personalizado y lo que está en conflicto no se toca.
   */
  /**
   * Una sola fuente de verdad (2026-10-15, check de Parkeame): con dirección
   * fijada, DESIGN.md manda. Justo antes de verificar (los dos carriles):
   *  - lo que la IA haya escrito en src/theme.css se descarta;
   *  - index.css pierde variables de marca, @theme y bloques del tema;
   *  - src/theme.css se regenera desde el DESIGN.md resultante (si la IA cambió
   *    un color en la tabla, el tema y el texto sobre la marca lo siguen).
   */
  /**
   * Datos del negocio (K2, 2026-10-16): site.json sólo lo escribe Wyrd; lo que
   * la IA haya escrito en site.json / site.ts / SiteFact.tsx se descarta y los
   * dos últimos se regeneran desde site.json. Proyecto sin site.json: no se toca.
   */
  private static withSiteData(modified: Map<string, string>, original: Map<string, string>): Map<string, string> {
    const { files, discarded } = withSiteData(modified, original);
    if (discarded.length > 0) console.warn(`[Datos] la IA escribió ${discarded.join(', ')}: descartado (lo genera Wyrd desde site.json)`);
    return files;
  }

  /** 2026-10-22: registro de los formularios públicos en site.json (lo calcula Wyrd del código; va DESPUÉS de withSiteData, que restaura site.json). */
  private static withFormRegistry(modified: Map<string, string>, original: Map<string, string>): Map<string, string> {
    const merged = new Map([...original, ...modified]);
    const next = siteJsonWithForms(merged);
    if (next === null) return modified;
    const out = new Map(modified);
    out.set(SITE_JSON, next);
    this.wyrdWrittenPaths.add(SITE_JSON);
    return out;
  }

  /** 2026-10-19: archivos cuyos colores genéricos pasó Wyrd a la marca en este pedido (aviso propio, no "reparación"). */
  private static paletteMapped: Set<string> = new Set();

  private static withDesignTheme(modified: Map<string, string>, original: Map<string, string>): Map<string, string> {
    const designMd = modified.get('DESIGN.md') ?? original.get('DESIGN.md') ?? '';
    if (!parseArtDirection(designMd)) return modified;
    const out = new Map(modified);
    if (out.has(THEME_FILE)) {
      // El mapa trae TODOS los archivos: sólo es un intento de la IA si cambió algo.
      if (out.get(THEME_FILE) !== original.get(THEME_FILE)) {
        console.warn('[Tema] la IA escribió src/theme.css: descartado (se genera desde DESIGN.md)');
      }
      out.delete(THEME_FILE);
    }
    const css = out.get('src/index.css') ?? original.get('src/index.css');
    if (typeof css === 'string') {
      const cleaned = cleanIndexCss(css);
      if (cleaned.css !== css) {
        out.set('src/index.css', cleaned.css);
        if (cleaned.removed.length > 0) console.warn(`[Tema] quitado de index.css: ${cleaned.removed.join(', ')}`);
      }
    }
    const theme = buildThemeFile(designMd);
    if (!theme) {
      console.warn('[Tema] DESIGN.md sin paleta legible: src/theme.css se deja como estaba');
    } else if (theme !== original.get(THEME_FILE)) {
      out.set(THEME_FILE, theme);
      console.log('[Tema] src/theme.css regenerado desde DESIGN.md');
      // 2026-10-19 (Samuel): el tema apaga la paleta genérica; ANTES, sus clases pasan a la
      // marca en TODO el proyecto (sin IA), para que ningún sitio pierda colores de golpe.
      const merged = new Map([...original, ...out]);
      const mapped = autoFixPalette(merged, null);
      for (const path of mapped.paths) {
        out.set(path, mapped.files.get(path)!);
        this.paletteMapped.add(path);
      }
      if (mapped.fixed > 0) console.log(`[Tema] colores genéricos → marca (sin IA): ${mapped.fixed} en ${mapped.paths.length} archivo(s)`);
    }
    return out;
  }

  /**
   * Plan de objetos (2026-10-15). Sin dirección fijada o sin objetos: null.
   * Las fotos se buscan en paralelo (tope MAX_OBJECT_SEARCHES) y sólo se
   * aceptan las que su descripción confirma; si ninguna sirve, el objeto baja
   * de medio. Cada decisión deja su línea en consola.
   */
  private static async resolveObjectPlan(
    raw: unknown[] | undefined,
    files: Map<string, string>,
    signal?: AbortSignal,
  ): Promise<{ note: string; designMd: string | null } | null> {
    const designMd = files.get('DESIGN.md') ?? '';
    const direction = parseArtDirection(designMd);
    const objects = parseObjects(raw);
    if (!direction || objects.length === 0) return null;
    const facts = parseProductFacts(designMd);
    const ctx = { direction: direction.id, screenshots: clientPhotosWithRole(designMd, 'screenshot').length, digital: facts.digital, features: facts.features };
    const { resolved, searches } = resolveObjects(objects, ctx);
    const photosByName = new Map<string, PoolImage[]>();
    const noStock = stockPhotosOf(designMd) === 'no'; // el dueño dijo no a Unsplash
    let matched = 0;
    await Promise.all(searches.map(async (o) => {
      if (signal?.aborted) return;
      const found = noStock ? [] : await platformService.searchImages([o.photoQuery]).catch(() => []);
      const ok = matchPhotos(found, o.matchWords, direction.id);
      if (ok.length > 0) { photosByName.set(o.name, ok); matched++; return; }
      const to = nextMedium('photo', ctx, o);
      Object.assign(o, { medium: to, downgradedFrom: 'photo', reason: found.length ? 'ninguna foto correspondía' : 'la búsqueda no trajo fotos' });
    }));
    console.log('[Objetos] plan: ' + resolved.map((o) =>
      o.downgradedFrom ? `${o.name}: ${o.downgradedFrom} → ${o.medium} (${o.reason})` : `${o.name} → ${o.medium}`).join(' · '));
    if (searches.length > 0) {
      console.log(`[Objetos] fotos: ${searches.length} búsquedas · correspondían ${matched} · bajaron de medio ${searches.length - matched}`);
    }
    const entries = [...photosByName].map(([name, photos]) => ({ name, photos }));
    DesignBriefService.addToImagePool(entries.flatMap((e) => e.photos));
    const block = objectPhotosBlock(entries);
    return { note: objectsNote(resolved, photosByName), designMd: block ? `${designMd.trimEnd()}\n\n${block}` : null };
  }

  private static withKitPieces(modified: Map<string, string>, original: Map<string, string>): Map<string, string> {
    const merged = new Map([...original, ...modified]);
    const r = materializeKits(merged, KIT_PIECES, KIT_MANIFEST_PATH);
    if (r.conflicts.length > 0) console.warn('[Kits] en conflicto (no se tocan):', r.conflicts.join(', '));
    if (r.customized.length > 0) console.log('[Kits] personalizadas (no se tocan):', r.customized.join(', '));
    if (r.added.length === 0 && !r.manifestChanged) return modified;
    if (r.added.length > 0) console.log('[Kits] copiadas:', r.added.map((p) => p.replace(/^src\/kits\//, '')).join(', '));
    const out = new Map(modified);
    for (const p of r.added) out.set(p, r.files.get(p)!);
    if (r.manifestChanged) out.set(KIT_MANIFEST_PATH, r.files.get(KIT_MANIFEST_PATH)!);
    return out;
  }

  /** 2026-10-20: este pedido instaló el módulo de cuentas (para decir cómo entrar al panel). */
  private static accountsInstalledNow = false;
  /** 6E-F · Y5: el App.tsx con el que cerró la última generación del plan (para saber si el panel tiene ruta de verdad). */
  private static finalApp: string | null = null;
  /** Reglas de la revisión automática que no se pudieron corregir en este turno (para el aviso al dueño). */
  private static checksLeft: string[] = [];
  /** Archivos subidos que el sitio no usa (aviso al dueño: «No usamos tu imagen X»). */
  private static unusedAssets: string[] = [];
  /** 2026-10-20: páginas que no entraron al sitio (fallaron o no se pueden cargar): archivos de src/pages. */
  private static pageFailures: string[] = [];
  /** 2026-10-20: la ruta que el plan declaró para cada página de este pedido. */
  private static plannedRoutes: Record<string, unknown> = {};
  /** 2026-10-20: archivos que escribió Wyrd en este pedido (no son "reparaciones fuera del plan"). */
  private static wyrdWrittenPaths: Set<string> = new Set();

  /**
   * Tras aplicar migraciones con éxito: los módulos cuyo SQL acaba de aplicarse pasan a "aplicado" en el
   * manifiesto (así el candado ya cuenta sus cuentas como existentes). Nunca lanza: marcar es secundario.
   */
  static markModulesApplied(currentManifest: string | undefined, appliedPaths: string[]): boolean {
    try {
      const next = markSqlApplied(currentManifest, appliedPaths, MODULES);
      if (!next) return false;
      this.notifyFileUpdate(MODULE_MANIFEST_PATH, next);
      console.log('[Módulos] SQL aplicado: el manifiesto lo registra');
      return true;
    } catch (e) {
      console.warn('[Módulos] no se pudo registrar el SQL aplicado:', e);
      return false;
    }
  }

  /**
   * Módulos de infraestructura (2026-10-20). Wyrd instala el módulo si el candado
   * lo permitió y deja sus archivos y su SQL siempre idénticos al catálogo: lo que
   * la IA escriba en ellos se descarta. Proyecto sin manifiesto (viejo): no hace nada.
   */
  /** Panel de cliente (2026-10-21): tablas sin cadena hacia auth.users (se pregunta al dueño) y escrituras de las páginas (deben ser funciones). */
  private static clientRoleNotes: { ask: string[]; writes: string[] } = { ask: [], writes: [] };

  /**
   * Las políticas de filas propias del panel de cliente las escribe WYRD, no la IA (roleSpec.deriveClientSpec): toda tabla que
   * leen las páginas de src/pages/cliente/ y que llega a auth.users entra con leer_propias. Las que la IA haya escrito sobre
   * esas tablas se descartan (ya están cubiertas) y se genera `<sello>_wyrd_roles_cliente.sql` con las que falten.
   */
  private static withClientRoles(modified: Map<string, string>, original: Map<string, string>): Map<string, string> {
    const merged = new Map([...original, ...modified]);
    const manifest = readModuleManifest(merged, MODULE_MANIFEST_PATH);
    if (!manifest || !installedKinds(manifest, MODULES, { includePending: true }).has('auth')) return modified;
    const schemas = tableSchemas([...merged].filter(([p]) => isMigrationPath(p)));
    const derived = deriveClientSpec(merged, schemas);
    if (!derived) return modified;
    const out = new Map(modified);
    const covered = new Set(Object.keys(derived.spec.tablas));
    const fnDefs = functionDefsOf(merged, []);
    for (const [path, sql] of modified) {
      if (!isMigrationPath(path) || isWyrdMigration(path) || typeof sql !== 'string' || sql === original.get(path)) continue;
      const r = removeOwnRowPolicies(sql, covered, schemas, fnDefs);
      if (r.removed.length === 0) continue;
      out.set(path, r.sql);
      merged.set(path, r.sql);
      console.log('[Roles] políticas de filas propias de la IA descartadas (las escribe Wyrd) en', path, ':', r.removed.map((x) => `${x.table}:${x.policy}`).join(', '));
    }
    const gen = clientRoleMigration(merged, schemas);
    if (gen) {
      out.set(gen.path, gen.sql);
      this.wyrdWrittenPaths.add(gen.path);
      console.log('[Roles] panel de cliente: políticas de filas propias generadas por Wyrd en', gen.path, ':', gen.policies.join(', '));
    }
    this.clientRoleNotes = { ask: derived.ask, writes: derived.writes };
    return out;
  }

  /** 2026-10-27: páginas huérfanas que se conectaron al menú (linked) o que no se pudieron conectar (missed), para el chat. */
  private static wiringNotes: { linked: string[]; missed: string[] } = { linked: [], missed: [] };
  /** Z9: el sitio solo tiene panel de admin, así que no se puso enlace público; el mensaje final dice que se entra por /login. */
  private static adminOnlyLogin = false;

  /** 2026-10-23: panel de admin automático (adminPanel.js): lo que pasó en este pedido, para el chat. */
  private static adminPanelNotes: { added: string[]; removed: string[]; reverted: string[]; ask: { id: string; title: string }[] } = { added: [], removed: [], reverted: [], ask: [] };
  /** 2026-10-25: panel de cliente automático (clientPanel.js): lo que pasó en este pedido, para el chat. */
  private static clientPanelNotes: { added: string[]; cancel: string[]; reverted: string[]; taken: string[]; internal: { tables: string[]; columns: string[] } } = { added: [], cancel: [], reverted: [], taken: [], internal: { tables: [], columns: [] } };
  /** 2026-10-25 (bloque 3a): tablas de opciones que este pedido dejó vacías (las lee una página pública y nada las llena), para avisar en el chat. */
  private static emptyCatalogs: string[] = [];
  /** Páginas del panel que Wyrd quitó en este pedido (formulario que ya no está): no entran a App.tsx. */
  private static panelRemoved: Set<string> = new Set();

  /**
   * Panel de admin automático (2026-10-23, diseño de Samuel): una página por formulario registrado, su configuración
   * (forms.ts) y la política sólo-admin. Sólo proyectos nuevos (el manifiesto trae `adminPanels`). Va DESPUÉS de
   * withModules (el módulo de cuentas ya está) y ANTES de withAppRoutes (que monta las páginas y pone «Acceso»).
   */
  private static withAdminPanels(modified: Map<string, string>, original: Map<string, string>, init: boolean, deleted: string[]): Map<string, string> {
    const merged = new Map([...original, ...modified]);
    const plan = planAdminPanels(merged, original, { init, deleted });
    if (!plan) return modified;
    const out = new Map(modified);
    for (const [p, content] of plan.writes) { out.set(p, content); this.wyrdWrittenPaths.add(p); }
    for (const p of plan.removed) {
      out.delete(p);
      if (!deleted.includes(p)) deleted.push(p);
      this.panelRemoved.add(p);
    }
    if (plan.install) console.log('[Módulos] instalados (sin IA): admin-panel');
    if (plan.added.length > 0) console.log('[Panel] páginas del panel (sin IA): ' + plan.added.map((a) => `${a.title} → ${a.page}`).join(', '));
    if (plan.policy?.length) console.log('[Panel] política sólo-admin generada por Wyrd para: ' + plan.policy.join(', '));
    if (plan.customized.length > 0) console.log('[Panel] personalizadas (no se tocan): ' + plan.customized.join(', '));
    if (plan.reverted.length > 0) console.warn('[Panel] la IA leía la tabla a mano en una página de Wyrd: descartado en ' + plan.reverted.map((r) => `${r.page} (${r.table})`).join(', '));
    const taken = plan.taken ?? [];
    if (taken.length > 0) console.log('[Panel] la IA escribió su propio panel de admin: lo sustituye el de Wyrd en ' + taken.map((x) => x.page).join(', '));
    else if (plan.removed.length > 0) console.log('[Panel] páginas quitadas (su formulario ya no está): ' + plan.removed.join(', '));
    const name = (p: string) => p.replace(/^.*\/|\.tsx$/g, '');
    this.adminPanelNotes = {
      added: plan.added.map((a) => a.title),
      removed: plan.removed.map(name),
      reverted: plan.reverted.map((r) => name(r.page)),
      ask: plan.ask.map((q) => ({ id: q.id, title: q.title })),
    };
    return out;
  }

  /**
   * Panel de cliente automático (2026-10-25, diseño de Samuel): una página «Mis …» por formulario cuyas filas son de una
   * clienta, su configuración (forms.ts) y la función de cancelar. Sólo proyectos nuevos en modalidad «clientes». Va DESPUÉS
   * de withModules y ANTES de withClientRoles (que lee forms.ts para escribir la política de filas propias).
   */
  private static withClientPanels(modified: Map<string, string>, original: Map<string, string>, init: boolean, deleted: string[]): Map<string, string> {
    const merged = new Map([...original, ...modified]);
    // Aviso de tablas de opciones vacías (no es del panel de cliente: aquí ya está el proyecto completo; sólo las que este pedido dejó así).
    const before = new Set(emptyCatalogTables(original));
    this.emptyCatalogs = emptyCatalogTables(merged).filter((t) => !before.has(t));
    const plan = planClientPanels(merged, original, { init, deleted });
    if (!plan) return modified;
    const out = new Map(modified);
    for (const [p, content] of plan.writes) { out.set(p, content); this.wyrdWrittenPaths.add(p); }
    for (const p of plan.removed) {
      out.delete(p);
      if (!deleted.includes(p)) deleted.push(p);
      this.panelRemoved.add(p);
    }
    if (plan.install) console.log('[Módulos] instalados (sin IA): client-panel');
    if (plan.added.length > 0) console.log('[Panel] páginas del panel de cliente (sin IA): ' + plan.added.map((a) => `${a.title} → ${a.page}`).join(', '));
    if (plan.policy?.length) console.log('[Panel] función de cancelar generada por Wyrd para: ' + plan.policy.join(', '));
    if (plan.customized.length > 0) console.log('[Panel] de cliente personalizadas (no se tocan): ' + plan.customized.join(', '));
    if (plan.reverted.length > 0) console.warn('[Panel] la IA leía la tabla a mano en una página de cliente de Wyrd: descartado en ' + plan.reverted.map((r) => `${r.page} (${r.table})`).join(', '));
    const taken = plan.taken ?? [];
    if (taken.length > 0) console.log('[Panel] la IA escribió su propio panel de cliente: lo sustituye el de Wyrd en ' + taken.map((x) => x.page).join(', '));
    else if (plan.removed.length > 0) console.log('[Panel] páginas de cliente quitadas (su formulario ya no está): ' + plan.removed.join(', '));
    const live = (plan.live ?? []) as { table: string; title: string; cancel: unknown; internal: string[] }[];
    this.clientPanelNotes = {
      added: plan.added.map((a) => a.title),
      cancel: live.filter((c) => c.cancel && plan.policy?.includes(c.table)).map((c) => c.title.replace(/^(Mis|My) /, '')),
      reverted: plan.reverted.map((r) => r.page.replace(/^.*\/|\.tsx$/g, '')),
      taken: taken.map((x) => x.page.replace(/^.*\/|\.tsx$/g, '')),
      internal: { tables: live.filter((c) => c.internal.length > 0).map((c) => c.table), columns: live.flatMap((c) => c.internal) },
    };
    return out;
  }

  private static withModules(
    modified: Map<string, string>,
    original: Map<string, string>,
    allowed: Set<string>,
    init: boolean,
  ): Map<string, string> {
    const merged = new Map([...original, ...modified]);
    const r = materializeModules(merged, MODULES, MODULE_MANIFEST_PATH, { allowed, init });
    const manifest = readModuleManifest(r.files, MODULE_MANIFEST_PATH);
    if (!manifest) return modified;
    const out = new Map(modified);
    for (const p of [...r.written, ...r.restored]) { out.set(p, r.files.get(p)!); this.wyrdWrittenPaths.add(p); }
    if (r.manifestChanged) { out.set(MODULE_MANIFEST_PATH, r.files.get(MODULE_MANIFEST_PATH)!); this.wyrdWrittenPaths.add(MODULE_MANIFEST_PATH); }
    if (r.installed.length > 0) {
      console.log('[Módulos] instalados (sin IA): ' + r.installed.join(', '));
      if (r.installed.includes('accounts')) this.accountsInstalledNow = true;
    }
    const tampered = r.restored.filter((p) => modified.has(p) && modified.get(p) !== original.get(p));
    if (tampered.length > 0) console.warn(`[Módulos] la IA escribió ${tampered.join(', ')}: descartado (lo escribe Wyrd)`);
    // Archivos de un módulo que NO está instalado: no los escribe la IA.
    for (const m of MODULES) {
      if (manifest.modules[m.id]) continue;
      for (const f of m.files) {
        if (out.has(f.path) && !original.has(f.path)) {
          out.delete(f.path);
          console.warn(`[Módulos] la IA escribió ${f.path} sin que el módulo ${m.id} esté instalado: descartado`);
        }
      }
    }
    // Migraciones con nombre de Wyrd que no son del catálogo: la IA no las escribe (si no, un archivo "_wyrd_" se saltaría el guard).
    for (const [p, content] of [...out]) {
      if (!isUncatalogedWyrdSql(p) || this.wyrdWrittenPaths.has(p) || content === original.get(p)) continue;
      if (original.has(p)) out.set(p, original.get(p)!); else out.delete(p);
      console.warn(`[Módulos] la IA escribió ${p}: descartado (las migraciones _wyrd_ son de Wyrd)`);
    }
    return out;
  }

  /**
   * El bloque "SITE ROUTES" para los pasos del Implementer (2026-10-20, check de Movimiento Norte: las
   * páginas del panel navegaban a rutas que la IA inventó). Sólo en proyectos armados por Wyrd.
   */
  private static siteRoutesNoteFor(files: Map<string, string>, steps: BuildStep[], allowed: Set<string>, init: boolean): string {
    const manifest = readModuleManifest(files, MODULE_MANIFEST_PATH);
    if (!manifest && !init) return '';
    const declared = { ...declaredRoutesOf(manifest), ...this.plannedRoutes } as DeclaredRoutes;
    const pageFiles = new Set<string>([
      ...[...files.keys()].filter((p) => PAGE_FILE.test(p) && p !== 'src/pages/NotFound.tsx' && p !== 'src/pages/Index.tsx'),
      ...steps.filter((s) => s.action !== 'delete' && PAGE_FILE.test(s.file_path) && s.file_path !== 'src/pages/Index.tsx').map((s) => s.file_path),
    ]);
    const entries: { route: string; file: string; access: string }[] = [{ route: '/', file: 'src/pages/Index.tsx', access: 'public' }];
    for (const file of [...pageFiles].sort()) {
      const access = normalizeDeclared(declared[file]).access ?? /^src\/pages\/(admin|cliente)\//.exec(file)?.[1] ?? 'public';
      for (const route of routesForFile(file, declared)) entries.push({ route, file, access });
    }
    if (installedKinds(manifest, MODULES, { includePending: true }).has('auth') || allowed.has('auth')) {
      entries.push({ route: '/login', file: 'src/modules/accounts/LoginPage.tsx', access: 'public' });
      entries.push({ route: '/reset-password', file: 'src/modules/accounts/ResetPassword.tsx', access: 'public' });
    }
    return entries.length > 1 ? siteRoutesNote(entries) : '';
  }

  /**
   * Bloque B (2026-10-20): en un proyecto armado por Wyrd (con manifiesto de módulos),
   * src/App.tsx lo escribe Wyrd desde las páginas, y los enlaces del menú y del pie a
   * rutas que no existen se corrigen o se quitan, sin IA. Proyecto viejo: no se toca.
   */
  private static withAppRoutes(modified: Map<string, string>, original: Map<string, string>, localize = false): Map<string, string> {
    const merged = new Map([...original, ...modified]);
    for (const p of this.panelRemoved) merged.delete(p);
    const manifest = readModuleManifest(merged, MODULE_MANIFEST_PATH);
    if (!manifest) return modified;
    // Con el código del módulo instalado ya hay rutas y guardias, aunque su SQL siga pendiente de aplicar.
    const accounts = installedKinds(manifest, MODULES, { includePending: true }).has('auth');
    // La ruta de cada página es la que declaró el plan (guardada en el manifiesto); sin ella, la del nombre del archivo.
    const declaredAll: Record<string, unknown> = { ...declaredRoutesOf(manifest), ...this.plannedRoutes };
    let assembled = assembleApp(merged, { accounts, routes: declaredAll as DeclaredRoutes });
    const out = new Map(modified);
    const wrote = (path: string, content: string) => { out.set(path, content); merged.set(path, content); this.wyrdWrittenPaths.add(path); };
    if (modified.has('src/App.tsx') && modified.get('src/App.tsx') !== original.get('src/App.tsx') && modified.get('src/App.tsx') !== assembled.code) {
      console.warn('[App] la IA escribió src/App.tsx: descartado (lo arma Wyrd desde las páginas)');
    }
    // Rutas en el idioma del sitio (2026-10-21, sólo en la primera construcción: nunca se reescribe un sitio ya publicable).
    if (localize) {
      const { lang, fallback } = siteLangOf(merged);
      if (fallback) console.warn('[App] idioma del sitio no reconocido en site.json: se usa inglés');
      const plan = planRouteRenames(assembled.routes, lang);
      for (const r of plan.renames) {
        const entry = assembled.routes.find((x) => x.route === r.from);
        if (!entry) continue;
        const d = normalizeDeclared(declaredAll[entry.file]);
        declaredAll[entry.file] = {
          routes: d.routes.length > 0 ? d.routes.map((x) => (x === r.from ? r.to : x)) : [r.to],
          ...(entry.access && entry.access !== 'public' ? { access: entry.access } : {}),
        };
      }
      if (plan.renames.length > 0) {
        assembled = assembleApp(merged, { accounts, routes: declaredAll as DeclaredRoutes });
        for (const [path, content] of applyLinkFixes(merged, linkFixesForRenames(merged, plan.renames))) wrote(path, content);
        console.log('[App] rutas al idioma del sitio (' + lang + '): ' + plan.renames.map((r) => `${r.from} → ${r.to}`).join(', '));
      }
      if (plan.unknown.length > 0) console.log('[App] rutas sin equivalencia en la tabla de idiomas, se dejan: ' + plan.unknown.join(', '));
    }
    for (const s of assembled.skipped) console.warn(`[App] página fuera del sitio: ${s.file} (${s.reason})`);
    // Una página con archivo pero sin `export default` no entra al sitio: cuenta como fallida.
    for (const s of assembled.skipped) {
      if (s.reason === 'sin-export-default' && /^src\/pages\/(?:[^/]+|admin\/[^/]+|cliente\/[^/]+)\.tsx$/.test(s.file) && !this.pageFailures.includes(s.file)) this.pageFailures.push(s.file);
    }
    // Enlaces del menú y del pie: SÓLO se quitan los de páginas que fallaron.
    wrote('src/App.tsx', assembled.code);
    const failedRoutes = this.pageFailures.flatMap((f) => routesForFile(f, declaredAll as DeclaredRoutes));
    const links = repairLinks(merged, assembled.routes, failedRoutes);
    for (const [p, content] of links.files) wrote(p, content);
    if (links.removed.length > 0) console.log('[App] enlaces a páginas que fallaron, quitados (sin IA): ' + links.removed.join(', '));
    if (links.fixed.length > 0) console.log('[App] enlaces conectados con su ruta real (sin IA): ' + links.fixed.join(', '));

    // Revisión de TODOS los enlaces internos (Link, href, navigate) contra la tabla, como React Router (2026-10-20).
    let audit = auditLinks(merged, assembled.routes);
    // A veces conviene corregir la tabla y no los enlaces: varios archivos apuntan a la misma ruta y sólo una entrada no recibe ninguno.
    if (audit.tableFixes.length > 0) {
      for (const tf of audit.tableFixes) {
        const d = normalizeDeclared(declaredAll[tf.file]);
        const access = assembled.routes.find((r) => r.file === tf.file && r.route === tf.from)?.access ?? 'public';
        const routes = d.routes.includes(tf.from) ? d.routes.map((r) => (r === tf.from ? tf.to : r)) : [tf.to];
        declaredAll[tf.file] = { routes, ...(access === 'public' ? {} : { access }) };
        console.log(`[App] la tabla de rutas cambia ${tf.from} → ${tf.to} (varios archivos ya enlazan ahí; sin IA)`);
      }
      assembled = assembleApp(merged, { accounts, routes: declaredAll as DeclaredRoutes });
      wrote('src/App.tsx', assembled.code);
      audit = auditLinks(merged, assembled.routes);
    }
    if (audit.linkFixes.length > 0) {
      for (const [p, content] of applyLinkFixes(merged, audit.linkFixes)) wrote(p, content);
      console.log('[App] enlaces conectados con la ruta inequívoca (sin IA): ' + audit.linkFixes.map((f) => `${f.body} → ${f.to} (${f.why})`).join(', '));
    }
    for (const n of audit.needsAi) console.warn(`[lint] ${n.file}:${n.line} enlaza a ${n.target} y esa ruta no existe en el sitio (va a reparación con IA)`);
    console.log(`[App] armado sin IA: ${assembled.routes.length} rutas (${assembled.routes.map((r) => r.route).join(' ')})`);

    // Enlace para entrar al sitio: UN solo «Acceso» en el menú, a /login, si el sitio tiene algún panel o zona de rol (2026-10-27).
    const access = ensureAccessLinks(merged, {
      admin: assembled.routes.some((r) => r.access === 'admin'),
      cliente: assembled.routes.some((r) => r.access === 'cliente'),
      roles: assembled.routes.some((r) => r.access !== 'public' && r.access !== 'admin' && r.access !== 'cliente'),
      // Se quitó la última página del panel: el «Acceso» que puso Wyrd se va con ella.
      dropAdmin: this.panelRemoved.size > 0,
    });
    for (const [p, content] of access.files) wrote(p, content);
    this.adminOnlyLogin = access.adminOnly;
    // E-B: las ilustraciones con fondo claro se funden con la página (o van sobre un panel claro en un sitio oscuro); sin IA.
    for (const [p, content] of applyLightArt(merged)) { wrote(p, content); console.log('[Arte] ilustraciones con fondo claro: regla de CSS escrita'); }
    if (access.added.length > 0) console.log('[App] enlace de acceso agregado (sin IA): ' + access.added.join(', '));
    if (access.dropped) console.log('[App] enlace «Acceso» del pie quitado (sin IA): ya no hay panel de administración');
    if (access.langFallback) console.warn('[App] idioma del sitio no reconocido en site.json: el enlace de acceso va en inglés');
    for (const where of access.missed) console.warn(`[lint] hay panel pero no encontré dónde poner el enlace de acceso en el ${where}`);

    // Nada queda sin conectar (2026-10-27): una página que existe y a la que ningún enlace llega se conecta al menú, con lógica.
    const wiring = connectOrphans(merged, assembled.routes);
    for (const [p, content] of wiring.files) wrote(p, content);
    this.wiringNotes = { linked: wiring.linked.map((l) => l.label), missed: wiring.missed };
    if (wiring.linked.length > 0) console.log('[App] páginas sin enlace conectadas al menú (sin IA): ' + wiring.linked.map((l) => `${l.route} → ${l.in}`).join(', '));
    for (const route of wiring.missed) console.warn(`[lint] la página ${route} existe pero ningún enlace llega a ella y no encontré dónde poner uno`);

    // Guardar en el manifiesto lo que declara la tabla de cada página que existe (las caídas no se guardan).
    const live: Record<string, string | { routes: string[]; access: string }> = {};
    const byFile = new Map<string, { routes: string[]; access: string }>();
    for (const r of assembled.routes) {
      if (r.redirect || r.file === 'src/pages/Index.tsx' || r.file.startsWith('src/modules/')) continue;
      const entry = byFile.get(r.file) ?? { routes: [], access: r.access };
      entry.routes.push(r.route);
      byFile.set(r.file, entry);
    }
    for (const [file, e] of byFile) live[file] = e.access === 'public' && e.routes.length === 1 ? e.routes[0] : { routes: e.routes, access: e.access };
    const withRoutes = withDeclaredRoutes(out.get(MODULE_MANIFEST_PATH) ?? merged.get(MODULE_MANIFEST_PATH), live);
    if (withRoutes) wrote(MODULE_MANIFEST_PATH, withRoutes);
    return out;
  }

  /**
   * Callback invoked for every file the AI DELETES. Registered by StudioEngine.
   * A deletion cannot travel through fileUpdateCallback: that bridge carries
   * (path, content) pairs, and the whole point of a delete is that there is no
   * content and the row must leave forge_files.
   */
  private static fileDeleteCallback: ((path: string) => void) | null = null;

  static setFileDeleteCallback(cb: (path: string) => void) {
    this.fileDeleteCallback = cb;
  }

  private static notifyFileDelete(path: string) {
    this.fileDeleteCallback?.(path);
  }

  /**
   * Quita archivos del proyecto por el mismo puente que usa el pipeline
   * (StudioEngine → deleteFile: memoria + forge_files). Lo usan el chat y el
   * botón de migraciones para las que ya no se van a aplicar
   * (migrationFilesToRemove, 2026-09-30).
   */
  static removeProjectFiles(paths: string[]) {
    for (const path of paths) this.notifyFileDelete(path);
  }

  // -------------------------------------------------------------------------
  // Dependency audit (P0-2) — keep package.json in sync with imports so the
  // exported zip builds outside Wyrd. Deterministic, no LLM.
  // -------------------------------------------------------------------------

  /**
   * Cross the bare imports of the just-written .ts/.tsx files against the
   * project's package.json `dependencies`. For every imported package that is
   * absent, add it with its curated KNOWN_DEP_VERSIONS version (or "latest" +
   * warning when unknown). Returns the updated package.json { path, content } to
   * persist, or null when nothing changed / no package.json exists.
   *
   * `writtenFiles` are the files persisted in this step/edit; `allFiles` is the
   * full project map (source of the current package.json when this step did not
   * rewrite it). Pure aside from console logging — one line per dep added.
   */
  private static auditDependencies(
    writtenFiles: Map<string, string>,
    allFiles: Map<string, string>
  ): { path: string; content: string; added: string[] } | null {
    const pkgRaw = writtenFiles.get('package.json') ?? allFiles.get('package.json');
    if (typeof pkgRaw !== 'string') return null;

    let pkg: Record<string, unknown>;
    try {
      pkg = JSON.parse(pkgRaw) as Record<string, unknown>;
    } catch {
      console.warn('[AIOrchestrator] dep audit: package.json is not valid JSON, skipping');
      return null;
    }

    const deps = (pkg.dependencies ?? {}) as Record<string, string>;
    const devDeps = (pkg.devDependencies ?? {}) as Record<string, string>;

    // Extract bare imports from every written .ts/.tsx. Matches both
    // `import ... from '<spec>'` / `export ... from '<spec>'` and dynamic
    // `import('<spec>')`.
    const importRe =
      /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
    const needed = new Set<string>();
    for (const [path, content] of writtenFiles) {
      if (!path.endsWith('.ts') && !path.endsWith('.tsx')) continue;
      if (typeof content !== 'string') continue;
      importRe.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = importRe.exec(content)) !== null) {
        const spec = m[1] ?? m[2];
        const name = packageNameFromSpecifier(spec);
        if (name) needed.add(name);
      }
    }

    const added: string[] = [];
    for (const name of needed) {
      if (name in deps || name in devDeps || NODE_BUILTINS.has(name)) continue;
      const version = KNOWN_DEP_VERSIONS[name];
      if (version) {
        deps[name] = version;
        console.log(`[AIOrchestrator] dep audit: added ${name}@${version} to package.json`);
      } else {
        deps[name] = 'latest';
        console.warn(`[AIOrchestrator] dep audit: ${name} not in KNOWN_DEP_VERSIONS — added as "latest"`);
      }
      added.push(name);
    }

    if (added.length === 0) return null;

    // Re-emit dependencies alphabetically for a stable, reviewable diff.
    const sortedDeps: Record<string, string> = {};
    for (const k of Object.keys(deps).sort()) sortedDeps[k] = deps[k];
    pkg.dependencies = sortedDeps;

    // `added` sale con el resultado porque el aviso al usuario NO es el mismo
    // que el de una reparación fuera del plan: aquí no se arregló nada roto, se
    // declaró la dependencia que el código nuevo importa. Ver el warning.
    return { path: 'package.json', content: JSON.stringify(pkg, null, 2) + '\n', added };
  }

  // -------------------------------------------------------------------------
  // Main command parser — wires the 5-layer agentic architecture
  // -------------------------------------------------------------------------

  // CAMBIO 5 — was the previous turn a clarification question the user is now
  // answering? Authoritative signal: the project's most recent forge_intent_log
  // row carries the [CLARIFY_ASKED] marker the simple lane writes. If so, return
  // the last assistant message (the question itself) so the targeting prompt can
  // echo it and forbid re-asking. Fails open (returns null) on any error.
  private static async resolvePriorClarifyQuestion(
    projectId: string | undefined,
    chatHistory?: Array<{ role: string; content: string }>,
  ): Promise<string | null> {
    if (!projectId || !chatHistory || chatHistory.length === 0) return null;
    try {
      const supabase = SupabaseService.getInstance().client;
      const { data } = await supabase
        .from('forge_intent_log')
        .select('user_prompt')
        .eq('project_id', projectId)
        .order('created_at', { ascending: false })
        .limit(1);
      const lastPrompt = data?.[0]?.user_prompt as string | undefined;
      if (!lastPrompt || !lastPrompt.includes('[CLARIFY_ASKED]')) return null;
      const lastAssistant = [...chatHistory].reverse().find(m => m.role === 'assistant');
      return lastAssistant?.content?.trim() || null;
    } catch {
      return null;
    }
  }

  /**
   * Marcas de algo que pasó ANTES del intent (2026-10-16, brief de la primera
   * generación): se añaden al prompt del siguiente registro en forge_intent_log.
   */
  private static nextIntentMarks = '';
  static addNextIntentMark(mark: string): void {
    this.nextIntentMarks += mark;
  }

  /** Fila propia en forge_intent_log para un fallo sin intent (el brief se detuvo). */
  static async logStandaloneFailure(projectId: string, prompt: string, mark: string, errorMessage: string): Promise<void> {
    await this.logIntent({
      projectId,
      prompt: prompt + mark,
      // intent_type e intent_risk son NOT NULL sin default: sin ellos el insert daba 400 y la fila del fallo se perdía (diagnóstico 2026-10-31).
      // El brief se detiene en la primera generación de un proyecto nuevo.
      intentType: 'new_feature',
      intentRisk: 'low',
      modifiedFiles: [],
      outcome: 'failed',
      errorMessage,
      durationMs: 0,
    });
  }

  private static async logIntent(params: {
    projectId: string;
    prompt: string;
    intentType?: string;
    intentRisk?: string;
    planSteps?: BuildStep[];
    modifiedFiles: string[];
    affectedFiles?: string[];
    outcome: 'success' | 'failed' | 'cancelled';
    errorMessage?: string | null;
    compileAttempts?: number;
    durationMs: number;
    requiredPatternIds?: string[];
    domain?: string;
    /**
     * Cuál de los cuatro caminos de default del clasificador produjo este
     * intent, o undefined si la clasificación fue normal. Lo emite
     * IntentClassifier (Intent.classifierDefault); aquí sólo viaja.
     */
    classifierDefault?: 'api_error' | 'invalid_type' | 'missing_risk' | 'parse_error';
    /**
     * needs_server del Intent (C2-3): eje independiente del type — ¿esta
     * petición necesita lógica que no puede vivir en el navegador? Mismo
     * patrón que classifierDefault: IntentClassifier lo produce, aquí sólo
     * viaja hasta la columna needs_server de forge_intent_log.
     */
    needsServer?: boolean;
  }): Promise<IntentLogResult> {
    try {
      const supabase = SupabaseService.getInstance().client;
      const user = await SupabaseService.getInstance().getSessionUser();
      if (!user) return intentLogResult('no_session');

      // Marcas de antes del intent (p. ej. [BRIEF_FAILED:…:recovered]): van al primero que se registre.
      const extraMarks = this.nextIntentMarks;
      this.nextIntentMarks = '';
      const { error } = await supabase.from('forge_intent_log').insert({
        project_id: params.projectId,
        user_id: user.id,
        // Bloque 3: la nota de adjuntos (un PDF entero) no va al log, sólo su conteo.
        user_prompt: compactAttachmentsNote(params.prompt) + extraMarks,
        intent_type: params.intentType,
        intent_risk: params.intentRisk,
        // Telemetría cableada: escribimos las columnas jsonb que la app lee de
        // verdad (AIHistoryPanel selecciona plan_steps / modified_files). El
        // plan del Architect va tal cual (BuildStep[]); si el lane no produjo
        // plan (simple/fast/question/heavy-fallback) plan_steps queda NULL —
        // esa ausencia ya es señal útil de qué lane corrió. modified_files
        // reutiliza los paths efectivamente persistidos (diff/ImplementerResult)
        // que cada caller ya calcula; en parciales/fallos refleja SOLO lo escrito.
        plan_steps: params.planSteps ?? null,
        modified_files: params.modifiedFiles ?? [],
        affected_files: params.affectedFiles ?? [],
        outcome: params.outcome,
        error_message: params.errorMessage ?? null,
        compile_attempts: params.compileAttempts ?? 0,
        duration_ms: params.durationMs,
        required_pattern_ids: params.requiredPatternIds ?? [],
        domain: params.domain ?? 'general',
        // NULL = clasificación normal. Un valor identifica cuál de los cuatro
        // defaults del clasificador disparó, que hasta ahora sólo existía como
        // console.warn y era indistinguible de un 'modify_existing' legítimo.
        classifier_default: params.classifierDefault ?? null,
        needs_server: params.needsServer ?? false,
      });
      // supabase-js NO lanza cuando PostgREST rechaza: devuelve `{ error }`. El
      // valor se DEVUELVE en vez de tragarse; los callers generales lo ignoran
      // (su comportamiento observable no cambia: se sigue sin lanzar y se sigue
      // sin cortar el flujo), y la puerta de migraciones lo propaga porque allí
      // la fila perdida acompaña a un DDL irreversible.
      return intentLogResult(error);
    } catch (e) {
      console.error('[AIOrchestrator] Failed to log intent:', e);
      return intentLogResult(e);
    }
  }

  /**
   * Única puerta pública a logIntent, para MigrationRunner.
   *
   * REGLA R4 INTACTA: logIntent sigue siendo el ÚNICO escritor de
   * forge_intent_log — este método no inserta nada, delega. La alternativa
   * (que MigrationRunner hiciera su propio `.insert()`) crearía un segundo
   * escritor y con él una segunda forma de la fila: otro criterio de qué es un
   * outcome, otro juego de columnas, otra manera de olvidarse del user_id.
   * `grep -rn "from('forge_intent_log').insert" src/` debe seguir devolviendo
   * exactamente una línea.
   *
   * La superficie es deliberadamente estrecha: la aplicación de una migración
   * no tiene plan, ni patrones, ni intentos de compilación, así que esos campos
   * ni se exponen. El intentType queda fijado a 'database_change' porque eso es
   * literalmente lo que un DDL aplicado ES — no es un parámetro que el caller
   * pueda equivocar. Por el mismo motivo el intentRisk tampoco se acepta: queda
   * fijado a 'high' en src/utils/migrationIntent.js. Es riesgo DECLARADO, no
   * clasificado — el DDL aplicado es la única operación irreversible del
   * sistema y debe aparecer en cualquier auditoría por riesgo. Cuando era
   * opcional nadie lo pasaba, la clave viajaba undefined, supabase-js la omitía
   * y la columna (NOT NULL, sin default) devolvía 400: DDL aplicado sin fila.
   *
   * DEVUELVE la señal del insert. El caller la propaga en su reason SIN tocar
   * el outcome: que el DDL se aplicara y que su registro llegara son dos
   * verdades independientes.
   */
  static async logMigrationIntent(params: {
    projectId: string;
    /** user_prompt ya con su sufijo [DDL_APPLIED:...] / [DDL_FAILED:...] / [DDL_SKIPPED:...]. */
    prompt: string;
    modifiedFiles: string[];
    outcome: 'success' | 'failed';
    errorMessage?: string | null;
    durationMs: number;
  }): Promise<IntentLogResult> {
    // El payload se construye en src/utils/migrationIntent.js —puro y con
    // tests— porque el bug no estaba en el insert sino en el OBJETO: sin
    // intentRisk, supabase-js omitía la clave, intent_risk es NOT NULL sin
    // default y la fila no entraba. Aquí ya no hay forma de omitirla.
    return this.logIntent(buildMigrationIntentParams(params));
  }

  /**
   * CAMBIO 4 — ¿el estado actual del proyecto compila? Compila el proyecto
   * completo vía /api/compile. Ante un error de servidor/red devolvemos false
   * (no afirmamos una salud que no pudimos verificar) para que el flujo normal
   * siga su curso en vez de cortocircuitar sobre información incompleta.
   */
  private static async currentStateCompiles(
    files: Map<string, string>,
    signal?: AbortSignal
  ): Promise<boolean> {
    try {
      const filesObj: Record<string, string> = {};
      for (const [path, content] of files) filesObj[path] = content;
      const result = await platformService.compileSrc(filesObj, signal);
      return !result.error;
    } catch {
      return false;
    }
  }

  /**
   * CAMBIO 4 — ¿este fix nace de un error de runtime reportado? Dos señales:
   *  1. El prompt es el del botón "Corregir con AI" (buildRuntimeErrorFixPrompt),
   *     que arranca con "Corrige este error de runtime…".
   *  2. El último turno del asistente en el chat es un aviso de runtime (⚠ …):
   *     el usuario está respondiendo a un error recién mostrado.
   * Si ninguna se cumple, un "arregla el preview" sobre un proyecto sano no
   * tiene un error activo que reparar.
   */
  private static hasReportedRuntimeError(
    input: string,
    chatHistory?: Array<{ role: string; content: string }>
  ): boolean {
    if (/^\s*Corrige este error de runtime/i.test(input)) return true;
    const lastAssistant = [...(chatHistory ?? [])].reverse().find((m) => m.role === 'assistant');
    const content = lastAssistant?.content ?? '';
    // Los dos idiomas del aviso (i18n de Wyrd, ítem 5.4): el historial puede
    // traer cualquiera de los dos según el idioma elegido al mostrarse.
    return (
      content.includes('Error de runtime en el preview') ||
      content.includes('El código falló al cargar') ||
      content.includes('Runtime error in the preview') ||
      content.includes('The code failed to load')
    );
  }

  /**
   * Persiste (vía notifyFileUpdate) todo path de `modifiedFiles` cuyo contenido
   * difiera del original y devuelve esos paths. Usado por las ramas de
   * cancelación del plan lane: escribe SOLO lo realmente completado (steps que
   * terminaron antes del abort), nunca un archivo a medias.
   */
  private static persistCompleted(
    modifiedFiles: Map<string, string>,
    original: Map<string, string>,
    deletedPaths: string[] = []
  ): string[] {
    const written: string[] = [];
    for (const [path, content] of modifiedFiles) {
      if (!original.has(path) || original.get(path) !== content) {
        this.notifyFileUpdate(path, content);
        written.push(path);
      }
    }
    // A delete step that finished before the abort is completed work like any
    // other: it propagates to forge_files, not just to the in-memory map.
    for (const path of deletedPaths) {
      if (!original.has(path)) continue;
      this.notifyFileDelete(path);
      written.push(path);
    }
    return written;
  }

  /**
   * BLOQUE 1 (A+B) — despliega cada Edge Function ya PERSISTIDA contra la
   * Supabase del proyecto generado, server-mediado. Se llama SÓLO con paths
   * que el caller ya confirmó escritos en forge_files (nunca antes): un
   * deploy fallido no debe revertir el archivo, y un archivo que no llegó a
   * persistir no tiene nada que desplegar.
   *
   * B-5 — automático, sin aprobación humana. A diferencia del DDL (un DROP
   * destruye datos irrecuperables, de ahí [DDL_PROPOSED:...] + botón), un
   * deploy de función es idempotente: el mismo slug sobreescribe, y un error
   * se corrige simplemente redesplegando. La asimetría de tratamiento
   * responde a una asimetría real de riesgo.
   *
   * Nunca lanza: cada fallo queda en `failed`, con el `code` que el servidor
   * devolvió (p. ej. NO_PROJECT_DB) cuando lo hay. El caller decide qué decir
   * en el chat y qué marca escribir en forge_intent_log — este helper sólo
   * intenta el despliegue y reporta qué pasó.
   */
  /**
   * Crea la base del proyecto si falta (2026-10-12) y avisa en la tarjeta de
   * progreso. Si ya existe no dice nada. Nunca lanza.
   */
  private static async ensureProjectDatabase(
    projectId: string
  ): Promise<{ ok: true; created: boolean } | { ok: false; reason: string }> {
    try {
      const creds = await projectDBService.getCredentials(projectId);
      if (creds.projectUrl) return { ok: true, created: false };
    } catch {
      // Sin respuesta: lo intenta ensureDatabase, que vuelve a mirar.
    }
    this.emitPhase('database');
    console.log('[AIOrchestrator] creando la base de datos del proyecto', projectId);
    const result = await projectDBService.ensureDatabase(projectId);
    this.emitPhase(result.ok ? 'database-ready' : 'database-failed');
    console.log('[AIOrchestrator] base de datos:', result.ok ? 'lista' : `falló (${result.reason})`);
    return result;
  }

  private static async deployGeneratedFunctions(
    persistedPaths: Iterable<string>,
    contentOf: (path: string) => string | undefined,
    projectId: string | undefined
  ): Promise<{ deployed: string[]; failed: { slug: string; reason: string; code?: string }[] }> {
    const deployed: string[] = [];
    const failed: { slug: string; reason: string; code?: string }[] = [];

    for (const path of persistedPaths) {
      const slug = edgeFunctionSlug(path);
      if (!slug) continue;
      const code = contentOf(path);
      if (code == null) continue;

      if (!projectId) {
        // No hay proyecto contra el que resolver un ref: mismo motivo que
        // NO_PROJECT_DB en el servidor, pero detectado antes de llamar.
        failed.push({ slug, reason: 'Project database not provisioned', code: 'NO_PROJECT_DB' });
        continue;
      }

      const result = await SupabaseService.getInstance().deployEdgeFunction(projectId, slug, code);
      if (result.ok) {
        deployed.push(slug);
      } else {
        failed.push({ slug, reason: result.reason, code: result.code });
      }
    }

    return { deployed, failed };
  }

  /**
   * Mensaje honesto para el chat cuando uno o más deploys fallaron: distingue
   * explícitamente "se escribió" de "se desplegó" (son dos verdades
   * independientes) y da a NO_PROJECT_DB su propio texto, porque con el
   * Bloque 2 activo va a ser el caso FRECUENTE, no la excepción.
   */
  /** Idioma en que la IA le habla al usuario: el de la interfaz de Wyrd. */
  private static replyLanguage(): 'Spanish' | 'English' {
    return getForgeLang() === 'es' ? 'Spanish' : 'English';
  }

  private static functionDeployFailureWarning(
    failed: { slug: string; reason: string; code?: string }[]
  ): string | undefined {
    if (failed.length === 0) return undefined;
    return failed
      .map(({ slug, reason, code }) =>
        code === 'NO_PROJECT_DB'
          ? tr('orch.fnDeploy.noDb', { slug })
          : tr('orch.fnDeploy.failed', { slug, reason })
      )
      .join(' ');
  }

  /**
   * Sufijo de telemetría para forge_intent_log: mismo mecanismo que
   * [DDL_PROPOSED:...] y [PLAN_REPAIRED:...] — sufijo en el prompt, sin tocar
   * columnas ni enums.
   */
  private static functionDeployFailedTelemetry(
    failed: { slug: string; reason: string; code?: string }[]
  ): string {
    if (failed.length === 0) return '';
    return failed.map(({ slug }) => ` [FUNCTION_DEPLOY_FAILED:${slug}]`).join('');
  }

  /**
   * DEPRECATED (CIRUGÍA: cobro dentro del pipeline servido). Charging no longer
   * happens from a client call at intent close — it is applied SERVER-SIDE from
   * the tokens the server itself accumulates per intent (see PlatformService
   * intent headers + server.js chargeAccumulatedIntent/sweep). This method is
   * kept as a no-op so the existing lane call sites stay untouched; the actual
   * charge + balance refresh are driven by platformService.closeIntent() and the
   * server sweep. The `tokens*` args are intentionally ignored — the client is
   * never trusted for billing amounts.
   */
  private static async settleCredits(
    intentType: string,
    tokensInput: number,
    tokensOutput: number,
    projectId?: string
  ): Promise<void> {
    // no-op — server charges the accumulated intent. The tokens are ignored on
    // purpose: the client is never trusted for billing amounts.
    void intentType;
    void tokensInput;
    void tokensOutput;
    void projectId;
  }

  /**
   * CAMBIO 2 — cierre honesto de un run cancelado. Cobra el mínimo disponible
   * (granularidad per-intent) SOLO si algo se produjo, registra el intent con
   * outcome='cancelled' y los archivos realmente escritos, y devuelve el mensaje
   * honesto para el chat. `writtenPaths` ya fue persistido por el caller.
   */
  private static async finalizeCancelled(params: {
    input: string;
    intent: Intent;
    writtenPaths: string[];
    projectId?: string;
    creditUserId: string | null;
    startTime: number;
    planSteps?: BuildStep[];
    compileAttempts?: number;
    // Marca del sufijo que va al `user_prompt` de forge_intent_log. El default
    // es el literal que este método concatenaba antes de existir el parámetro,
    // byte a byte — mismo espacio delante, mismos corchetes — para que ningún
    // caller previo cambie de comportamiento al pasar por aquí. El gate del
    // plan pasa ' [PLAN_REJECTED]' (planGate.js) reutilizando este mismo cierre:
    // un rechazo ES una cancelación, sólo que decidida antes de ejecutar nada.
    mark?: string;
  }): Promise<OrchestratorResult> {
    const { writtenPaths, projectId, creditUserId } = params;
    const mark = params.mark ?? ' [CANCELLED]';

    // Créditos: sólo cobramos si el run llegó a producir archivos completos. Un
    // abort sin salida útil no quema el free-prompt del usuario. El server
    // decide free-prompt vs deducción; aquí sólo enviamos 0 tokens.
    if (creditUserId && writtenPaths.length > 0) {
      await this.settleCredits(params.intent.type, 0, 0, projectId);
    }

    if (projectId) {
      if (writtenPaths.length > 0) {
        trackAICall(projectId);
        await ProjectMemoryService.recordAction(projectId, {
          action: params.input.slice(0, 120),
          outcome: 'cancelled',
        });
      }
      await this.logIntent({
        projectId,
        prompt: params.input + mark,
        intentType: params.intent.type,
        intentRisk: params.intent.risk,
        planSteps: params.planSteps,
        modifiedFiles: writtenPaths,
        affectedFiles: params.intent.affected_files,
        outcome: 'cancelled',
        compileAttempts: params.compileAttempts,
        errorMessage: null,
        durationMs: Date.now() - params.startTime,
        requiredPatternIds: params.intent.requiredPatternIds,
        domain: params.intent.domain,
        classifierDefault: params.intent.classifierDefault,
        needsServer: params.intent.needs_server,
      });
    }

    this.lastModifiedFiles = writtenPaths;
    const n = writtenPaths.length;
    return {
      modifiedFiles: writtenPaths,
      outcome: 'cancelled',
      chatResponse: trn('orch.cancelled.kept', n),
    };
  }

  // Adjuntos del chat (bloque 3): aviso de ESTE pedido (un PDF recortado) que
  // se suma al resultado sea cual sea el carril que termine. Estado por run,
  // como retryCount: el navegador corre un pedido a la vez.
  private static attachmentWarning: string | null = null;
  /** K3: lo que este pedido guardó en site.json; se suma al resultado sea cual sea el carril. */
  private static siteSaved: SavedFact[] | null = null;
  /** K3c: secciones que este pedido no construyó por falta de contenido del usuario (línea del mensaje final). */
  private static contentNotice: string | null = null;

  /** 6D-4b: la portada quedó en una forma no permitida distinta de la elegida y la reparación no la arregló: se dice en el mensaje final. */
  private static noteHeroMismatch(report: { heroMismatch?: { expected: string; detected: string } }) {
    if (!report.heroMismatch) return;
    const label = (f: string) => tr(`hero.form.${f}` as Parameters<typeof tr>[0]);
    const msg = tr('content.heroMismatch', { expected: label(report.heroMismatch.expected), detected: label(report.heroMismatch.detected) });
    this.contentNotice = this.contentNotice ? `${this.contentNotice}\n${msg}` : msg;
  }
  /** K3b: catálogo / historia que ESTE pedido llenó con contenido del usuario (cita verificada). */
  private static contentKinds: string[] = [];
  /** K4: este pedido guardó productos del negocio (para ofrecer descripciones en el mensaje final). */
  private static productsSaved = false;
  /** La pregunta de descripciones (entra a la cola de preguntas del mensaje). */
  private static describeOfferPending = false;
  /** Cola de preguntas: las abiertas del último mensaje (las pone StudioEngine) y a cuáles dijo que sí. */
  private static openQuestions: Question[] = [];
  private static answerYes: Set<string> = new Set();

  static setOpenQuestions(questions: Question[] | undefined) {
    this.openQuestions = questions ?? [];
  }
  /** K3b: lo que este pedido escribió (para confirmar al final las secciones con contenido del usuario). */
  private static runWrites: Map<string, string> = new Map();

  /**
   * Etapas para la tarjeta de progreso (2026-10-08, P2): quien llama recibe
   * "leyendo adjuntos", "entendiendo", la frase del clasificador, "pensando la
   * respuesta", "armando el plan", "revisando". Estático (como
   * attachmentWarning) para no pasarlo por cada carril.
   */
  private static phaseCallback: PhaseCallback | null = null;

  private static emitPhase(phase: ForgePhase, detail?: string): void {
    try {
      this.phaseCallback?.(phase, detail);
    } catch {
      // La tarjeta nunca rompe un pedido.
    }
  }

  static async parseUserCommand(
    ...args: Parameters<typeof AIOrchestrator.runUserCommand>
  ): Promise<OrchestratorResult> {
    this.attachmentWarning = null;
    this.siteSaved = null;
    this.contentKinds = [];
    this.contentNotice = null;
    this.productsSaved = false;
    this.paletteMapped = new Set();
    this.accountsInstalledNow = false;
    this.finalApp = null;
    this.pageFailures = [];
    this.plannedRoutes = {};
    this.wyrdWrittenPaths = new Set();
    this.clientRoleNotes = { ask: [], writes: [] };
    this.adminPanelNotes = { added: [], removed: [], reverted: [], ask: [] };
    this.clientPanelNotes = { added: [], cancel: [], reverted: [], taken: [], internal: { tables: [], columns: [] } };
    this.emptyCatalogs = [];
    this.roleZoneAsk = [];
    this.wiringNotes = { linked: [], missed: [] };
    this.adminOnlyLogin = false;
    this.panelRemoved = new Set();
    this.runWrites = new Map();
    this.phaseCallback = args[15] ?? null;
    const open = this.openQuestions;
    this.openQuestions = [];
    const { answers } = resolveAnswers(args[0], open);
    this.answerYes = new Set(answers.filter((a) => a.yes).map((a) => a.id));
    // "Sí" a «¿Intento otra vez la página X?» (2026-10-20): ese sí es el pedido de generarla de nuevo.
    const retryPages = answers.filter((a) => a.yes && a.id.startsWith('pages:')).flatMap((a) => a.id.slice('pages:'.length).split(','));
    if (retryPages.length > 0) {
      args[0] = tr('pages.retryRequest', { names: joinList(retryPages.map(pageTitle)) });
      console.log('[Preguntas] reintento de páginas: ' + retryPages.join(', '));
    }
    // "Sí" a «¿Borro también su página del panel?» (2026-10-23): ese sí es el pedido de borrarla.
    const dropPanelPages = answers.filter((a) => a.yes && a.id.startsWith('panel-page:')).map((a) => a.id.slice('panel-page:'.length));
    if (dropPanelPages.length > 0 && retryPages.length === 0) {
      args[0] = tr('adminPanel.removeRequest', { files: joinList(dropPanelPages) });
      console.log('[Preguntas] borrar páginas del panel: ' + dropPanelPages.join(', '));
    }
    if (answers.length > 0) console.log('[Preguntas] contestó: ' + answers.map((a) => `${a.id}=${a.yes ? 'sí' : 'no'}`).join(', '));
    // Reintentar el SQL de un módulo (2026-10-21): el "sí" escrito vuelve a proponer la migración pendiente, sin IA.
    const sqlRetryPaths = moduleSqlRetryPaths(readModuleManifest(args[1], MODULE_MANIFEST_PATH), MODULES, args[1], {
      executable: args[11] ?? null, unapplied: args[12] ?? null,
    });
    const retrySql = sqlRetryPaths.length > 0 && answers.some((a) => a.yes && a.id === 'module-sql');
    // Roles adicionales (fase 2, 2026-10-26): la IA traduce el pedido a una especificación y Wyrd la valida y escribe el SQL.
    // Sólo con el módulo de cuentas 2.x (tabla `roles`); con el viejo se avisa sin IA ni créditos. Una pregunta pendiente de un
    // pedido anterior hace que este mensaje se lea como su respuesta.
    const accountsVersion = parseInt(String(readModuleManifest(args[1], MODULE_MANIFEST_PATH)?.modules?.accounts?.version ?? '0'), 10);
    // «Sí» a «¿creo ya la zona del rol?» (2026-10-26): la zona se crea DESPUÉS de aplicar la migración del rol, no antes.
    const zoneRoles = answers.filter((a) => a.yes && a.id.startsWith('role-zone:')).map((a) => a.id.slice('role-zone:'.length));
    const roleFlow = !retrySql && zoneRoles.length === 0 && !args[14] && readModuleManifest(args[1], MODULE_MANIFEST_PATH) !== null
      && ((args[3] !== undefined && this.pendingRoleAsk.has(args[3])) || isNewRoleRequest(args[0]));
    let result: OrchestratorResult;
    try {
      if (retrySql) console.log('[Módulos] reintento del SQL pendiente: ' + sqlRetryPaths.join(', '));
      let roleResult: OrchestratorResult | null = null;
      if (zoneRoles.length > 0 && !retrySql) roleResult = this.runRoleZone(zoneRoles, args[1], [...(args[11] ?? []), ...(args[12] ?? [])]);
      else if (roleFlow) {
        console.log('[Roles] pedido de un rol nuevo');
        roleResult = accountsVersion >= 2
          ? await this.runRoleRequest(args[0], args[1], args[3], args[8])
          : { modifiedFiles: [], outcome: 'success', chatResponse: tr('orch.roleNotYet') };
      }
      result = retrySql
        ? { modifiedFiles: sqlRetryPaths, outcome: 'success', chatResponse: tr('modules.sqlRetryDone') }
        : roleResult ?? await this.runUserCommand(...args);
      if (result.outcome !== 'failed' && result.outcome !== 'cancelled') {
        this.confirmUserContent(args[1], args[0]);
        if (!isFixButtonRequest(args[0])) {
          for (const extra of [this.exampleContentNotice(args[1]), this.galleryShortNotice(args[1], args[0]), this.describeOffer(args[1]) ? tr('products.savedAsSaid') : null]) {
            if (extra) this.contentNotice = this.contentNotice ? `${this.contentNotice}\n${extra}` : extra;
          }
        }
      }
    } finally {
      this.phaseCallback = null;
    }
    const extra = this.attachmentWarning;
    this.attachmentWarning = null;
    const siteSaved = this.siteSaved;
    this.siteSaved = null;
    if (siteSaved && !result.siteSaved) result = { ...result, siteSaved };
    if (this.paletteMapped.size > 0 && result.outcome !== 'failed') {
      const line = trn('orch.paletteMapped', this.paletteMapped.size);
      result = { ...result, notice: result.notice ? `${result.notice}\n${line}` : line };
    }
    if (this.contentNotice && result.outcome !== 'failed') result = { ...result, notice: result.notice ? `${result.notice}\n${this.contentNotice}` : this.contentNotice };
    // Cuentas instaladas por Wyrd: cómo se entra al panel (la base se crea aparte; el primer admin sale de la pestaña Roles).
    // 6E-F · Y5: «Tu panel está listo» solo si App.tsx monta de verdad una ruta de panel.
    const panelMounted = panelRouteExists(this.finalApp ?? args[1].get('src/App.tsx') ?? '');
    if (this.accountsInstalledNow && !panelMounted) console.log('[Panel] cuentas instaladas, pero App.tsx no tiene ruta de panel: no se dice «tu panel está listo»');
    if (this.accountsInstalledNow && panelMounted && result.outcome !== 'failed' && result.outcome !== 'cancelled') {
      const line = tr('modules.accountsReady');
      result = { ...result, notice: result.notice ? `${result.notice}\n${line}` : line };
    } else if (result.outcome !== 'failed' && result.outcome !== 'cancelled' && sqlRetryPaths.length === 0
      && pendingModules(readModuleManifest(args[1], MODULE_MANIFEST_PATH), MODULES).length > 0) {
      // El código del módulo está, pero su migración no se ha aplicado: el panel todavía no puede funcionar.
      const line = tr('modules.accountsPending');
      result = { ...result, notice: result.notice ? `${result.notice}\n${line}` : line };
    }
    // Panel de admin automático (2026-10-23): qué se agregó, quitó o descartó.
    if (result.outcome !== 'failed' && result.outcome !== 'cancelled') {
      const p = this.adminPanelNotes;
      const c = this.clientPanelNotes;
      // N4/5: admin + clientas en una línea; «puede cancelar» y «sustituí tu versión» ya no van al chat (solo a la consola).
      if (c.cancel.length > 0) console.log('[Panel] la clienta puede cancelar sus ' + joinList(c.cancel));
      if (c.taken.length > 0) console.log('[Panel] la versión de Wyrd sustituyó la de la IA: ' + joinList(c.taken));
      const lines = [
        p.added.length > 0 && c.added.length > 0
          ? tr('panels.both', { admin: joinList(p.added), client: joinList(c.added) })
          : p.added.length > 0 ? tr('adminPanel.added', { names: joinList(p.added) })
          : c.added.length > 0 ? tr('clientPanel.added', { names: joinList(c.added) }) : null,
        this.adminOnlyLogin && p.added.length > 0 ? tr('access.adminOnly') : null,
        p.removed.length > 0 ? tr('adminPanel.removed', { names: joinList(p.removed) }) : null,
        p.reverted.length > 0 ? tr('adminPanel.reverted', { pages: joinList(p.reverted) }) : null,
        c.reverted.length > 0 ? tr('adminPanel.reverted', { pages: joinList(c.reverted) }) : null,
        this.emptyCatalogs.length > 0 ? tr('catalog.empty', { tables: joinList(this.emptyCatalogs) }) : null,
        this.wiringNotes.linked.length > 0 ? tr('wiring.linked', { names: joinList(this.wiringNotes.linked) }) : null,
        this.wiringNotes.missed.length > 0 ? tr('wiring.missed', { routes: joinList(this.wiringNotes.missed) }) : null,
        c.internal.columns.length > 0 ? tr('clientPanel.internal', { tables: joinList(c.internal.tables), columns: joinList(c.internal.columns) }) : null,
      ].filter((l): l is string => l !== null);
      if (lines.length > 0) result = { ...result, notice: [result.notice, ...lines].filter(Boolean).join('\n') };
    }
    // UNA sola pregunta abierta por mensaje (2026-10-18, Samuel): si no hay otra (base
    // retenida, sugerencia), la de escribir descripciones. Va en el texto, sin botones
    // (sólo lo de base de datos lleva botón); guardada como offer para que un "sí" escrito
    // la conteste.
    // Cola de preguntas (2026-10-18, Samuel): todas las abiertas van al final del
    // mensaje (la de base de datos sigue en `offer`, con botón, y ya no las tapa).
    // Una pregunta sale de la cola cuando se contesta; las nuevas se suman.
    const answered = answers.map((a) => a.id);
    const fresh: Question[] = [];
    // El SQL de un módulo ya se propuso y no se aplicó: una pregunta en la cola (sin botón; el "sí" escrito la contesta).
    if (sqlRetryPaths.length > 0 && !retrySql && result.outcome !== 'failed' && result.outcome !== 'cancelled') {
      fresh.push({ id: 'module-sql', text: tr('modules.sqlRetryQuestion'), action: tr('modules.sqlRetryAction'), short: tr('modules.sqlRetryShort') });
    }
    if (result.outcome === 'success' && (result.modifiedFiles?.length ?? 0) > 0 && !isFixButtonRequest(args[0]) && !answered.includes('cart')) {
      const cartQuestion = this.cartOffer(args[1]);
      if (cartQuestion) fresh.push({ id: 'cart', text: cartQuestion, action: tr('cart.offerAction'), short: tr('cart.short') });
    }
    if (result.outcome !== 'failed' && this.describeOfferPending && !answered.includes('descriptions')) {
      fresh.push({ id: 'descriptions', text: tr('products.offerDescriptions'), action: tr('products.offerAction'), short: tr('products.offerShort') });
    }
    // Páginas que no entraron al sitio (2026-10-20): una pregunta en la cola; la de antes (si había) se reemplaza.
    let stale: string[] = [];
    if (result.outcome !== 'failed' && result.outcome !== 'cancelled' && this.pageFailures.length > 0) {
      const names = this.pageFailures.map(pageTitle);
      fresh.push({
        id: 'pages:' + this.pageFailures.join(','),
        text: names.length === 1 ? tr('pages.retryOne', { name: names[0] }) : tr('pages.retryMany', { names: joinList(names) }),
        action: tr('pages.retryAction'),
        short: tr('pages.retryShort'),
      });
      stale = open.filter((q) => q.id.startsWith('pages:')).map((q) => q.id);
      console.log('[Preguntas] páginas que fallaron: ' + this.pageFailures.join(', '));
    }
    // La zona de un rol espera a que su migración se aplique: una pregunta en la cola (el «sí» escrito la contesta).
    if (result.outcome !== 'failed' && result.outcome !== 'cancelled') {
      for (const z of this.roleZoneAsk) {
        fresh.push({ id: 'role-zone:' + z.rol, text: tr('roles.zone.question', { name: z.name, route: z.route }), action: tr('roles.zone.action'), short: tr('roles.zone.short', { name: z.name }) });
      }
    }
    if (result.outcome !== 'failed' && result.outcome !== 'cancelled') {
      for (const q of this.adminPanelNotes.ask) {
        if (!answered.includes(q.id)) fresh.push({ id: q.id, text: tr('adminPanel.removeAsk', { name: q.title }), action: tr('adminPanel.removeAction'), short: tr('adminPanel.removeShort') });
      }
    }
    const queue = nextQueue(open, result.outcome === 'failed' || result.outcome === 'cancelled' ? [] : [...answered, ...stale], fresh);
    if (queue.length > 0) result = { ...result, questions: queue };
    if (fresh.some((q) => q.id === 'cart')) console.log('[Preguntas] en cola: ' + queue.map((q) => q.id).join(', '));
    this.answerYes = new Set();
    this.describeOfferPending = false;
    this.contentNotice = null;
    // El adjunto recortado es informativo: va en el texto, no en la tarjeta de aviso.
    if (!extra) return result;
    return { ...result, notice: result.notice ? `${result.notice}\n${extra}` : extra };
  }

  /** Pedido de rol que quedó esperando respuesta del dueño (por proyecto): el siguiente mensaje se lee como esa respuesta. */
  private static pendingRoleAsk = new Map<string, { request: string; rounds: number }>();

  /**
   * Un rol nuevo (2026-10-26, roles fase 2). La IA sólo traduce el pedido a una especificación (o pregunta qué debe poder
   * hacer el rol); Wyrd la valida sin IA y escribe `<sello>_wyrd_roles_<rol>.sql`, que queda propuesta para «Aplicar».
   * null = el mensaje no era de roles: sigue el flujo normal.
   */
  private static async runRoleRequest(
    input: string,
    files: Map<string, string>,
    projectId: string | undefined,
    signal?: AbortSignal,
  ): Promise<OrchestratorResult | null> {
    const key = projectId ?? '';
    const prior = this.pendingRoleAsk.get(key);
    this.pendingRoleAsk.delete(key);
    const request = prior ? `${prior.request}\nOwner's answer: ${input}` : input;
    const rounds = (prior?.rounds ?? 0) + 1;
    const say = (chatResponse: string): OrchestratorResult => ({ modifiedFiles: [], outcome: 'success', chatResponse });
    const ask = (question: string): OrchestratorResult => {
      if (rounds < 3) this.pendingRoleAsk.set(key, { request: `${request}\nQuestion asked to the owner: ${question}`, rounds });
      return say(question);
    };
    const schemas = tableSchemas([...files].filter(([p]) => isMigrationPath(p)));
    const raw = await this.callLLM(request, roleSystemPrompt(schemas), [], signal);
    const answer = parseRoleAnswer(raw);
    if (answer.kind === 'other') return null;
    if (answer.kind === 'bad') return say(tr('roles.bad'));
    if (answer.kind === 'ask') return rounds < 3 ? ask(answer.question) : say(tr('roles.bad'));
    const plan = planRole(answer.spec, files);
    if (!plan.ok) {
      console.log('[Roles] especificación rechazada: ' + JSON.stringify(plan.errors));
      if (plan.errors.length === 0 && plan.ask.length > 0) return ask(tr('roles.askOwner', { table: plan.ask[0].table }));
      return say(tr('roles.invalid', { issues: explainRoleErrors(plan.errors, (k, v) => tr(k as never, v)) }));
    }
    // Sólo la migración (y la nota de «zona pendiente» en el manifiesto): la zona se crea cuando el dueño la haya aplicado.
    for (const [path, content] of plan.writes) {
      this.wyrdWrittenPaths.add(path);
      this.notifyFileUpdate(path, content);
    }
    this.roleZoneAsk.push({ rol: plan.spec.rol, name: plan.spec.nombre, route: plan.route });
    console.log('[Roles] rol «' + plan.spec.rol + '»: ' + plan.policies.length + ' políticas de lectura, ' + plan.actions.length + ' acciones en ' + plan.path + '; la zona ' + plan.route + ' espera a que se aplique');
    return {
      modifiedFiles: [...plan.writes.keys()],
      outcome: 'success',
      chatResponse: describeRole(plan, answer.uncovered, (k, v) => tr(k as never, v)),
    };
  }

  /** Roles cuya zona espera a que se aplique su migración (una pregunta en la cola por cada uno). */
  private static roleZoneAsk: { rol: string; name: string; route: string }[] = [];

  /**
   * «Sí, ya la apliqué» (2026-10-26): crea la zona de cada rol cuya migración ya no está pendiente. Sin IA ni créditos.
   * Si todavía no se aplicó, lo dice y la pregunta sigue en la cola.
   */
  private static runRoleZone(roles: string[], files: Map<string, string>, unapplied: string[]): OrchestratorResult {
    const done: string[] = [];
    const lines: string[] = [];
    const written = new Map<string, string>();
    let merged = new Map(files);
    for (const rol of roles) {
      const z = applyRoleZone(rol, merged, unapplied);
      if (z.kind === 'none') lines.push(tr('roles.zone.none'));
      else if (z.kind === 'waiting') { lines.push(tr('roles.zone.waiting', { name: z.nombre })); this.roleZoneAsk.push({ rol, name: z.nombre, route: z.route }); }
      else if (z.kind === 'error') lines.push(tr('roles.zone.taken', { name: rol, route: z.route }));
      else {
        for (const [p, c] of z.writes) { written.set(p, c); }
        merged = new Map([...merged, ...z.writes]);
        done.push(rol);
        lines.push(tr('roles.zone.done', { name: z.nombre, route: z.route }));
      }
    }
    for (const [path, content] of written) {
      this.wyrdWrittenPaths.add(path);
      this.notifyFileUpdate(path, content);
    }
    if (done.length > 0) console.log('[Roles] zona creada tras aplicar la migración: ' + done.join(', '));
    return { modifiedFiles: [...written.keys()], outcome: 'success', chatResponse: lines.join('\n') };
  }

  private static async runUserCommand(
    input: string,
    files: Map<string, string>,
    selectedElement: { tagName: string; className?: string } | null = null,
    projectId?: string,
    onProgress?: ProgressCallback,
    onRetry?: RetryCallback,
    onPlanReady?: (steps: BuildStep[]) => void,
    chatHistory?: Array<{ role: string; content: string }>,
    signal?: AbortSignal,
    // Los DOS parámetros del gate van AL FINAL, después de `signal`, porque
    // todos los callers de este método son posicionales: cualquier otra
    // posición desplazaría argumentos existentes en silencio.
    //
    // Sin `onPlanDecision` NO hay gate, jamás. Es la garantía por construcción
    // de que la generación inicial (StudioEngine, que llama sin callbacks) no
    // puede quedarse esperando una aprobación que nadie va a dar: no existe UI
    // que la pida en ese camino.
    onPlanDecision?: (steps: BuildStep[]) => Promise<PlanDecision>,
    planModeEnabled: boolean = false,
    // Paths de la migración propuesta y aún NO aplicada (la ejecutable del
    // historial del chat completo, no sólo de los últimos 10 mensajes que
    // recibe `chatHistory`). Ver src/utils/migrationContext.js.
    pendingMigrationPaths: string[] | null = null,
    // Migraciones propuestas y NO aplicadas según el chat (pendiente,
    // reemplazadas, descartadas…): no cuentan como historia de la base.
    unappliedMigrationPaths: string[] = [],
    // Bloque 3 (2026-10-07): fotos y PDFs adjuntos a ESTE mensaje (ya subidos
    // al almacén). Al final por la misma razón que los dos de arriba.
    attachments: ProjectAsset[] = [],
    // Modo Chat (2026-10-08): la IA SÓLO responde. Ni se clasifica el pedido:
    // va directo al carril de preguntas, que no escribe archivos. Al final por
    // la misma razón que los de arriba (callers posicionales).
    chatOnly: boolean = false,
    // Etapas para la tarjeta de progreso (2026-10-08). Lo lee parseUserCommand
    // (args[15]) y lo deja en `phaseCallback`; aquí sólo fija la posición.
    _onPhase?: PhaseCallback
  ): Promise<OrchestratorResult> {
    this.retryCount = 0;
    const startTime = Date.now();
    // Tiempos por etapa en la consola (bucket 6: 72–96 s por edición simple).
    const timer = createStageTimer();

    // "Arreglar ahora" (Publicar o la tarjeta del chat): junto a cada error, el
    // código REAL de esa línea. La IA ve los archivos sin números de línea y,
    // con sólo "línea 366", adivinaba y cambiaba otra parte (2026-10-01).
    if (isTypeFixRequest(input)) {
      input = withTypeErrorContext(input, files);
    }

    // Los atajos viejos ("plan:", "build a…", "execute next step") se quitaron
    // (2026-10-09, L1 de Samuel): escribían PLAN.md o código saltándose los
    // créditos, el plan y su aprobación; "Build a landing page…" en inglés
    // daba un PLAN.md en vez del sitio.

    // ------------------------------------------------------------------
    // CREDIT CHECK — must pass before any LLM call
    // ------------------------------------------------------------------
    // En paralelo con la revisión de créditos (bucket 6, 2026-09-30: iban en
    // serie, ~5.6 s): LEER la memoria del proyecto no llama a ningún modelo.
    // Construirla (buildFromFiles) sí puede, así que eso sigue esperando a
    // que los créditos alcancen.
    const memoryRead = projectId ? ProjectMemoryService.get(projectId) : Promise.resolve(null);
    // Archivos subidos por el usuario (2026-10-05): en paralelo; si falla, sin lista.
    const assetsPending: Promise<ProjectAsset[]> = projectId
      ? platformService.listAssets(projectId).catch(() => [])
      : Promise.resolve([]);
    const assetsNotePending: Promise<string> = assetsPending.then(buildAssetsNote).catch(() => '');
    // Si los créditos cortan antes de esperarla, que su fallo no quede suelto;
    // quien la espera abajo sigue recibiendo el error como antes.
    memoryRead.catch(() => {});

    let creditUserId: string | null = null;
    let creditAllowed = true;
    let creditReason: string | undefined;
    try {
      // Sesión local, sin red (antes auth.getUser(): 4–6 s por pedido).
      const user = await SupabaseService.getInstance().getSessionUser();
      timer.mark('session');
      if (user) {
        creditUserId = user.id;
        // Server-authoritative preflight: the pipeline must not run when the
        // user is out of credits (the server answers 402 → allowed:false).
        const creditCheck = await CreditService.canMakeCall(projectId);
        creditAllowed = creditCheck.allowed;
        creditReason = creditCheck.reason;
      }
    } catch (e) {
      console.error('[AIOrchestrator] Credit check error:', e);
      // Fail open on credit check errors
    }

    // Out of credits → stop before any LLM call. The UI renders the honest
    // "top up credits" message for this error code, choosing the wording from
    // errorReason (free-build-used vs insufficient-balance).
    timer.mark('credits');
    if (creditUserId && !creditAllowed) {
      return {
        modifiedFiles: [],
        outcome: 'failed',
        error: 'INSUFFICIENT_CREDITS',
        errorReason: creditReason,
      };
    }

    // Bloque 3 — una lectura por adjunto (Haiku), dentro de este intent. Si
    // una falla se detiene aquí: no se gasta en el resto del pedido (3A).
    let attachmentsNote = '';
    if (attachments.length > 0) {
      this.emitPhase('reading', attachments.map((a) => a.original_name).join(', '));
      const read = await readAttachments(attachments, input, signal, projectId);
      timer.mark('attachments');
      if (!read.ok) {
        return { modifiedFiles: [], outcome: 'failed', error: 'ATTACHMENT_READ_FAILED', errorReason: read.failed };
      }
      attachmentsNote = read.note;
      if (read.truncated.length > 0) {
        this.attachmentWarning = tr('orch.attachmentTruncated', { names: read.truncated.join(', ') });
      }
    }
    // Carriles que reciben el pedido como un solo texto (pregunta, heavy).
    const inputWithAttachments = attachmentsNote ? `${input}\n\n${attachmentsNote}` : input;

    // ------------------------------------------------------------------
    // LAYER 1 — ProjectMemoryService: get or build project memory
    // ------------------------------------------------------------------
    let memory = await memoryRead;
    if (!memory && projectId) {
      memory = await ProjectMemoryService.buildFromFiles(projectId, files);
    }
    timer.mark('memory');

    // ------------------------------------------------------------------
    // MODO CHAT (2026-10-08) — sólo responde, nunca cambia archivos. Los
    // botones de arreglo ("Arreglar ahora") sí arreglan: se pulsan para eso.
    // ------------------------------------------------------------------
    if (chatOnly && !isFixButtonRequest(input)) {
      const chatIntent: Intent = {
        type: 'question',
        affected_files: [],
        needs_new_files: false,
        risk: 'low',
        reasoning: 'Modo Chat: sólo responde.',
        needs_server: false,
        server_reason: '',
      };
      platformService.setIntentType('question');
      console.log('[AIOrchestrator] modo Chat: sin clasificar, directo a responder');
      this.emitPhase('answering');
      const answer = await this.answerQuestion(
        inputWithAttachments, files, memory, chatHistory, projectId, creditUserId,
        startTime, chatIntent, signal, await assetsNotePending,
        await this.savedReadingsNote(projectId, await assetsPending, input, attachments, signal)
      );
      timer.mark('answer');
      console.log('[Timing] chat mode:', timer.summary());
      return answer;
    }

    // ------------------------------------------------------------------
    // LAYER 2 — IntentClassifier: classify the user prompt
    // ------------------------------------------------------------------
    // Sin memory no hay clasificador que corra (no hay ProjectMemory que
    // pasarle), así que este fallback no puede apoyarse en el LLM para
    // needs_server. Pero SÍ tiene el prompt crudo — el mismo cinturón
    // determinista que respalda a classify() cuando Haiku falla (Cambio 2)
    // aplica igual aquí, en vez de fijar needs_server=false a ciegas.
    const noMemoryNeedsServer = promptNeedsServer(input);
    this.emitPhase('understanding');
    let intent: Intent = memory
      ? await IntentClassifier.classify(input, memory, chatHistory, signal, this.replyLanguage(), planModeEnabled)
      : {
          type: 'modify_existing' as const,
          affected_files: [],
          needs_new_files: false,
          risk: 'medium' as const,
          reasoning: 'No memory available; defaulting to modify_existing.',
          needs_server: noMemoryNeedsServer,
          server_reason: noMemoryNeedsServer ? 'deterministic signal' : '',
        };
    timer.mark('classify');
    // Modo Plan (2026-10-09, P2): pedir un plan nunca es una pregunta, aunque
    // el clasificador lo diga — seguro sin IA sobre la instrucción que ya recibe.
    if (planModeEnabled && intent.type === 'question' && asksForPlan(input)) {
      console.log('[AIOrchestrator] modo Plan: el mensaje pide un plan → no es pregunta');
      intent = { ...intent, type: 'modify_existing', risk: 'medium', reasoning: 'Plan mode: the user asked for a plan.' };
    }
    if (firstBuildNeverQuestion(intent, { canAskApproval: !!onPlanDecision, hasBrief: files.has('DESIGN.md') }) && !isFixButtonRequest(input)) {
      console.log('[AIOrchestrator] generación inicial: el pedido se construye aunque el clasificador dijo «pregunta»');
      intent = { ...intent, type: 'new_feature', risk: 'medium', reasoning: 'First generation always builds.' };
    }
    if (intent.status_line) this.emitPhase('headline', intent.status_line);

    // CANDADO DE INFRAESTRUCTURA (2026-10-16): base, cuentas, pagos, archivos,
    // IA y correo sólo con una cita literal del pedido o si el proyecto ya los
    // tiene. Sin eso, ni recetas de infraestructura ni lógica de servidor.
    let infraVerdict = allowedInfra({ claims: intent.infraClaims, request: input, files });
    // 2026-10-22: si TODAS las citas se rechazaron, un reintento del clasificador (antes: "no la pediste" a la primera).
    if (memory && infraVerdict.rejected.length > 0 && infraVerdict.quoted.length === 0 && !signal?.aborted) {
      console.warn('[Infra] todas las citas se rechazaron: un reintento del clasificador');
      const retry = await IntentClassifier.classify(input, memory, chatHistory, signal, this.replyLanguage(), planModeEnabled);
      const again = allowedInfra({ claims: retry.infraClaims, request: input, files });
      if (again.quoted.length > 0 || again.rejected.length < infraVerdict.rejected.length) {
        intent = { ...intent, infraClaims: retry.infraClaims };
        infraVerdict = again;
      }
    }
    const infraAsked = infraAsk(infraVerdict.rejected, infraVerdict.allowed, getForgeLang());
    const infraCite = infraCiteMark(infraVerdict, !!infraAsked);
    if (infraCite) console.log('[Infra] ' + infraCite);
    if (infraVerdict.quoted.length > 0 || infraVerdict.rejected.length > 0) {
      console.log('[Infra] pedido: ' + (infraVerdict.quoted.map((c) => `${c.kind} ("${c.quote}")`).join(', ') || '—') +
        (infraVerdict.rejected.length ? ' · no cuenta: ' + infraVerdict.rejected.map((c) =>
          `${c.kind} ("${c.quote}", ${c.reason === 'no-cue' ? 'la frase no pide eso' : c.reason === 'too-short' ? 'muy corta' : c.reason === 'negated' ? 'está negada' : c.reason === 'whatsapp' ? 'es por WhatsApp: sin base ni cobro' : 'no está en el pedido'})`).join(', ') : ''));
    }
    if (intent.needs_server && infraVerdict.allowed.size === 0) {
      console.warn(`[Infra] lógica de servidor sin pedirla ("${intent.server_reason}"): no se planea`);
      intent = { ...intent, needs_server: false, server_reason: '' };
    }

    // K3 (2026-10-17): datos del negocio dichos en el chat. El clasificador sólo
    // los PROPONE; el candado (el mismo del brief) los verifica contra ESTE
    // mensaje y Wyrd escribe site.json — la IA nunca escribe el archivo. Se
    // guardan antes de cualquier generación, que así ya los ve.
    const siteData = parseSiteData(files.get(SITE_JSON));
    // K3b: además, lo que el usuario AFIRMA (servicios, salud, cifras…) queda como
    // evidencia en site.json (claves, nunca su texto), y el contenido real que da
    // para una sección (cita verificada) evita que sea borrador u omitida.
    const userMessage = siteData && !chatOnly && !isFixButtonRequest(input);
    const contentKinds = userMessage ? verifiedContentKinds(input, intent.contentClaims) : [];
    this.contentKinds = contentKinds;
    if (contentKinds.length > 0) console.log('[Contenido] el usuario da contenido para: ' + contentKinds.join(', '));
    // Cinturón sin IA (K3b): un mensaje con forma de dato y sin nada que construir
    // es sólo datos aunque el clasificador diga otra cosa (se equivoca hacia construir).
    const factsOnly = !!userMessage && (intent.factsOnly === true || factsOnlyMessage(input));
    if (siteData && userMessage) {
      const withEvidence = withStated(siteData, [...statedClaimKeys(input), ...sheetStatedKeys(files.get('DESIGN.md'))], contentKinds);
      const added = (withEvidence.stated ?? []).filter((k) => !(siteData.stated ?? []).includes(k));
      if (added.length > 0) console.log('[Datos] el usuario afirma: ' + added.join(', '));
      const facts = verifiedChatFacts(input, intent.siteFacts, siteData);
      const missingSources = missingCopySources(input, intent.siteFacts, siteData);
      const proposed = proposedFactKeys(intent.siteFacts);
      const rejected = proposed.filter((k) => !facts.some((f) => f.field === k));
      if (rejected.length > 0) {
        console.warn('[Datos] propuesto por la IA y NO está en el mensaje (no se guarda): ' + rejected.join(', '));
      }
      // K4b: productos dichos en el chat (mismo candado), sólo en proyectos con catálogo.
      // Un "sí" a la pregunta abierta ya llega como su pedido explícito (el chat lo resuelve).
      // Cola de preguntas: "sí" a las descripciones (p. ej. "las dos") es su pedido explícito.
      const productOps = this.answerYes.has('descriptions') && !(intent.productOps ?? []).some((o) => o.op === 'describe')
        ? [...(intent.productOps ?? []), { op: 'describe' }]
        : intent.productOps ?? [];
      const chat = files.has(CATALOG_TS) && productOps.length > 0
        ? await this.chatProducts(input, productOps, withEvidence, files.get('DESIGN.md') ?? '', attachments, signal)
        : null;
      const withProducts = chat?.saved ? { ...withEvidence, products: chat.saved.value as NonNullable<typeof withEvidence.products> } : withEvidence;
      // K5: el carrito por WhatsApp (el "sí" a la pregunta llega con su texto). Wyrd lo
      // instala; el "sí" es la evidencia de que el negocio toma pedidos (nivel 1).
      const cartNow = files.has(CATALOG_TS) && (cartRequested(input) || this.answerYes.has('cart'));
      const withCart = cartNow ? withStated({ ...withProducts, cart: 'yes' as const }, ['orders']) : withProducts;
      // 2026-10-19 (Samuel): la moneda que el usuario ESCRIBIÓ junto a un precio ("$15") manda sobre el país.
      const writtenCurrency = currencyStated(input);
      const base = writtenCurrency && writtenCurrency !== withCart.currency ? { ...withCart, currency: writtenCurrency } : withCart;
      if (base !== withCart) console.log(`[Datos] moneda escrita: ${writtenCurrency}`);
      if (cartNow) console.log('[Carrito] pedido por WhatsApp: Wyrd instala Cart.tsx + checkout.ts (sin base de datos ni cobro); "pedidos" ya tiene evidencia');
      const { data: nextData, saved: factsSaved } = applyFacts(base, facts);
      // K5: el envío se dice con la moneda del país del negocio (nunca "$" fijo).
      const withMoney = factsSaved.map((f) => (f.field === 'shipping'
        ? { ...f, summary: `${tr('facts.your.shipping')}: ${formatShipping(f.value as Shipping, nextData.address?.country, nextData.currency)}` } : f));
      const saved = chat?.saved ? [...withMoney, chat.saved] : withMoney;
      // Sólo productos (cinturón sin IA, como los datos): no se genera.
      // El primer pedido ("Haz el sitio de mi panadería. Vendemos conchas…") siempre construye:
      // sus productos se guardan Y se arma el sitio (K5, 2026-10-18).
      const firstBuild = ![...files.keys()].some((p) => p.startsWith('src/components/sections/'));
      const onlyData = !cartNow && (factsOnly || (!firstBuild && !!chat && (!!chat.saved || chat.questions.length > 0) && productsOnlyMessage(input)));
      if (saved.length > 0 || withEvidence !== siteData || cartNow || base !== withCart) {
        files = new Map(files);
        for (const [path, content] of siteDataFiles(nextData)) {
          // K4: sin catálogo (proyecto anterior a K4), no se crea: sin migración.
          if (path === CATALOG_TS && !files.has(CATALOG_TS)) continue;
          if (files.get(path) === content) continue;
          files.set(path, content);
          this.notifyFileUpdate(path, content);
        }
      }
      if (saved.length > 0) {
        this.siteSaved = saved;
        console.log('[Datos] guardado desde el chat: ' +
          saved.map((s) => (s.copiedFrom ? `${s.field} (copia de ${s.copiedFrom})` : s.field)).join(', '));
        if (!onlyData) {
          // Mensaje mixto: la generación sigue, sabiendo que esos datos ya están guardados.
          input += `\n\n(Wyrd: the business data in this message is ALREADY saved and shown through <SiteFact>: ` +
            `${saved.map((s) => s.field).join(', ')}. Do NOT write these values in the code.` +
            (chat?.saved ? ' The products are ALREADY saved in the catalog: sections read them with useCatalog(); never write them in the code.' : '') + ')';
        }
      }
      if (cartNow) {
        input += '\n\n(Wyrd: the WhatsApp order cart is ALREADY installed: src/components/Cart.tsx and src/data/checkout.ts are written by ' +
          'Wyrd — never write or edit them, never write your own cart, and add NO database, function or payment. Your job: in the ' +
          "products/menu section put <AddToCart product={p} /> (import { AddToCart } from '@/components/Cart') inside EVERY product " +
          'card, below the price, keeping the rest of the design; the floating bag appears by itself. The business takes orders, so a ' +
          'short line such as "Haz tu pedido por WhatsApp" near the products is allowed.)';
      }
      if (onlyData) {
        if (!intent.factsOnly) console.log(chat ? '[Productos] sólo productos (cinturón sin IA): no se genera' : '[Datos] sólo datos (cinturón sin IA): no se genera');
        // Sólo datos: nada que construir. Cuesta sólo el clasificador.
        const replyBase = saved.length > 0
          ? savedFactsReply(saved, pendingFields(nextData))
          : facts.length > 0 ? tr('facts.alreadySaved')
          : missingSources.length > 0 ? copyMissingReply(missingSources[0])
          : chat && chat.questions.length > 0 ? ''
          : tr('facts.notFound');
        // K4b: lo que no se pudo hacer se pregunta (nunca se adivina), y lo escrito por la IA se avisa.
        const reply = [replyBase, chat?.note ?? '', ...(chat?.questions ?? [])].filter(Boolean).join(' ');
        if (projectId) {
          await this.logIntent({
            projectId,
            prompt: `${input} [SITE_FACTS:${saved.map((s) => s.field).join(',') || 'none'}]`,
            intentType: intent.type,
            intentRisk: intent.risk,
            modifiedFiles: saved.length > 0 ? [SITE_JSON] : [],
            affectedFiles: [],
            outcome: 'success',
            compileAttempts: 0,
            durationMs: Date.now() - startTime,
            requiredPatternIds: intent.requiredPatternIds,
            domain: intent.domain,
            classifierDefault: intent.classifierDefault,
            needsServer: false,
          });
        }
        return { modifiedFiles: [], outcome: 'success', chatResponse: reply };
      }
    }

    // Tag the open intent with its classified type so the server records it on
    // the credit transaction (audit metadata only — billing derives userId and
    // tokens server-side, never from the client).
    platformService.setIntentType(intent.type);

    // ------------------------------------------------------------------
    // Question intent — answer in chat, no file changes
    // ------------------------------------------------------------------
    // "Arreglar ahora" nunca se contesta como pregunta: hay que cambiar código.
    if (intent.type === 'question' && !isFixButtonRequest(input)) {
      this.emitPhase('answering');
      const answer = await this.answerQuestion(
        inputWithAttachments,
        files,
        memory,
        chatHistory,
        projectId,
        creditUserId,
        startTime,
        intent,
        signal,
        await assetsNotePending,
        await this.savedReadingsNote(projectId, await assetsPending, input, attachments, signal)
      );
      timer.mark('answer');
      console.log('[Timing] question lane:', timer.summary());
      return answer;
    }

    // ------------------------------------------------------------------
    // CAMBIO 4 — veredicto honesto del fix sobre proyecto sano.
    //
    // Un fix_bug sobre un proyecto que compila y sin error de runtime activo no
    // tiene nada que reparar: en vez de arrancar el pipeline y cerrar como
    // failed/0-attempts, respondemos pidiendo qué comportamiento se ve mal y
    // cerramos con outcome='success'. Cuando el fix SÍ nace de un error de
    // runtime (botón "Corregir con AI" o un ⚠ reciente en el chat), NO
    // cortocircuitamos: hay algo concreto que arreglar.
    // ------------------------------------------------------------------
    if (
      intent.type === 'fix_bug' &&
      files.size > 0 &&
      !this.hasReportedRuntimeError(input, chatHistory) &&
      // Los errores de tipos no rompen la compilación del preview: "compila"
      // no significa "no hay nada que arreglar" para "Arreglar ahora".
      !isFixButtonRequest(input)
    ) {
      // 2026-10-25 (bloque 4): «arregla x» casi nunca es un error de compilación. Antes de rendirse se busca,
      // sin IA, el texto que cita la persona en el código y lo que el SQL dice de lo que ese código toca. Con
      // pista el pedido sigue el flujo normal con esos hechos; sin pista, pregunta algo concreto.
      const lead = findFixLead(input, files, chatHistory);
      if (lead) {
        attachmentsNote = [attachmentsNote, lead.note].filter(Boolean).join('\n\n');
        console.log('[Fix] pista encontrada sin IA: ' + lead.hits.map((h) => `${h.path}:${h.line}`).join(', ') + (lead.tables.length ? ' · tablas: ' + lead.tables.join(', ') : ''));
      }
      const compiles = lead ? false : await this.currentStateCompiles(files, signal);
      if (signal?.aborted) {
        return await this.finalizeCancelled({
          input, intent, writtenPaths: [], projectId, creditUserId, startTime,
        });
      }
      if (compiles) {
        if (projectId) {
          await this.logIntent({
            projectId,
            prompt: input,
            intentType: intent.type,
            intentRisk: intent.risk,
            modifiedFiles: [],
            affectedFiles: intent.affected_files,
            outcome: 'success',
            compileAttempts: 1,
            durationMs: Date.now() - startTime,
            requiredPatternIds: intent.requiredPatternIds,
            domain: intent.domain,
            classifierDefault: intent.classifierDefault,
            needsServer: intent.needs_server,
          });
        }
        return {
          modifiedFiles: [],
          outcome: 'success',
          chatResponse: tr('orch.noLead'),
        };
      }
    }

    // ------------------------------------------------------------------
    // Fast lane: style/low-risk with a selected element — skip layers 3-5
    //
    // CAMBIO 4 — no more hardcoded 'src/App.tsx'. The fast lane only runs when the
    // selection resolved to a real file (selectedElement.filePath from the oidMap);
    // without one we fall through to the simple lane rather than editing App.tsx
    // blindly.
    //
    // El gate vive en utils/laneRouting.js — canEnterFastLane excluye además los
    // tipos que sólo el plan lane puede resolver (database_change: su entregable
    // es un .sql de supabase/migrations/, y esta lane sólo toca el archivo de la
    // selección, siempre bajo src/).
    // ------------------------------------------------------------------
    // Modo Plan (2026-09-30): con quien pueda aprobar, ningún cambio toma los
    // atajos de abajo — el gate de aprobación sólo existe en el plan lane.
    const forcePlanLane =
      planModeRequiresPlanLane({ planModeEnabled, canAskApproval: Boolean(onPlanDecision) }) ||
      // "Arreglar ahora" suele tocar varios archivos: siempre plan lane.
      isFixButtonRequest(input);
    const fastLaneFilePath = (selectedElement as { filePath?: string } | null)?.filePath;
    if (
      !forcePlanLane &&
      // Con adjuntos no: el carril rápido sólo ve el archivo seleccionado.
      attachments.length === 0 &&
      // `selectedElement &&` va delante para que TS lo estreche a no-nulo de cara
      // a runFastLane; canEnterFastLane vuelve a mirarlo vía hasSelection.
      selectedElement &&
      canEnterFastLane({
        intent,
        hasSelection: Boolean(selectedElement),
        selectionFileExists:
          typeof fastLaneFilePath === 'string' && files.has(fastLaneFilePath),
        prompt: input,
      })
    ) {
      const result = await this.runFastLane(input, files, selectedElement, signal);
      if (result.outcome === 'success' && creditUserId) {
        await this.settleCredits(intent.type, 0, 0, projectId);
      }
      if (projectId) {
        await this.logIntent({
          projectId,
          prompt: input + (result.clientSecretMark ?? ''),
          intentType: intent.type,
          intentRisk: intent.risk,
          modifiedFiles: result.modifiedFiles,
          affectedFiles: intent.affected_files,
          outcome: result.outcome || 'success',
          durationMs: Date.now() - startTime,
          requiredPatternIds: intent.requiredPatternIds,
          domain: intent.domain,
          classifierDefault: intent.classifierDefault,
          needsServer: intent.needs_server,
        });
      }
      return result;
    }

    // ------------------------------------------------------------------
    // CAMBIO 5 — clarification follow-up context. If the previous turn ended by
    // asking the user a clarifying question (logged with the [CLARIFY_ASKED]
    // marker), this message is their answer: carry the prior question into the
    // targeting prompt with a firm "do NOT ask again" so the lane decides instead
    // of looping. The previous question is the last assistant message in the
    // display history.
    // ------------------------------------------------------------------
    const previousClarifyQuestion = await this.resolvePriorClarifyQuestion(
      projectId,
      chatHistory,
    );

    // ------------------------------------------------------------------
    // Fast path: simple/low-risk edits skip Architect + Implementer + Verifier
    // ------------------------------------------------------------------
    // El gate vive en utils/laneRouting.js — isSimpleEditIntent excluye además
    // los tipos que sólo el plan lane puede resolver. database_change es el caso:
    // el targeting de esta lane filtra candidatos con isSelectableSrcFile
    // (.ts/.tsx/.js/.jsx bajo src/), así que una migración de supabase/migrations/
    // no puede ser objetivo por construcción y el intent moriría en un clarify
    // sin salida en vez de escribir el .sql.
    const isSimpleEdit = isSimpleEditIntent(intent, input);

    if (!forcePlanLane && isSimpleEdit && files.size > 0) {
      const result = await this.runSimpleLane(input, files, selectedElement, intent, projectId, signal, previousClarifyQuestion, timer, [await assetsNotePending, attachmentsNote].filter(Boolean).join('\n\n'));
      if (result.outcome === 'success' && creditUserId) {
        await this.settleCredits(intent.type, result.tokensInput ?? 0, result.tokensOutput ?? 0, projectId);
      }
      if (projectId) {
        await this.logIntent({
          projectId,
          prompt: (result.clarifyAsked ? `${input} [CLARIFY_ASKED]` : input) + (result.clientSecretMark ?? '') +
            (result.typeCheckMark ?? ''),
          intentType: intent.type,
          intentRisk: intent.risk,
          modifiedFiles: result.modifiedFiles,
          affectedFiles: intent.affected_files,
          outcome: result.outcome || 'success',
          // PIEZA 4 — telemetría cableada del simple lane (ya corrió el Verifier).
          compileAttempts: result.compileAttempts,
          errorMessage: result.outcome === 'failed' ? (result.error ?? null) : null,
          durationMs: Date.now() - startTime,
          requiredPatternIds: intent.requiredPatternIds,
          domain: intent.domain,
          classifierDefault: intent.classifierDefault,
          needsServer: intent.needs_server,
        });
      }
      timer.mark('save');
      console.log('[Timing] simple lane:', timer.summary());
      return result;
    }

    // ------------------------------------------------------------------
    // LAYER 3 — Architect: produce a step-by-step plan
    // ------------------------------------------------------------------
    const memoryFormatted = memory
      ? ProjectMemoryService.formatForPrompt(memory)
      : '';

    // ------------------------------------------------------------------
    // Context Retrieval — fetch design patterns and design context
    // ------------------------------------------------------------------
    let patterns: PatternSet | undefined;
    try {
      // Vector search uses the CLEAN user prompt only (no intent.type / domain /
      // pattern IDs / prefixes). The classifier-requested pattern IDs come from
      // the same catalog the classifier sees (patterns/registry.ts, P4); each
      // Implementer step takes only the ones for its file (T3).
      // Recetas obligatorias (2026-10-15): de la dirección y de las secciones que
      // nombra el pedido; el clasificador sólo agrega, nunca quita.
      const required = requiredRecipes({ request: input, designMd: files.get('DESIGN.md') });
      const fromClassifier = (intent.requiredPatternIds ?? []).filter((id) => !required.ids.includes(id));
      console.log(`[Recetas] obligatorias: ${required.ids.map((id) => `${id} (${required.reasons[id]})`).join(', ') || '—'}` +
        ` · el clasificador añadió: ${fromClassifier.join(', ') || '—'}`);
      const infraFiltered = filterPatterns(mergeRecipes(required.ids, intent.requiredPatternIds), infraVerdict.allowed);
      if (infraFiltered.removed.length > 0) {
        console.warn('[Infra] sin pedirlo: quitado ' + infraFiltered.removed.map((r) => `${r.id} (${KIND_LABEL.es[r.kind as keyof typeof KIND_LABEL.es]})`).join(', '));
      }
      patterns = await PatternRetriever.retrieve(input, infraFiltered.kept);
      if (patterns.blocks.length === 0) {
        console.warn('[AIOrchestrator] PatternRetriever returned no patterns');
      }
    } catch (err) {
      console.error('[AIOrchestrator] PatternRetriever threw:', err);
    }

    // Pass `files` so the per-project DESIGN.md brief is prepended to the
    // design context and reaches both Architect.plan and the Implementer steps.
    const baseDesignContext = await DesignContextService.getContext(input, files, projectId);
    // Kits (2026-10-14): los CONTRATOS de las piezas que ofrece la dirección de
    // arte (+ WhatsApp si el pedido lo menciona) viajan con el contexto de
    // diseño, que leen el planificador, el constructor y el reparador.
    const kitNote = buildKitContractsNote(
      offeredKitPieces({ direction: designDirectionOf(files), request: input, catalog: KIT_PIECES, byDirection: FIRMA_BY_DIRECTION, designMd: files.get("DESIGN.md") }),
      files, KIT_MANIFEST_PATH, KIT_PIECES,
    );
    // Direcciones de arte (2026-10-14): reglas de la versión fijada en DESIGN.md.
    const directionNote = buildDirectionNote(files);
    // 6D-P/P1: textos exactos de la ficha del cliente (si la hay); menos menú y pie lo decide sheetSkip.
    let designContext = [baseDesignContext, directionNote, kitNote, exactTextsNote(files.get('DESIGN.md'))].filter(Boolean).join('\n\n');

    const blueprint = generateBlueprintFromFiles(files);
    // El blueprint es una lista de PATHS: dice qué archivos hay, no quién usa a
    // quién. Sin esta segunda señal el Architect decidía qué es "código muerto"
    // por parecido de nombre (marcó delete sobre MenuSection.tsx creyéndolo de
    // la página Menú, cuando lo renderiza la landing). El grafo se calcula de
    // los contenidos reales — el modelo no tiene que deducir nada.
    const importedByBlock = buildImportedByBlock(files);
    // Initial build of a new project: the scaffolded layout chrome is still in
    // its template state. We detect this deterministically from the placeholder
    // brand string the template ships with — once the first build brands the
    // navbar, "App Name" is gone and this flag is false for every later edit.
    const headerContent = files.get('src/components/layout/Header.tsx') ?? '';
    const isInitialBuild = headerContent.includes('App Name');
    const sheetSkip = chromePathsSkipped(files.get('DESIGN.md'));
    // Fase 2a (2026-10-01): con una migración pendiente, el Architect la
    // modifica en vez de crear otra (una sola migración con todo).
    // Fase 2b: en pedidos de base de datos o de servidor, además, "qué objeto
    // se definió en qué migración" y la regla de no editar las aplicadas.
    const touchesDatabase = intent.type === 'database_change' || intent.needs_server === true;
    const migrationNote = [
      await assetsNotePending,
      attachmentsNote,
      buildPendingMigrationNote(pendingMigrationPaths, files),
      touchesDatabase
        ? buildMigrationObjectsNote(files, [...(pendingMigrationPaths ?? []), ...unappliedMigrationPaths])
        : '',
      // 2026-10-13: el plan no puede ordenar lo que los patrones prohíben (Fisio Norte).
      buildPatternRulesNote(patterns?.blocks.map((b) => b.id) ?? []),
    ].filter(Boolean).join('\n\n');
    // `let` y no `const`: la guardia estructural de más abajo puede sustituir
    // el payload entero por el del reintento. Los cinco campos viajan juntos
    // porque describen UN plan: adoptar los steps de un replan y conservar los
    // deletionTargets del anterior mediría los borrados nuevos contra una
    // autorización que no es la suya, y conservar los conteos del anterior
    // marcaría `[TRIMMED:N→M]` con el recorte de un plan que ya no existe.
    this.emitPhase('planning');
    let { steps, truncated, deletionTargets, objects: plannedObjects, failure: planFailure } = await Architect.plan(
      input,
      memoryFormatted,
      intent,
      designContext,
      blueprint,
      importedByBlock,
      isInitialBuild,
      signal,
      '',
      migrationNote
    );
    timer.mark('architect');

    // Cancelación durante la clasificación/planificación: nada se escribió aún.
    // Cerramos el intent como cancelado (0 archivos) y evitamos que un plan
    // vacío por abort se lea como plan ilegible.
    if (signal?.aborted) {
      return await this.finalizeCancelled({
        input, intent, writtenPaths: [], projectId, creditUserId, startTime,
      });
    }

    // Plan vacío (2026-10-16). Antes caía al carril viejo (una sola llamada,
    // sin plan, sin Verifier ni guards); ahora: plan ilegible → UN reintento
    // con el motivo; sin respuesta de la IA o ilegible dos veces → mensaje en
    // el chat y nada escrito.
    let planUnreadableMark = '';
    if (steps.length === 0 && planFailure?.kind !== 'api') {
      const reason = planFailure?.reason ?? 'plan sin pasos';
      console.warn(`[Architect] plan ilegible (${reason}) → un reintento`);
      const replan = await Architect.plan(
        input, memoryFormatted, intent, designContext, blueprint, importedByBlock,
        isInitialBuild, signal, planUnreadableNote(reason), migrationNote
      );
      if (signal?.aborted) {
        return await this.finalizeCancelled({
          input, intent, writtenPaths: [], projectId, creditUserId, startTime,
        });
      }
      ({ steps, truncated, deletionTargets, objects: plannedObjects, failure: planFailure } = replan);
      planUnreadableMark = planUnreadableTelemetry(true, steps.length > 0);
      if (steps.length === 0) {
        console.warn(`[Architect] plan ilegible otra vez (${planFailure?.reason ?? 'plan sin pasos'}): no se construye nada`);
      }
    }

    if (steps.length === 0) {
      const unavailable = planFailure?.kind === 'api';
      if (projectId) {
        await this.logIntent({
          projectId,
          prompt: input + (unavailable ? architectUnavailableTelemetry(planFailure?.reason) : planUnreadableMark),
          intentType: intent.type,
          intentRisk: intent.risk,
          modifiedFiles: [],
          affectedFiles: intent.affected_files,
          outcome: 'failed',
          errorMessage: unavailable ? PLAN_ERROR.UNAVAILABLE : PLAN_ERROR.UNREADABLE,
          durationMs: Date.now() - startTime,
          requiredPatternIds: intent.requiredPatternIds,
          domain: intent.domain,
          classifierDefault: intent.classifierDefault,
          needsServer: intent.needs_server,
        });
      }
      return {
        modifiedFiles: [],
        outcome: 'failed',
        error: unavailable ? PLAN_ERROR.UNAVAILABLE : PLAN_ERROR.UNREADABLE,
      };
    }

    // ------------------------------------------------------------------
    // G-1 — GUARDIA ESTRUCTURAL DEL INITIAL BUILD.
    //
    // En el primer build, un plan que no reclama Header.tsx, Footer.tsx e
    // Index.tsx con un step propio deja el chrome en su estado de plantilla: el
    // Implementer sólo abre `step.file_path`, así que mencionar el footer dentro
    // de la descripción de otro step no escribe el footer. El `initialBuildRule`
    // del Architect lleva prohibiendo ese plegado desde a246007/f5e99dc y la
    // regresión se repitió con esas reglas activas — un prompt es una petición,
    // no una garantía, igual que con los deletes sobre infraestructura.
    //
    // Escalón 1: un ÚNICO reintento nombrando los paths ausentes (el modelo
    // suele acertar cuando se le dice exactamente qué falta). Escalón 2, si
    // reincide: inyección determinista, más la marca [PLAN_REPAIRED:...] para
    // que la reparación sea contable y no un silencio.
    //
    // Fuera del initial build el guard no interviene jamás: un proyecto ya
    // branded puede legítimamente no tocar su header.
    // ------------------------------------------------------------------
    let planRepairedMark = '';
    if (isInitialBuild) {
      const missing = missingRequiredPaths(steps, sheetSkip);
      if (missing.length > 0) {
        console.warn('[AIOrchestrator] plan_guard missing=' + missing.join(','));
        const repaired = await Architect.plan(
          input,
          memoryFormatted,
          intent,
          designContext,
          blueprint,
          importedByBlock,
          isInitialBuild,
          signal,
          buildPlanRepairNote(missing),
          migrationNote
        );
        // Un abort DURANTE el reintento no puede caer al camino del plan vacío:
        // ahí se interpretaría como "el Architect no devolvió nada" y arrancaría
        // el heavy lane después de que el usuario ya había cancelado.
        if (signal?.aborted) {
          return await this.finalizeCancelled({
            input, intent, writtenPaths: [], projectId, creditUserId, startTime,
          });
        }
        // Un reintento vacío (error de API, JSON ilegible) no destruye el plan
        // que sí teníamos: nos quedamos con el primero y lo reparamos.
        if (repaired.steps.length > 0) {
          ({ steps, truncated, deletionTargets } = repaired);
          plannedObjects = repaired.objects ?? plannedObjects;
        }
        const stillMissing = missingRequiredPaths(steps, sheetSkip);
        if (stillMissing.length > 0) {
          steps = injectMissingSteps(steps, stillMissing);
          planRepairedMark = planRepairedTelemetry(stillMissing);
          console.warn('[AIOrchestrator] plan_guard injected=' + stillMissing.join(','));
        }
      }
    }

    // Fusible del plan sin tope (2026-10-12): la respuesta del Architect se
    // cortó por largo y sólo quedaron los pasos completos. Se calcula DESPUÉS
    // del guard porque su reintento puede haber sustituido el plan entero.
    // Formularios que de verdad guardan (F-A, 2026-10-15): el pedido nombra un
    // formulario y el plan no escribe migración → UN reintento con esa nota.
    // Sólo al construir el sitio, o al CREAR algo en un proyecto aún sin base
    // (no en "cambia el texto de contacto").
    const createsWithoutDb = /\b(agrega|añade|crea|pon|incluye|add|create|include)\b/i.test(input) &&
      ![...files.keys()].some((p) => p.startsWith('supabase/migrations/'));
    const formsNote = (isInitialBuild || createsWithoutDb) && infraVerdict.allowed.has('data')
      ? formsWithoutStorage(input, steps) : null;
    if (formsNote && !signal?.aborted) {
      console.warn('[Recetas] el pedido tiene formulario y el plan no guarda nada: un reintento del plan');
      const replan = await Architect.plan(
        input, memoryFormatted, intent, designContext, blueprint, importedByBlock, isInitialBuild, signal, formsNote, migrationNote
      );
      if (signal?.aborted) {
        return await this.finalizeCancelled({ input, intent, writtenPaths: [], projectId, creditUserId, startTime });
      }
      if (replan.steps.length > 0 && missingRequiredPaths(replan.steps, sheetSkip).length === 0) {
        ({ steps, truncated, deletionTargets } = replan);
        plannedObjects = replan.objects ?? plannedObjects;
      }
      console.log(`[Recetas] formulario tras el reintento: ${formsWithoutStorage(input, steps) ? 'SIGUE sin guardar' : 'con migración'}`);
    }

    // 6D-4b-2: ritmo de formas. Nunca más de 2 secciones seguidas con la misma forma: UN reintento del plan nombrando las rachas; si insiste, se
    // construye igual (no bloquea) y queda en consola.
    {
      const runs = rhythmRuns(steps);
      const formsInPlan = steps.filter((s) => s.form).map((s) => `${s.file_path.split('/').pop()}:${s.form}`);
      if (formsInPlan.length > 0) console.log(`[Formas] plan: ${formsInPlan.join(' · ')}`);
      for (const s of steps) if (s.form === 'free') console.log(`[Formas] forma libre en ${s.file_path}`);
      if (isInitialBuild && runs.length > 0 && !signal?.aborted) {
        console.warn(`[Formas] racha de la misma forma: ${runs.map((r) => `${r.form}×${r.paths.length}`).join(', ')}: un reintento del plan`);
        const replan = await Architect.plan(
          input, memoryFormatted, intent, designContext, blueprint, importedByBlock, isInitialBuild, signal, rhythmRepairNote(runs), migrationNote
        );
        if (signal?.aborted) {
          return await this.finalizeCancelled({ input, intent, writtenPaths: [], projectId, creditUserId, startTime });
        }
        // Solo se adopta si el plan sigue completo y mejora el ritmo; un reintento peor o vacío no destruye el plan que sí teníamos.
        if (replan.steps.length > 0 && missingRequiredPaths(replan.steps, sheetSkip).length === 0 && rhythmRuns(replan.steps).length < runs.length) {
          ({ steps, truncated, deletionTargets } = replan);
          plannedObjects = replan.objects ?? plannedObjects;
        }
        console.log(`[Formas] tras el reintento: ${rhythmRuns(steps).length === 0 ? 'sin rachas' : 'SIGUEN rachas'}`);
      }
    }

    // Infraestructura que nadie pidió en el plan (2026-10-16): UN reintento con
    // la nota; si insiste, se construye SIN crear la base y se pregunta en el chat.
    let infraUnrequestedMark = '';
    let holdDatabase = false;
    if (infraVerdict.allowed.size === 0 && planInfraPaths(steps).length > 0 && !signal?.aborted) {
      const firstPaths = planInfraPaths(steps);
      console.warn(`[Infra] el plan trae infraestructura que nadie pidió (${firstPaths.join(', ')}): un reintento`);
      const replan = await Architect.plan(
        input, memoryFormatted, intent, designContext, blueprint, importedByBlock, isInitialBuild, signal,
        unrequestedInfraNote(firstPaths), migrationNote
      );
      if (signal?.aborted) {
        return await this.finalizeCancelled({ input, intent, writtenPaths: [], projectId, creditUserId, startTime });
      }
      if (replan.steps.length > 0 && (!isInitialBuild || missingRequiredPaths(replan.steps, sheetSkip).length === 0)) {
        ({ steps, truncated, deletionTargets } = replan);
        plannedObjects = replan.objects ?? plannedObjects;
      }
      const stillPaths = planInfraPaths(steps);
      if (stillPaths.length > 0) {
        holdDatabase = true;
        infraUnrequestedMark = infraUnrequestedTelemetry(stillPaths);
        console.warn(`[Infra] el plan insiste (${stillPaths.join(', ')}): no se crea la base; se pregunta al usuario`);
      } else {
        console.log('[Infra] el reintento quitó la infraestructura no pedida');
      }
    }

    // K3c: testimonios / equipo / preguntas frecuentes sin contenido del usuario no se construyen.
    const siteNow = parseSiteData(files.get(SITE_JSON));
    if (siteNow) {
      const allowed = [...Object.entries(siteNow.content ?? {}).filter(([, v]) => v).map(([k]) => k), ...this.contentKinds];
      const omit = dropOmittedSteps(steps, allowed);
      if (omit.dropped.length > 0) {
        console.warn('[Contenido] sin contenido del usuario, no se construye: ' + omit.dropped.map((d) => `${d.kind} (${d.file})`).join(', '));
        if (omit.nothingLeft) {
          const kinds = [...new Set(omit.dropped.map((d) => d.kind))];
          return { modifiedFiles: [], outcome: 'success', chatResponse: tr('content.needed', { list: kinds.map((k) => tr(`content.kind.${k}` as Parameters<typeof tr>[0])).join(', ') }) };
        }
        steps = omit.steps;
        this.contentNotice = tr('content.skipped', { list: [...new Set(omit.dropped.map((d) => tr(`content.kind.${d.kind}` as Parameters<typeof tr>[0])))].join(', ') });
      }
    }

    // 6E-F · Y1/Y2: el plan no trae dependencias imposibles ni toca los datos que escribió Wyrd.
    {
      const own = dropOwnedSteps(steps, this.wyrdDataPaths(files));
      if (own.dropped.length > 0) {
        console.warn(`[Plan] pasos sobre archivos de Wyrd quitados: ${own.dropped.join(', ')}`);
        steps = own.steps;
      }
      const clean = sanitizeRequires(steps);
      if (clean.fixes.length > 0) {
        console.warn(`[Plan] dependencias imposibles quitadas: ${clean.fixes.map((f) => `paso ${f.order} → ${f.dep} (${f.why})`).join('; ')}`);
        steps = clean.steps;
      }
    }

    const truncatedMark = planTruncatedTelemetry(truncated, steps.length);

    // El plan final (post-trim, post-guard) se notifica a la UI antes de ejecutar; punto de anclaje del gate.
    onPlanReady?.(steps);

    // ------------------------------------------------------------------
    // GATE DEL PLAN — última parada antes de que el Implementer escriba nada.
    //
    // Va aquí y no antes porque lo que se aprueba tiene que ser el plan REAL:
    // post-trim y post-guard, el mismo array de steps que acaba de ver la UI
    // por `onPlanReady`. Aprobar un plan y ejecutar otro sería peor que no
    // preguntar.
    //
    // Dos condiciones, ambas necesarias: que haya callback (si nadie puede
    // contestar, no se pregunta) y que `shouldGatePlan` diga que sí. La
    // decisión de CUÁNDO parar vive entera en planGate.js; aquí sólo se
    // ejecuta la pausa.
    // ------------------------------------------------------------------
    // Revisión de la regla de migraciones (sólo diagnóstico, en consola).
    {
      const migrationCheck = checkMigrationPlan(steps, pendingMigrationPaths, files);
      if (migrationCheck.merged.length > 0) {
        console.log('[AIOrchestrator] migración fusionada en', migrationCheck.merged);
      }
      if (migrationCheck.alongside.length > 0) {
        console.log('[AIOrchestrator] migración nueva junto a la pendiente (se proponen juntas):',
          migrationCheck.alongside, '+', pendingMigrationPaths);
      }
      if (migrationCheck.touchesApplied.length > 0) {
        console.warn('[AIOrchestrator] el plan modifica una migración que NO está pendiente (¿ya aplicada?):',
          migrationCheck.touchesApplied);
      }
    }

    if (onPlanDecision && shouldGatePlan(steps, planModeEnabled)) {
      let decision: PlanDecision;
      try {
        timer.mark('before-approval');
        decision = await onPlanDecision(steps);
        timer.mark('approval (user)');
      } catch {
        // Fail-closed: si la promesa del callback revienta o se rechaza, no
        // sabemos qué contestó el usuario. Ante la ambigüedad no se ejecuta —
        // el coste de no hacer un cambio que se pidió es que lo repita; el de
        // hacer uno que no se aprobó puede ser un delete.
        decision = 'rejected';
      }

      // El abort se mira PRIMERO, antes que la decisión: si el usuario canceló
      // mientras la pregunta estaba en pantalla, el turno terminó cancelado
      // gane quien gane la carrera con el click. Mismo camino de cierre que
      // cualquier otra cancelación de este método, misma marca [CANCELLED].
      if (signal?.aborted) {
        return await this.finalizeCancelled({
          input, intent, writtenPaths: [], projectId, creditUserId, startTime,
          planSteps: steps,
        });
      }

      if (decision === 'rejected') {
        // Un rechazo es una cancelación decidida antes de ejecutar: mismo
        // outcome 'cancelled' del enum existente, cero columnas nuevas (R2).
        // `writtenPaths: []` no es una suposición sino un hecho del sitio donde
        // estamos — el Implementer todavía no ha corrido, así que no hay nada
        // que persistir y no se cobra ni un crédito.
        //
        // `planSteps: steps` es toda la telemetría del rechazo: el plan que se
        // rechazó viaja entero en la columna `plan_steps`, que es donde
        // AIHistoryPanel lo lee. Por eso el sufijo del prompt es sólo la marca.
        const rejected = await this.finalizeCancelled({
          input, intent, writtenPaths: [], projectId, creditUserId, startTime,
          planSteps: steps,
          mark: planRejectedTelemetry(),
        });
        // El mensaje del cierre genérico ("se conservaron 0 archivos") sería
        // cierto pero desorientador: aquí no se conservó nada porque nada llegó
        // a escribirse. El resto del resultado —outcome, modifiedFiles— se
        // respeta tal cual lo dejó finalizeCancelled.
        return { ...rejected, chatResponse: tr('orch.planRejected') };
      }

      // "Revisar" (2026-10-08, R1 de Samuel): el usuario editó el plan. Se
      // vuelve a correr el pedido con su versión y se construye directo; sólo
      // si el plan nuevo BORRA algo que el anterior no borraba se le vuelve a
      // preguntar. Los adjuntos ya se leyeron y guardaron: se reusan, sin cobrar.
      if (typeof decision === 'object' && decision.kind === 'edited') {
        const previous = steps;
        console.log('[AIOrchestrator] plan editado por el usuario: se vuelve a planear con su versión');
        return await this.runUserCommand(
          buildEditedPlanInput(input, previous, decision.text),
          files, selectedElement, projectId, onProgress, onRetry, onPlanReady, chatHistory, signal,
          (next) => (addsDeletions(next, previous) ? onPlanDecision(next) : Promise.resolve('approved' as const)),
          true, pendingMigrationPaths, unappliedMigrationPaths,
          attachments.map((a) => ({ ...a, has_reading: true })),
          false
        );
      }
      // 'approved' → el pipeline sigue de largo, idéntico al de siempre.
    }

    // BASE DE DATOS (2026-10-12): si el plan escribe migraciones o funciones y
    // el proyecto no tiene base, se crea EN PARALELO al build (1–3 min, tapado
    // por los ~6 min de construcción). Se espera antes de desplegar funciones.
    // Nunca lanza: un fallo se dice en el chat y deja el proyecto sin base.
    // El módulo de cuentas trae su propia migración: si se va a instalar, también hace falta la base.
    // La ruta que el plan declaró para cada página nueva (Wyrd arma App.tsx con ella).
    this.plannedRoutes = Object.fromEntries(
      steps
        .filter((s) => s.action !== 'delete' && (s.route || s.routes?.length || s.access) && PAGE_FILE.test(s.file_path))
        .map((s) => {
          const routes = s.routes?.length ? s.routes : s.route ? [s.route] : [];
          const simple = routes.length === 1 && (!s.access || s.access === 'public');
          return [s.file_path, simple ? routes[0] : { routes, ...(s.access ? { access: s.access } : {}) }];
        }),
    );
    const moduleNeedsDb = modulesToInstall(files, MODULES, MODULE_MANIFEST_PATH, { allowed: infraVerdict.allowed, init: isInitialBuild })
      .some((m) => m.sql.length > 0);
    const databaseJob = projectId && (planNeedsDatabase(steps) || moduleNeedsDb) && !holdDatabase
      ? this.ensureProjectDatabase(projectId)
      : Promise.resolve(null);

    // ------------------------------------------------------------------
    // PLAN DE OBJETOS (2026-10-15): validar el medio de cada objeto, buscar
    // sus fotos (con tope) y pasar el plan decidido al constructor.
    // ------------------------------------------------------------------
    const objectPlan = await this.resolveObjectPlan(plannedObjects, files, signal);
    if (objectPlan) designContext = `${designContext}\n\n${objectPlan.note}`;
    // Las rutas del sitio (las del plan + las de las páginas que ya existen): cada paso las ve, así los enlaces las usan tal cual.
    const routesNote = this.siteRoutesNoteFor(files, steps, infraVerdict.allowed, isInitialBuild);
    if (routesNote) designContext = `${designContext}\n\n${routesNote}`;

    // ------------------------------------------------------------------
    // LAYER 4 — Implementer: execute each step
    // ------------------------------------------------------------------
    const implResult = await Implementer.execute(
      steps,
      files,
      memory!,
      onProgress,
      patterns,
      designContext,
      signal,
      // CAMBIO 1 — mismo blueprint que recibió el Architect: forma el prefijo
      // estático cacheado compartido entre las tres lanes de esta generación.
      blueprint,
      // Capa 1 → Capa 2: lo que el usuario nombró para eliminar. Es la
      // referencia EXTERNA al plan contra la que el guard mide cada delete; sin
      // ella el plan sólo puede borrar lo que ya estaba huérfano pre-intent.
      deletionTargets,
      // Fase 2b: no son historia de la base (no darlas como "definición actual").
      [...(pendingMigrationPaths ?? []), ...unappliedMigrationPaths],
      // Bloque 3: cada paso ve la descripción de las fotos y el texto de los PDFs.
      attachmentsNote
    );
    let modifiedFilesMap = implResult.files;
    this.pinWyrdData(modifiedFilesMap, files);
    const { failedSteps, skippedSteps, deletedPaths, rejectedDeletes } = implResult;
    // Las fotos de objetos quedan registradas en DESIGN.md con su papel.
    if (objectPlan?.designMd && !modifiedFilesMap.has('DESIGN.md')) {
      modifiedFilesMap = new Map(modifiedFilesMap).set('DESIGN.md', objectPlan.designMd);
    }

    // ------------------------------------------------------------------
    // CUARTOS SIN CONSTRUIR (2026-10-12, clínica dental ae73ed0b) — lo que el
    // código recién escrito importa y no existe lo construye el Implementer,
    // con los patrones de su ruta y el contrato de site.ts, en vez de dejarlo
    // al Verifier (que lo recreaba a ciegas). Se mira el código real, no el
    // plan: funciona sea cual sea la razón por la que el plan lo dejó fuera.
    // ------------------------------------------------------------------
    const missingBuilt: string[] = [];
    {
      const attempted = new Set<string>();
      for (let round = 0; round < MISSING_MODULES_MAX_ROUNDS; round++) {
        if (implResult.cancelled || signal?.aborted) break;
        const room = MISSING_MODULES_MAX_FILES - attempted.size;
        if (room <= 0) break;
        const missing = findMissingModules(modifiedFilesMap, files)
          .filter((m) => !attempted.has(m.path))
          // Las piezas de kit no las escribe la IA: las copia withKitPieces al verificar.
          .filter((m) => !KIT_PATH_BASES.has(m.path.replace(/\.(tsx?|jsx?)$/, '')))
          .filter((m) => !MODULE_PATH_BASES.has(m.path.replace(/\.(tsx?|jsx?)$/, '')))
          .slice(0, room);
        if (missing.length === 0) break;
        console.warn(`[Completar] faltan ${missing.length} archivos: ${missing.map((m) => m.path).join(', ')}`);

        let order = steps.reduce((max, s) => Math.max(max, s.order), 0);
        const extra: BuildStep[] = missing.map((m) => stepForMissing(m, ++order));
        const done = steps.length;
        const extraResult = await Implementer.execute(
          extra, modifiedFilesMap, memory!,
          (n, total, file, description) => onProgress?.(done + n, done + total, file, description),
          patterns, designContext, signal, blueprint, [],
          [...(pendingMigrationPaths ?? []), ...unappliedMigrationPaths],
          attachmentsNote
        );
        missing.forEach((m) => attempted.add(m.path));
        modifiedFilesMap = extraResult.files;
        steps = [...steps, ...extra];
        failedSteps.push(...extraResult.failedSteps);
        skippedSteps.push(...extraResult.skippedSteps);
        implResult.completedSteps.push(...extraResult.completedSteps);
        missingBuilt.push(...extraResult.completedSteps.map((s) => s.file_path));
        if (extraResult.cancelled) implResult.cancelled = true;
      }
    }
    const missingBuiltMark = missingBuiltTelemetry(missingBuilt);

    // Un delete rechazado por el guard de infraestructura no rompe el run (se
    // salta y sigue), así que sin esta marca no dejaría rastro consultable: el
    // console.warn del Implementer vive en el navegador, no en los logs del
    // servidor. Mismo patrón que [PARTIAL:...] — sufijo en el prompt, sin tocar
    // columnas ni enums de forge_intent_log.
    // Cada entrada lleva su motivo (`<path>:<reason>`) porque ya hay dos guards
    // que rechazan deletes y el log es lo único consultable por SQL: sin el
    // sufijo, un delete caído por el guard de huérfanas (still_imported) sería
    // indistinguible de uno caído por infraestructura (undeletable).
    // Los targets se registran SIEMPRE que existan, pasen o no los deletes: son
    // la autorización, y auditar un borrado exige poder contrastar qué se borró
    // contra qué nombró el usuario. Mismo patrón de sufijo que [PARTIAL:...],
    // [DELETE_REJECTED:...] y [RESTORED:...] — sin tocar columnas ni enums.
    const targetsMark = deletionTargetsTelemetry(deletionTargets);
    const rejectedDeleteMark = rejectedDeletes.length > 0
      ? ` [DELETE_REJECTED:${rejectedDeletes.map(r => `${r.path}:${r.reason}`).join(',')}]`
      : '';
    if (rejectedDeletes.length > 0) {
      console.warn('[AIOrchestrator] delete_rejected:', rejectedDeletes);
    }

    // CAMBIO 2 — cancelación durante el plan: el step en vuelo ya se descartó en
    // el Implementer; persistimos SÓLO los steps completos y cerramos el intent
    // como cancelado. NO llamamos al Verifier (no fixes post-cancelación); el
    // preview se recompila solo cuando StudioEngine recibe estos archivos.
    if (implResult.cancelled || signal?.aborted) {
      const writtenPaths = this.persistCompleted(modifiedFilesMap, files, deletedPaths);
      if (projectId && writtenPaths.length > 0) {
        await ProjectMemoryService.updateAfterChange(projectId, writtenPaths, modifiedFilesMap);
      }
      return await this.finalizeCancelled({
        input, intent, writtenPaths, projectId, creditUserId, startTime,
        planSteps: implResult.completedSteps,
      });
    }

    // Sanitize CSS imports — enforce that only src/index.css is used as the global CSS entry
    for (const [path, content] of modifiedFilesMap) {
      if (path.endsWith('.tsx') || path.endsWith('.ts')) {
        const sanitized = content.replace(
          /import\s+['"][^'"]*(?:globals|global)\.css['"]/g,
          `import './index.css'`
        );
        if (sanitized !== content) {
          console.warn(`[AIOrchestrator] Rewrote globals.css import in ${path} → index.css`);
          modifiedFilesMap.set(path, sanitized);
        }
      }
    }

    // ------------------------------------------------------------------
    // Design-brief guard — if the Implementer's write to src/index.css dropped
    // any part of the brief block (the 5 --brand-* vars, the body background/
    // foreground/font wiring, or the h1–h6 heading font), restore it before the
    // file is persisted. Font families are read from DESIGN.md. Runs before the
    // Verifier so the restored CSS is compile-checked like any other write.
    // ------------------------------------------------------------------
    // Con dirección fijada el tema vive en src/theme.css (withDesignTheme): este
    // guardián es sólo para los proyectos viejos, con la marca en index.css.
    if (modifiedFilesMap.has('src/index.css') && !parseArtDirection(files.get('DESIGN.md') ?? '')) {
      const { css: guardedCss, guarded, restored } = reinjectBrandBriefIfDropped(
        modifiedFilesMap.get('src/index.css')!,
        files.get('src/index.css'),
        files.get('DESIGN.md')
      );
      if (guarded) {
        modifiedFilesMap.set('src/index.css', guardedCss);
        console.warn(`[AIOrchestrator] Brief guard: restored ${restored.join(', ')} dropped by the Implementer write to src/index.css`);
      }
    }

    // ------------------------------------------------------------------
    // Dependency audit (P0-2) — after the Implementer's writes, ensure every
    // bare import in the written .ts/.tsx is declared in the project's
    // package.json so the exported zip builds outside Wyrd. The preview runtime
    // resolves these via vendor/alias/esm.sh, but an offline `npm install` does
    // not. Deterministic, no LLM. Added to the write set so the update is
    // verified and persisted alongside the step's files.
    // ------------------------------------------------------------------
    const depAudit = this.auditDependencies(modifiedFilesMap, files);
    if (depAudit) {
      modifiedFilesMap.set(depAudit.path, depAudit.content);
    }
    // Lo que tocó la auditoría se recuerda para no confundirlo después con una
    // reparación del Verifier fuera del plan: son causas distintas y merecen
    // mensajes distintos.
    const auditedDeps = depAudit?.added ?? [];
    const auditedPath = depAudit?.path ?? null;

    // 6E-F · Y1: secciones que el plan creó y nadie monta → Index se arma sin IA, en el orden del plan.
    if (isInitialBuild) {
      const mount = mountOrphanSections({ steps, files: modifiedFilesMap });
      if (mount) {
        modifiedFilesMap = mount.files;
        console.warn(`[Index] secciones creadas sin montar: Index armado por Wyrd con ${mount.mounted.join(', ')}`);
      }
    }

    // R2 · D3: revisión de datos con IA — reescribe lo que el texto afirme sin que el pedido ni el material lo digan.
    await this.reviewFacts(modifiedFilesMap, `${inputWithAttachments}\n\n${files.get('DESIGN.md') ?? ''}`, [...statedClaimKeys(inputWithAttachments), ...sheetStatedKeys(files.get('DESIGN.md'))], signal);

    // ------------------------------------------------------------------
    // LAYER 5 — Verifier: compile-check and auto-fix
    // ------------------------------------------------------------------
    let verifyResult;
    timer.mark('implement');
    try {
      this.emitPhase('checking');
      // Páginas nuevas que fallaron tras sus reintentos (2026-10-20): sin archivo no hay ruta; el
      // menú y el pie pierden su enlace (withAppRoutes) y el chat pregunta si se intenta otra vez.
      for (const f of failedSteps) {
        const p = f.step.file_path;
        if (f.step.action === 'create' && PAGE_FILE.test(p) && !(modifiedFilesMap.get(p) ?? files.get(p)) && !this.pageFailures.includes(p)) {
          this.pageFailures.push(p);
        }
      }
      verifyResult = await Verifier.verify(
        this.withFormRegistry(this.withSiteData(this.withDesignTheme(this.withAppRoutes(this.withAdminPanels(this.withClientRoles(this.withClientPanels(this.withModules(this.withKitPieces(modifiedFilesMap, files), files, infraVerdict.allowed, isInitialBuild), files, isInitialBuild, deletedPaths), files), files, isInitialBuild, deletedPaths), files, isInitialBuild), files), files), files), files, onRetry, signal, 3, designContext, blueprint, deletedPaths, patterns
      );
      timer.mark('verify');
    } catch (e) {
      // Cancelación durante el verify: no se lanzan más fixes. Persistimos los
      // steps ya completos (los archivos que el Implementer terminó) y cerramos
      // como cancelado, igual que un abort mid-plan.
      if (isAbortError(e)) {
        const writtenPaths = this.persistCompleted(modifiedFilesMap, files, deletedPaths);
        if (projectId && writtenPaths.length > 0) {
          await ProjectMemoryService.updateAfterChange(projectId, writtenPaths, modifiedFilesMap);
        }
        return await this.finalizeCancelled({
          input, intent, writtenPaths, projectId, creditUserId, startTime,
          planSteps: implResult.completedSteps,
        });
      }
      throw e;
    }

    const finalFiles = verifyResult.files;

    // La restauración determinista es lo único del pipeline cuya CONFIRMACIÓN
    // positiva vivía sólo en la consola del navegador: en Render su firma es
    // una ausencia (el lote no genera línea [repair]), y una ausencia no se
    // consulta por SQL. Mismo patrón que [PARTIAL:...] y [DELETE_REJECTED:...]
    // — sufijo en el prompt del intent log, sin tocar columnas ni enums — así
    // que "qué archivos repuso el verify, y en qué intents" pasa a ser una
    // query sobre forge_intent_log.
    // En un run fallido el verify devuelve el original intacto, así que la marca
    // ahí significa "lo repuso durante los intentos, pero el run no persistió":
    // es justo lo que hay que poder distinguir al consultarlo.
    const restoredMark = (verifyResult.restoredPaths ?? []).length > 0
      ? ` [RESTORED:${(verifyResult.restoredPaths ?? []).join(',')}]`
      : '';

    // El escaneo determinista de referencias post-delete: cuántas veces el
    // Implementer devuelve un descableado INCOMPLETO (borra la página, deja el
    // `<Menu />` en App.tsx). El compile no lo ve —esbuild no reporta
    // identificadores no definidos— así que sin esta marca el diff corto sólo
    // se manifiesta como un preview roto que nadie puede contar. La marca se
    // emite dispare o no el verde final: si una ronda de repair descableó al
    // consumidor, el intent acaba en 'success' y la marca es justo lo que dice
    // que hubo que repararlo. Mismo patrón de sufijo que [PARTIAL:...],
    // [DELETE_REJECTED:...] y [RESTORED:...] — sin tocar columnas ni enums.
    const danglingMark = danglingRefsTelemetry(verifyResult.danglingRefs ?? []);
    // Bucket 6 — segunda puerta: ¿quedaron errores de tipos (no publicable)?
    const typeCheckMark = typeCheckTelemetry(verifyResult.typeCheck, verifyResult.typeErrors?.length ?? 0);
    warnIfTypesUnchecked(verifyResult.typeCheck);

    // Contrato código ↔ base (2026-10-13, Fisio Norte): columnas o tablas que
    // el código de ESTE pedido usa y las migraciones no crean → un intento de
    // reparación. Va antes del diff-write, así lo que arregle se persiste solo.
    let contractMark = '';
    this.checksLeft = [];
    this.unusedAssets = [];
    let contractLeft = 0;
    let formFiles: string[] = [];
    if (verifyResult.success) {
      // Las revisiones de abajo pueden tardar minutos sin tocar los pasos: una línea propia en la pantalla.
      this.emitPhase('polishing');
      const turnChanged = [...finalFiles].filter(([p, c]) => files.get(p) !== c).map(([p]) => p);
      const contract = await Verifier.repairContract(
        finalFiles, files, turnChanged, turnChanged.some((p) => isMigrationPath(p)), signal, designContext, blueprint
      );
      for (const [p, c] of contract.files) {
        if (finalFiles.get(p) !== c) { finalFiles.set(p, c); this.notifyFileUpdate(p, c); }
      }
      contractMark = contractTelemetry(contract.before, contract.after);
      contractLeft = contract.after;
      formFiles = [...new Set((contract.formIssues ?? []).map((i) => i.path))];

      // Revisor por dirección (2c, 2026-10-15): una vez, al final de la construcción.
      // 4b-2b: las formas de sección planeadas viajan al revisor, que compara la marca de cada archivo.
      const plannedForms = Object.fromEntries(steps.filter((s) => s.form && isSectionPath(s.file_path) && s.action !== 'delete').map((s) => [s.file_path, s.form as string]));
      const lint = await Verifier.repairDirection(finalFiles, files, turnChanged, signal, designContext, blueprint, plannedForms);
      for (const [p, c] of lint.files) {
        if (finalFiles.get(p) !== c) { finalFiles.set(p, c); this.notifyFileUpdate(p, c); }
      }
      // 4b-2b: la tabla «Section forms» de DESIGN.md (planeada y construida), las formas libres y el ritmo de lo construido.
      {
        const md = finalFiles.get('DESIGN.md');
        if (md && (parseArtDirection(md)?.version ?? 1) >= 2) {
          const rows = sectionFormRows(finalFiles, plannedForms);
          for (const r of rows) if (r.built === 'free') console.log(`[Formas] forma libre en ${r.path}: ${r.free || 'sin descripción'}`);
          for (const r of builtRhythm(finalFiles)) console.warn(`[Formas] racha construida en ${r.page}: ${r.form}×${r.paths.length}`);
          const next = withSectionFormsTable(md, rows);
          if (next !== md) { finalFiles.set('DESIGN.md', next); this.notifyFileUpdate('DESIGN.md', next); }
        }
      }
      if (lint.report) {
        contractMark += directionTelemetry(lint.report);
        if (projectId) void platformService.postLintRun(projectId, { ...lint.report, lane: 'plan' });
        this.noteHeroMismatch(lint.report);
      }

      // Enlaces internos a rutas que no existen y que no se pudieron corregir sin IA (2026-10-20).
      const links = await Verifier.repairLinks(finalFiles, files, signal, designContext, blueprint);
      for (const [p, c] of links.files) {
        if (finalFiles.get(p) !== c) { finalFiles.set(p, c); this.notifyFileUpdate(p, c); }
      }

      // Revisión visual (O-A, 2026-10-15): la página pintada, en laptop y celular.
      const visual = await Verifier.reviewVisual(finalFiles, files, turnChanged, signal, designContext, blueprint);
      for (const [p, c] of visual.files) {
        if (finalFiles.get(p) !== c) { finalFiles.set(p, c); this.notifyFileUpdate(p, c); }
      }
      contractMark += visualTelemetry(visual.report);
      this.afterVisualReview(visual.report, projectId, finalFiles, turnChanged, designContext, blueprint, 'plan');

      // Revisión automática del sitio (wyrdChecks): va después de todos los repairs y antes de pinWyrdData y del guardado.
      const checks = await Verifier.repairSiteChecks(finalFiles, files, signal, designContext, blueprint);
      for (const [p, c] of checks.files) {
        if (finalFiles.get(p) !== c) { finalFiles.set(p, c); this.notifyFileUpdate(p, c); }
      }
      this.checksLeft = errorRules(checks.remaining);
      this.unusedAssets = checks.unused;
    }

    if (verifyResult.success) this.pinWyrdData(finalFiles, files, true);
    this.finalApp = finalFiles.get('src/App.tsx') ?? null;

    if (verifyResult.success) {
      // ----------------------------------------------------------------
      // PIEZA 2 — Diff-write: persistir TODO path cuyo contenido en el
      // resultado del Verifier difiera del original, no sólo los archivos de
      // los steps. El Verifier pudo reparar un error preexistente FUERA del
      // plan (p. ej. ContactSection mientras el plan sólo tocaba HeroSection);
      // esa reparación compiló verde y debe persistir, no descartarse.
      // ----------------------------------------------------------------
      const diffPaths: string[] = [];
      for (const [path, content] of finalFiles) {
        if (!files.has(path) || files.get(path) !== content) {
          if (!diffPaths.includes(path)) diffPaths.push(path);
        }
      }

      // Reparaciones fuera del plan: paths del diff que no son file_path de
      // ningún step. Alimentan el warning honesto.
      const planPaths = new Set(
        steps.map(s => s.file_path).filter((p): p is string => !!p)
      );
      // package.json escrito por la auditoría de dependencias NO es una
      // reparación fuera del plan: es la declaración de un import nuevo. Sale de
      // `extras` para que no herede el mensaje equivocado.
      // Lo que escribió Wyrd (módulos, manifiesto, App.tsx armado, enlaces) tampoco es una reparación (2026-10-20).
      const extras = userFacingPaths(diffPaths.filter(p => !planPaths.has(p) && p !== auditedPath && !this.paletteMapped.has(p) && !this.wyrdWrittenPaths.has(p)));

      // ----------------------------------------------------------------
      // PIEZA 3 — fallo parcial honesto. Algún step murió por sobrecarga
      // temporal del modelo (529 tras agotar reintentos) o quedó saltado por
      // cascada de dependencias. El trabajo válido ya está persistido y
      // compiló, así que el outcome sigue siendo 'success', pero lo avisamos y
      // ofrecemos completar lo que falta.
      // ----------------------------------------------------------------
      const partialSteps: BuildStep[] = [
        ...failedSteps.map(f => f.step),
        ...skippedSteps,
      ];
      const hasPartial = partialSteps.length > 0;
      const partialOrders = partialSteps.map(s => s.order).sort((a, b) => a - b);
      const describeStep = (s: BuildStep): string =>
        s.file_path || s.description?.slice(0, 60) || tr('orch.step', { order: s.order });
      const firstFailedStep = failedSteps[0]?.step ?? skippedSteps[0];
      const suggestedAction = hasPartial && firstFailedStep
        ? tr('orch.completeMissing', { description: firstFailedStep.description })
        : undefined;

      // ----------------------------------------------------------------
      // PIEZA B — timestamp determinista de migraciones. El modelo emite
      // siempre el 20240101000000 de la documentación de Supabase, así que la
      // segunda migración de un proyecto PISA a la primera en forge_files
      // (clave (project_id, path)). El renombrado ocurre AQUÍ, en el cliente,
      // contra un único instante para todo el lote: el nombre de una migración
      // es su identidad y su orden, no un detalle cosmético, y pedirle la fecha
      // al modelo reintroduce el fallo por otra vía (no sabe qué hora es).
      // Un preexistente EN SU SITIO no se renombra: un intent que MODIFICA una
      // migración previa debe escribir sobre ella, no duplicarla.
      // ----------------------------------------------------------------
      // CIRUGÍA 2.2 — el DIRECTORIO también se resuelve aquí, no lo elige el
      // modelo. `supabase/migrations/` es el prefijo del que cuelga TODO lo que
      // reconoce una migración (el renombrado, la marca [DDL_PROPOSED:], el
      // botón de aprobación, el contexto de schema que vuelve al modelo), y la
      // única regla de prompt que lo nombraba no llega al plan lane — que es
      // justo la lane a la que laneRouting manda siempre un database_change.
      // Un proyecto real escribió `src/db/migrations/…` y la cadena entera se
      // apagó sin un solo aviso. La normalización se activaba sólo en los
      // intents `database_change`; C-D le añade la vía por contenido (ver el
      // gate más abajo), porque un .sql que llega al plan bajo otra etiqueta
      // esquivaba el barrido entero.
      //
      // C-D'' — EL BARRIDO. `diffPaths` sólo contiene lo que el modelo tocó en
      // ESTE intent, así que la recuperación de C-D' —que ya funciona— sólo
      // disparaba si el modelo reescribía el huérfano, cosa que no tiene motivo
      // para hacer. El checkpoint sobre el proyecto 510afe69 lo enseñó en vivo:
      // la migración nueva normalizó perfecta y `create_pedidos_c2.sql`
      // sobrevivió sin entrar jamás a la función. Los candidatos se barren del
      // mapa COMPLETO del proyecto (estado pre-intent) y se unen a la entrada:
      // C-D' enseñó al sistema a reparar lo que ve, esto le enseña a mirar.
      //
      // C-D — EL GATE YA NO ES SÓLO LA ETIQUETA. Sigue entrando todo
      // `database_change` (un intent así activa el barrido aunque su plan aún
      // no traiga un path reconocible), y AL LADO entra el CONTENIDO: si el
      // lote toca migraciones —cualquier `.sql`, o cualquier cosa bajo
      // `supabase/migrations/`— se barre diga lo que diga el clasificador. La
      // etiqueta la produce un LLM, y un `.sql` que llegaba al plan bajo otro
      // intent_type esquivaba el barrido ENTERO. Es un OR: añade activaciones,
      // no quita ninguna. Y dos exclusiones, ambas cinturón:
      //  - lo que ya viene en `diffPaths` no se añade dos veces (el modelo
      //    reescribió el huérfano): una sola escritura, con el contenido nuevo.
      //  - lo que el plan BORRÓ no se resucita: un huérfano que este intent
      //    eligió eliminar no es un archivo que haya que recolocar.
      const sweptOrphans = (intent.type === 'database_change' || touchesMigrations(diffPaths))
        ? orphanMigrationCandidates(files).filter(
            p => !diffPaths.includes(p) && !deletedPaths.includes(p)
          )
        : [];
      if (sweptOrphans.length > 0) {
        console.log('[AIOrchestrator] huérfanos .sql barridos del proyecto:',
          sweptOrphans.join(', '));
      }
      // La entrada real de la normalización, y también la lista que se recorre
      // al persistir: un huérfano barrido tiene que ESCRIBIRSE en su destino,
      // no sólo aparecer en el mapa de renombrados.
      const migrationInputPaths = [...diffPaths, ...sweptOrphans];

      const migrationRenames = resolveMigrationTargets(migrationInputPaths, files, Date.now(), {
        normalizeDir: intent.type === 'database_change' || touchesMigrations(migrationInputPaths),
      });
      if (migrationRenames.size > 0) {
        console.log('[AIOrchestrator] migraciones colocadas en su sitio real:',
          [...migrationRenames].map(([from, to]) => `${from} -> ${to}`).join(', '));
      }

      // Notify StudioEngine about each modified file. `persistedPaths` son los
      // paths REALMENTE escritos (post-renombrado): es lo que ve el usuario, lo
      // que viaja a modified_files y lo que MigrationRunner tendrá que leer de
      // forge_files, así que a partir de aquí diffPaths ya no es la lista de lo
      // persistido.
      // C-D' — un rename cuyo ORIGEN ya existía en el proyecto es una
      // RECUPERACIÓN, y una recuperación tiene dos mitades: escribir el destino
      // y VACIAR el origen. Sin la segunda, forge_files se queda con las dos
      // filas —la nueva y la vieja con su contenido antiguo— y el proyecto
      // acaba con la migración duplicada, que es justo el fallo que el
      // renombrado existía para evitar. `files` es el mapa PRE-intent, así que
      // `files.has(path)` es exactamente "esta fila ya estaba en forge_files".
      const persistedPaths: string[] = [];
      const vacatedPaths: string[] = [];
      for (const path of migrationInputPaths) {
        // C-D'' — DE DÓNDE SALE EL CONTENIDO DE UN HUÉRFANO BARRIDO.
        //
        // Hoy `finalFiles` es el mapa COMPLETO del proyecto: el Verifier
        // arranca de `new Map(originalFiles)` y cada reparación devuelve otra
        // copia entera, así que un huérfano que el modelo no tocó sigue ahí con
        // su contenido original —que es exactamente por qué no entró a
        // `diffPaths`—. Para un path barrido, entonces, los dos mapas dicen lo
        // mismo, y `files` es la caída explícita por si esa propiedad del
        // Verifier deja de cumplirse: un huérfano se escribe con el contenido
        // que tiene, venga del mapa que venga, y nunca con `undefined`.
        //
        // Para todo lo demás `finalFiles` manda —incluido el huérfano que el
        // modelo SÍ reescribió, que entra una sola vez (por `diffPaths`) y con
        // el contenido nuevo, no con el viejo.
        const content = finalFiles.get(path) ?? files.get(path)!;
        const target = migrationRenames.get(path) ?? path;
        this.notifyFileUpdate(target, content);
        persistedPaths.push(target);
        if (target !== path && files.has(path)) vacatedPaths.push(path);
      }
      // Los pares (viejo → nuevo) que de verdad recuperaron un archivo que ya
      // vivía fuera de sitio. Alimenta el aviso al usuario: antes se le pedía
      // recrear la migración a mano, ahora se le dice dónde quedó.
      const recoveredMigrations = vacatedPaths.map(
        (from): [string, string] => [from, migrationRenames.get(from)!]
      );
      if (recoveredMigrations.length > 0) {
        console.log('[AIOrchestrator] migraciones preexistentes recuperadas:',
          recoveredMigrations.map(([from, to]) => `${from} -> ${to}`).join(', '));
      }

      // ----------------------------------------------------------------
      // BLOQUE 1 (cirugía G-2) — GUARD DE POLÍTICAS RLS PELIGROSAS.
      //
      // El agujero medido en vivo: un Architect puede generar, en el mismo
      // lote, una Edge Function con service-role para las mutaciones
      // privilegiadas Y una migración que abre INSERT/UPDATE públicos sobre
      // la misma tabla con columna de rol. La función queda decorativa —
      // cualquiera con la consola del navegador se la salta con un UPDATE
      // directo. Va AQUÍ: el SQL ya está persistido (el loop de arriba ya
      // corrió notifyFileUpdate), así que la reacción no es un reintento al
      // Architect —tocaría deshacer escrituras, otra cirugía— sino una
      // reescritura determinista del archivo YA escrito, ANTES de que
      // `memoryFiles` tome su fotografía y ANTES de que la migración se
      // ofrezca al usuario con el botón de aprobación. No se gatea por
      // `intent.type`, misma doctrina que C-D: la etiqueta la produce un LLM,
      // y un guard de seguridad no puede depender de que el clasificador
      // haya acertado.
      //
      // BLOQUE 1-TER — una SEGUNDA condición, independiente: una tabla de rol
      // puede llegar sin `ENABLE ROW LEVEL SECURITY` y CERO políticas —
      // ningún `CREATE POLICY` que inspeccionar, pero un agujero mayor
      // (select/insert/update/delete públicos, sin restricción alguna). Por
      // eso `addMissingRls` corre ANTES que `removeDangerousPolicies`: su
      // ancla (`insertAt`) se calculó contra el SQL tal como lo evaluó
      // `evaluateRlsPolicies`, y `removeDangerousPolicies` localiza sus
      // sentencias por búsqueda de texto sobre el resultado —así que
      // insertar primero nunca invalida lo que la eliminación busca después,
      // y al revés sí invalidaría las anclas por índice.
      //
      // G-3 — DOS CLAVES DISTINTAS: ORIGEN PARA LEER, DESTINO PARA REPORTAR.
      //
      // `persistedPaths` son los nombres DESPUÉS del renombrado — el loop de
      // la línea ~1969 empuja `target`, no `path`. Pero `finalFiles`/`files`
      // —el Verifier nunca supo del renombrado— siguen indexados por el
      // nombre de ANTES. Buscar el SQL por `persistedPaths` es preguntar a
      // esos mapas por una clave que nunca tuvieron: cuando hubo renombrado,
      // `finalFiles.get(target) ?? files.get(target)` da `undefined`, el
      // guard evalúa un lote de `sql: undefined` y no encuentra nada que
      // inspeccionar — ni política pública, ni tabla sin RLS. Medido en
      // vivo: 3 corridas con renombrado sin marca RLS en el log, 1 sin
      // renombrado con la marca puesta. `rlsPolicyGuard.d.ts` tipa
      // `sql: unknown`, así que tsc no lo señala.
      //
      // Mismo patrón que ya resuelve `memoryFiles` más abajo (líneas
      // ~2098-2101): el CONTENIDO se lee con la clave ORIGEN
      // (`migrationInputPaths` + `finalFiles`/`files`, la misma caída de
      // siempre), y lo que se le ENSEÑA al resto del sistema —el `path` de
      // cada `RlsFinding`, lo que se notifica, lo que se le nombra al
      // usuario en el aviso y en el log— es la clave DESTINO
      // (`migrationRenames.get(source) ?? source`), porque es el nombre que
      // el usuario ve en el explorador y en el botón de aprobación. Un
      // guard de seguridad que reporta el nombre viejo de un archivo que ya
      // no existe con ese nombre no ayuda a nadie a encontrarlo.
      // ----------------------------------------------------------------
      const rlsSourceByTarget = new Map<string, string>();
      for (const source of migrationInputPaths) {
        const target = migrationRenames.get(source) ?? source;
        if (!isMigrationPath(target)) continue;
        rlsSourceByTarget.set(target, source);
      }
      // 2026-10-21: dependencias en orden, sin IA (migrationOrder.js). Caso real (Pilates Brisa): una política usaba una función que
      // se creaba DESPUÉS y Postgres rechazó la migración entera. Sólo se mueve lo imprescindible; las migraciones de Wyrd no entran.
      // shortcut: sólo las migraciones de ESTE pedido forman la secuencia (las propuestas antes y aún sin aplicar no se reescriben).
      const orderWarnings: string[] = [];
      {
        const sequence = () => [...rlsSourceByTarget].filter(([target]) => !isWyrdMigration(target)).sort(([a], [b]) => a.localeCompare(b))
          .map(([target, source]) => ({ target, source, sql: finalFiles.get(source) ?? files.get(source) }))
          .filter((m): m is { target: string; source: string; sql: string } => typeof m.sql === 'string');
        const run = () => {
          const seq = sequence();
          const r = reorderMigrations(seq.map((m) => ({ path: m.target, sql: m.sql })));
          for (const out of r.migrations) {
            const m = seq.find((x) => x.target === out.path)!;
            if (out.sql !== m.sql) { finalFiles.set(m.source, out.sql); this.notifyFileUpdate(m.target, out.sql); }
          }
          return { r, seq };
        };
        let { r, seq } = run();
        if (r.moved.length > 0) console.log('[Migraciones] orden de dependencias corregido sin IA:', r.moved.map((m) => `${m.statement} (${m.from.split('/').pop()} → ${m.to.split('/').pop()})`).join(' | '));
        if (r.cycles.length > 0) {
          // Un ciclo (A necesita B y B necesita A) no se adivina: una reparación con IA y se vuelve a ordenar una vez.
          console.warn('[Migraciones] dependencias en ciclo → reparando:', r.cycles.map((c) => c[0]).join(' | '));
          this.emitPhase('polishing');
          for (const m of seq) {
            if (!r.cycles.some((c) => m.sql.includes(c[0].slice(0, 40)))) continue;
            const fixed = await Verifier.repairPublicFunctions(m.sql, [{ kind: 'migration-cycle', fn: r.cycles[0][0] }], signal, designContext, blueprint);
            if (fixed !== null && fixed !== m.sql) { finalFiles.set(m.source, fixed); this.notifyFileUpdate(m.target, fixed); }
          }
          ({ r, seq } = run());
          if (r.cycles.length > 0) orderWarnings.push(tr('orch.migrationCycle'));
        }
      }
      // G-6 — nombrado y compartido con el guard de código de cliente
      // (clientCodeGuard): Comprobación 2 necesita el MISMO lote de
      // migraciones que ya arma este guard, para no reimplementar "qué
      // tabla trae columna de rol" — reutiliza tablesWithRoleColumnInSql,
      // la misma fuente de verdad que ya usa evaluateRlsPolicies. Cambio
      // puramente de nombrado: el array es idéntico al que se construía
      // aquí antes de G-6.
      const migrationsForGuards = [...rlsSourceByTarget].map(([target, source]) => ({
        path: target,
        sql: finalFiles.get(source) ?? files.get(source),
      }));
      const rlsVerdict = evaluateRlsPolicies(migrationsForGuards);
      const rlsFindingsByPath = new Map<string, typeof rlsVerdict.findings>();
      for (const finding of rlsVerdict.findings) {
        if (finding.reason !== 'public-write-policy' && finding.reason !== 'missing-rls' &&
          finding.reason !== 'client-write-policy') continue;
        const list = rlsFindingsByPath.get(finding.path) ?? [];
        list.push(finding);
        rlsFindingsByPath.set(finding.path, list);
      }
      for (const [target, pathFindings] of rlsFindingsByPath) {
        const source = rlsSourceByTarget.get(target) ?? target;
        const original = finalFiles.get(source) ?? files.get(source)!;
        const withRlsEnabled = addMissingRls(original, pathFindings);
        const cleaned = removeDangerousPolicies(withRlsEnabled, pathFindings);
        if (cleaned === original) continue;
        finalFiles.set(source, cleaned);
        this.notifyFileUpdate(target, cleaned);
        const missingRls = pathFindings.filter((f) => f.reason === 'missing-rls');
        const dangerousPolicies = pathFindings.filter((f) => f.reason === 'public-write-policy' || f.reason === 'client-write-policy');
        if (missingRls.length > 0) {
          console.warn(
            '[AIOrchestrator] RLS habilitada de oficio en', target, ':',
            missingRls.map((f) => f.table).join(', ')
          );
        }
        if (dangerousPolicies.length > 0) {
          console.warn(
            '[AIOrchestrator] política RLS peligrosa eliminada de', target, ':',
            dangerousPolicies.map((f) => `${f.table}:${f.policy}`).join(', ')
          );
        }
      }
      // S5 (2026-10-01): una tabla con datos personales nunca queda legible
      // para cualquiera, diga lo que diga la IA (piiPublicGuard.js). Las
      // columnas se conocen por TODAS las migraciones del proyecto, no sólo
      // por la nueva (una migración que re-abría una tabla ya creada pasaba).
      const knownPii = piiTablesInProject(files, isMigrationPath);
      const piiWarnings: string[] = [];
      const strippedTables: string[] = [];
      // Políticas que llaman a has_role()/cliente_de() sin que ningún SQL del
      // proyecto las defina (Pan de Casa: la migración habría fallado).
      {
        const allSql = [...files].filter(([p]) => isMigrationPath(p)).map(([, sql]) => sql)
          .concat([...rlsSourceByTarget.values()].map((src) => finalFiles.get(src) ?? files.get(src) ?? ''));
        for (const [target, source] of rlsSourceByTarget) {
          const current = finalFiles.get(source) ?? files.get(source);
          if (typeof current !== 'string') continue;
          const fixed = dropPoliciesWithUndefinedRoleFns(current, allSql);
          if (fixed.removed.length === 0) continue;
          finalFiles.set(source, fixed.sql);
          this.notifyFileUpdate(target, fixed.sql);
          console.warn(`[Infra] política quitada (usa una función de roles que el proyecto no tiene) en ${target}: ${fixed.removed.join(', ')}`);
        }
      }
      for (const [target, source] of rlsSourceByTarget) {
        const current = finalFiles.get(source) ?? files.get(source);
        if (typeof current !== 'string') continue;
        const guarded = stripPiiPublicRead(current, knownPii);
        if (guarded.tables.length === 0) continue;
        finalFiles.set(source, guarded.sql);
        this.notifyFileUpdate(target, guarded.sql);
        console.warn('[AIOrchestrator] lectura pública quitada (datos personales) en', target, ':', guarded.tables.join(', '));
        for (const d of guarded.details) {
          piiWarnings.push(tr('orch.piiPublicRemoved', { table: d.table, columns: d.columns.join(', ') }));
          if (!strippedTables.includes(d.table)) strippedTables.push(d.table);
        }
      }
      // Guardia de COHERENCIA (2026-10-05, check de Samuel): si el código de
      // este turno lee DIRECTO una tabla a la que se le acaba de quitar la
      // lectura abierta, se escribió contando con esa política y quedaría roto
      // (el panel de admin vacío). Se descartan TODOS los cambios de src/ del
      // turno — no uno solo, para no dejar páginas a medias — y se avisa.
      if (strippedTables.length > 0) {
        const changedSrc = persistedPaths.filter((p) => p.startsWith('src/'));
        const readers = codeReadingTables(
          changedSrc.map((p) => ({ path: p, content: finalFiles.get(p) ?? '' })),
          strippedTables
        );
        if (readers.length > 0) {
          for (const p of changedSrc) {
            const before = files.get(p);
            if (typeof before === 'string') {
              finalFiles.set(p, before);
              this.notifyFileUpdate(p, before);
            } else {
              finalFiles.delete(p);
              this.notifyFileDelete(p);
            }
            persistedPaths.splice(persistedPaths.indexOf(p), 1);
          }
          console.warn('[AIOrchestrator] coherencia: descartados los cambios de código del turno (leían', strippedTables.join(', '), 'directo):', readers);
          piiWarnings.push(tr('orch.piiCodeReverted', {
            files: changedSrc.map((p) => p.split('/').pop()).join(', '),
          }));
        }
      }
      // 2026-10-21: tablas que sólo usa el panel de admin → sólo el admin (rlsPolicyGuard.js).
      // Corre DESPUÉS de los otros guards, sobre el SQL ya corregido.
      const adminWarnings: string[] = [];
      {
        const projectSrc = new Map<string, string>([...files, ...finalFiles]);
        const hasRole = !!readModuleManifest(projectSrc, MODULE_MANIFEST_PATH)?.modules?.accounts;
        const current = [...rlsSourceByTarget].map(([target, source]) => ({
          path: target,
          sql: finalFiles.get(source) ?? files.get(source),
        }));
        const clientWrite = rlsVerdict.findings
          .filter((f) => f.reason === 'client-write-policy')
          .map((f) => ({ path: f.path, table: f.table }));
        const { findings: adminFindings } = evaluateAdminTables(current, projectSrc, { hasRole, clientWrite });
        const byPath = new Map<string, typeof adminFindings>();
        for (const f of adminFindings) byPath.set(f.path, [...(byPath.get(f.path) ?? []), f]);
        for (const [target, list] of byPath) {
          const source = rlsSourceByTarget.get(target) ?? target;
          const before = finalFiles.get(source) ?? files.get(source);
          if (typeof before !== 'string') continue;
          const after = fixAdminTables(before, list);
          if (after === before) continue;
          finalFiles.set(source, after);
          this.notifyFileUpdate(target, after);
          console.warn('[AIOrchestrator] tabla del panel de admin: política abierta cambiada por sólo-admin en', target, ':',
            list.map((f) => f.table).join(', '));
        }
        adminWarnings.push(...adminTableWarnings(adminFindings, getForgeLang()));
      }
      // 2026-10-21 (roles genéricos, A5): los roles los escribe sólo Wyrd. De las migraciones de la IA se quita lo que escribe
      // en roles / user_roles, y la política que usa has_role con un rol que no existe se quita (nunca deja pasar a nadie).
      const roleWarnings: string[] = [];
      {
        const allSql = [...files].filter(([p]) => isMigrationPath(p)).map(([, sql]) => sql)
          .concat([...rlsSourceByTarget.values()].map((src) => finalFiles.get(src) ?? files.get(src) ?? ''));
        const known = knownRoles(allSql);
        for (const [target, source] of rlsSourceByTarget) {
          if (isWyrdMigration(target)) continue;
          const original = finalFiles.get(source) ?? files.get(source);
          if (typeof original !== 'string') continue;
          const stripped = stripRoleTableWrites(original);
          let current = stripped.sql;
          if (stripped.removed.length > 0) {
            console.warn('[AIOrchestrator] la migración escribía en roles/user_roles: quitado en', target, ':', stripped.removed.join(' | '));
            roleWarnings.push(tr('orch.roleWritesRemoved', { file: target }));
          }
          const unknown = evaluateUnknownRoles([{ path: target, sql: current }], known).findings;
          if (unknown.length > 0) {
            current = fixUnknownRoles(current, unknown);
            console.warn('[AIOrchestrator] política con un rol que no existe: quitada en', target, ':', unknown.map((f) => `${f.table}:${f.role}`).join(', '));
            roleWarnings.push(...unknownRoleWarnings(unknown, getForgeLang()));
          }
          if (current !== original) { finalFiles.set(source, current); this.notifyFileUpdate(target, current); }
        }
      }
      if (this.clientRoleNotes.ask.length > 0) roleWarnings.push(tr('orch.clientRoleAsk', { tables: this.clientRoleNotes.ask.join(', ') }));
      if (this.clientRoleNotes.writes.length > 0) roleWarnings.push(tr('orch.clientRoleWrites', { tables: this.clientRoleNotes.writes.join(', ') }));
      // 2026-10-21 (entrega 3 del cierre de B): tablas del panel de CLIENTE = filas propias (rlsPolicyGuard.js).
      // Lo abierto a cualquier usuario con sesión se quita (queda el admin) y una reparación con IA agrega la política
      // de filas propias, porque el guard no inventa la columna dueña. Después se revisa una vez: si abrió algo, se vuelve a quitar.
      const clientWarnings: string[] = [];
      {
        const projectSrc = new Map<string, string>([...files, ...finalFiles]);
        const hasRole = !!readModuleManifest(projectSrc, MODULE_MANIFEST_PATH)?.modules?.accounts;
        const batchOf = () => [...rlsSourceByTarget].flatMap(([target, source]) => {
          const sql = finalFiles.get(source) ?? files.get(source);
          return typeof sql === 'string' ? [{ path: target, source, sql }] : [];
        });
        const wyrdCovered = new Set<string>();
        for (const [p, sql] of new Map<string, string>([...files, ...finalFiles])) {
          if (!isWyrdRolesMigration(p) || typeof sql !== 'string') continue;
          for (const m of sql.matchAll(/policyname = 'wyrd_cliente_(.+?)_(?:leer|escribir|borrar)_(?:propias|todas)/g)) wyrdCovered.add(m[1]);
        }
        const closeOpen = () => {
          const { findings } = evaluateClientTables(batchOf().map(({ path, sql }) => ({ path, sql })), projectSrc, { hasRole });
          for (const b of batchOf()) {
            const mine = findings.filter((f) => f.path === b.path);
            const after = fixAdminTables(b.sql, mine);
            if (after === b.sql) continue;
            finalFiles.set(b.source, after);
            this.notifyFileUpdate(b.path, after);
            console.warn('[AIOrchestrator] tabla del panel de cliente: política abierta quitada en', b.path, ':', mine.map((f) => f.table).join(', '));
          }
          return findings;
        };
        const findings = closeOpen();
        const ownMissing: string[] = [];
        // La base real: una tabla que YA tiene su política de filas propias no necesita otra reparación (null = no se sabe).
        const needsOwn = findings.some((f) => f.needsOwnPolicy);
        const liveOwned = new Set((needsOwn && projectId ? await platformService.ownRowTables(projectId) : null) ?? []);
        for (const b of batchOf()) {
          const tables = [...new Set(findings.filter((f) => f.path === b.path && f.needsOwnPolicy).map((f) => f.table))]
            .filter((t) => !liveOwned.has(t.toLowerCase()) && !wyrdCovered.has(t.toLowerCase()));
          if (tables.length === 0) continue;
          console.warn('[AIOrchestrator] panel de cliente: falta la política de filas propias de', tables.join(', '), '→ reparando');
          this.emitPhase('polishing');
          const fixed = await Verifier.repairPublicFunctions(
            b.sql, tables.map((t) => ({ kind: 'client-table-own', fn: t })), signal, designContext, blueprint,
          );
          if (fixed !== null && fixed !== b.sql) { finalFiles.set(b.source, fixed); this.notifyFileUpdate(b.path, fixed); }
        }
        closeOpen(); // si la IA volvió a abrir algo, se cierra otra vez
        const schemas = schemasOf(new Map<string, string>([...files, ...finalFiles]), batchOf().map(({ path, sql }) => ({ path, sql })));
        for (const b of batchOf()) {
          for (const f of findings.filter((x) => x.path === b.path && x.needsOwnPolicy)) {
            if (liveOwned.has(f.table.toLowerCase()) || wyrdCovered.has(f.table.toLowerCase())) continue;
            if (!hasOwnRowsPolicy(b.sql, f.table, schemas) && !ownMissing.includes(f.table)) ownMissing.push(f.table);
          }
        }
        clientWarnings.push(...clientTableWarnings(findings, getForgeLang(), ownMissing));
      }
      // 2026-10-21: funciones que un visitante puede ejecutar (publicFunctionGuard.js). Lo grave NUNCA llega a la base:
      // reparación automática con IA antes de proponer (el lote sigue retenido) y, si no basta, respaldo A (se quita la
      // función y el chat lo dice). Marca [FUNC_GUARD:repaired|fallback] en forge_intent_log.
      const functionWarnings: string[] = [];
      let funcGuardMark = '';
      {
        const moduleFns = moduleFunctionFingerprints(MODULES.flatMap((m) => m.sql.map((s) => s.content)));
        const allSql = [...files].filter(([p]) => isMigrationPath(p)).map(([, sql]) => sql)
          .concat([...rlsSourceByTarget.values()].map((src) => finalFiles.get(src) ?? files.get(src) ?? ''));
        const anonInsertTables = new Set(allSql.flatMap((sql) => [...anonInsertTablesInSql(sql)]));
        const marks = new Set<string>();
        for (const [target, source] of rlsSourceByTarget) {
          const original = finalFiles.get(source) ?? files.get(source);
          if (typeof original !== 'string') continue;
          const result = await guardFunctionsInMigration(original, {
            evaluate: (sql) => evaluatePublicFunctions(functionsInSql(sql, target), { anonInsertTables, grantsSql: sql, moduleFns }),
            repair: (sql, findings) => {
              console.warn('[AIOrchestrator] función pública GRAVE en', target, ':', findings.map((f) => `${f.kind}:${f.fn}`).join(', '), '→ reparando');
              this.emitPhase('polishing');
              return Verifier.repairPublicFunctions(sql, findings, signal, designContext, blueprint);
            },
          });
          if (result.sql !== original) { finalFiles.set(source, result.sql); this.notifyFileUpdate(target, result.sql); }
          if (result.outcome === 'clean') continue;
          console.warn('[AIOrchestrator] función pública en', target, ':', result.outcome, [...result.fixed, ...result.removed].join(', '));
          if (result.outcome === 'repaired' || result.outcome === 'fallback') marks.add(result.outcome);
          if (result.outcome === 'fallback') functionWarnings.push(tr('orch.funcGuardFallback', { functions: result.removed.join(', ') || target }));
          // Lo «blando» (la función exige una ficha y no la crea) no se quita: se avisa.
          if (result.soft.length > 0) functionWarnings.push(tr('orch.funcNoFicha', { functions: result.soft.join(', ') }));
        }
        funcGuardMark = marks.has('fallback') ? ' [FUNC_GUARD:fallback]' : marks.has('repaired') ? ' [FUNC_GUARD:repaired]' : '';
      }
      // 2026-10-21 (B-2): una política de INSERT abierta a visitantes fija lo que el visitante no debe elegir
      // (statusPin.js; por columna, nunca por nombre). El estatus sin default se repara con IA ANTES de fijar.
      const statusWarnings: string[] = [];
      let statusPinMark = '';
      {
        const batchOf = () => [...rlsSourceByTarget].flatMap(([target, source]) => {
          const sql = finalFiles.get(source) ?? files.get(source);
          return typeof sql === 'string' ? [{ path: target, source, sql }] : [];
        });
        const evaluate = () => evaluateStatusPins(
          new Map<string, string>([...files, ...finalFiles]), batchOf().map(({ path, sql }) => ({ path, sql })),
        );
        let verdict = evaluate();
        for (const b of batchOf()) {
          const mine = verdict.noDefault.filter((n) => n.path === b.path);
          if (mine.length === 0) continue;
          console.warn('[AIOrchestrator] estatus sin default en una tabla abierta a visitantes:', mine.map((n) => `${n.table}.${n.column}`).join(', '), '→ reparando');
          this.emitPhase('polishing');
          const fixed = await Verifier.repairPublicFunctions(
            b.sql, mine.map((n) => ({ kind: 'status-no-default', fn: `${n.table}.${n.column}` })), signal, designContext, blueprint,
          );
          if (fixed !== null && fixed !== b.sql) { finalFiles.set(b.source, fixed); this.notifyFileUpdate(b.path, fixed); }
        }
        verdict = evaluate();
        let pinned = 0;
        for (const b of batchOf()) {
          const after = applyStatusPins(b.sql, verdict.pins.filter((p) => p.path === b.path));
          if (after === b.sql) continue;
          finalFiles.set(b.source, after);
          this.notifyFileUpdate(b.path, after);
          pinned += verdict.pins.filter((p) => p.path === b.path).length;
          console.warn('[AIOrchestrator] política de INSERT abierta: valores fijados en', b.path, ':',
            verdict.pins.filter((p) => p.path === b.path).map((p) => `${p.table}.${p.column}=${p.literal}`).join(', '));
        }
        if (pinned > 0) statusPinMark = ` [STATUS_PIN:${pinned}]`;
        if (verdict.noDefault.length > 0) {
          statusWarnings.push(tr('orch.statusNoDefault', { columns: verdict.noDefault.map((n) => `${n.table}.${n.column}`).join(', ') }));
        }
      }
      const rlsPolicyBlockedMark = rlsPolicyBlockedTelemetry(rlsVerdict.findings) +
        clientWritePolicyTelemetry(rlsVerdict.findings);
      const rlsEnabledMark = rlsEnabledTelemetry(rlsVerdict.findings);
      // G-3, PIEZA 2 — la alarma 'unparseable' ya no cae en el `continue` de
      // arriba sin dejar rastro: la corrida SIGUE igual (decisión ya
      // tomada, no se retira el botón de aprobación), pero ahora queda
      // marcada en el log y avisada en el chat.
      const rlsUnreadableMark = rlsUnreadableTelemetry(rlsVerdict.findings);
      const rlsWarnings = [...rlsPolicyWarnings(rlsVerdict.findings, getForgeLang()), ...piiWarnings, ...adminWarnings, ...functionWarnings, ...statusWarnings, ...clientWarnings, ...roleWarnings, ...orderWarnings];

      // ----------------------------------------------------------------
      // G-6 — clientCodeGuard: el Verifier compila y repara, nunca inspecciona
      // el CONTENIDO por reglas de seguridad. Las dos comprobaciones son
      // independientes de RLS y se enganchan aquí, con el lote de migraciones
      // que ya armó `migrationsForGuards`: Comprobación 1 (credencial de
      // tercero pegada a mano) corre sobre TODO el código de cliente que este
      // intent tocó; Comprobación 2 (escritura de cliente a una tabla de rol)
      // sólo puede disparar sobre las tablas que ESTE MISMO lote acaba de
      // marcar como de rol — sin memoria de intents anteriores, límite
      // aceptado y documentado en la cabecera de clientCodeGuard.js. Detect +
      // avisa, nunca reescribe: no hay transformación segura para "mueve esto
      // a una función de servidor".
      // ----------------------------------------------------------------
      const clientRoleTables = new Set<string>();
      for (const { sql } of migrationsForGuards) {
        if (typeof sql !== 'string') continue;
        for (const table of tablesWithRoleColumnInSql(sql)) clientRoleTables.add(table);
      }
      const clientFilesForGuard = diffPaths
        .filter((p) => this.isSelectableSrcFile(p))
        .map((p) => ({ path: p, content: finalFiles.get(p) ?? files.get(p) }));
      const clientCodeVerdict = evaluateClientCode(clientFilesForGuard, clientRoleTables);
      const clientSecretMark = clientSecretTelemetry(clientCodeVerdict.findings);
      const clientRoleWriteMark = clientRoleWriteTelemetry(clientCodeVerdict.findings);
      const clientCodeWarningsList = clientCodeWarnings(clientCodeVerdict.findings, getForgeLang());

      // ----------------------------------------------------------------
      // BLOQUE 1 (A+B) — el pipeline principal (Architect → Implementer →
      // Verifier) no tenía NINGÚN gancho de deploy: una Edge Function
      // generada aquí se escribía en forge_files y ahí moría, nunca llegaba a
      // existir en ninguna Supabase real. Va AQUÍ, después de que el loop de
      // arriba ya confirmó cada path en `persistedPaths` como escrito — nunca
      // antes: no se despliega código que no llegó a persistir.
      //
      // B-5 — automático, sin aprobación humana: un deploy de función es
      // idempotente (mismo slug sobreescribe), a diferencia del DDL, donde un
      // DROP destruye datos irrecuperables y por eso existe el gate humano de
      // [DDL_PROPOSED:...] + botón.
      //
      // BOMBA LATENTE: `contentOf` (abajo) resuelve por `finalFiles.get(p) ??
      // files.get(p)` con `p` YA renombrado (viene de `persistedPaths`, post
      // migrationRenames). Hoy es inocuo porque sólo se renombran `.sql`
      // (migrationRenames sólo tiene entradas de migraciones) y una Edge
      // Function nunca pasa por ahí, así que su `p` es siempre la clave
      // original bajo la que vive en `finalFiles`/`files`. Si algún día se
      // renombran también Edge Functions (mismo patrón que las migraciones,
      // por colisión de slug o de directorio), `contentOf(p)` con el nombre
      // NUEVO devolverá `undefined` — el mapa sigue indexado por el nombre
      // VIEJO — y el `if (code == null) continue` de deployGeneratedFunctions
      // (línea ~1024) saltará esa función EN SILENCIO: no despliega
      // `undefined`, pero tampoco avisa, ni la cuenta como fallo. La
      // reparación sería resolver `contentOf` por `migrationRenames` (o el
      // mapa de renombrados que corresponda) igual que ya hace `memoryFiles`
      // más abajo (~2137-2141): leer con la clave de ORIGEN, reportar con la
      // de DESTINO.
      // ----------------------------------------------------------------
      const databaseResult = await databaseJob;
      const databaseWarning = databaseResult && !databaseResult.ok
        ? tr('orch.db.failed', { reason: databaseResult.reason })
        : undefined;
      const { failed: functionDeployFailures } = await this.deployGeneratedFunctions(
        persistedPaths,
        (p) => finalFiles.get(p) ?? files.get(p),
        projectId
      );
      const functionDeployFailedMark = this.functionDeployFailedTelemetry(functionDeployFailures);
      const functionDeployWarning = this.functionDeployFailureWarning(functionDeployFailures);

      // ----------------------------------------------------------------
      // EL MAPA QUE VE LA MEMORIA ES EL DE DESPUÉS DEL RENOMBRADO.
      //
      // `finalFiles` sale del Verifier, que nunca supo del renombrado: sus
      // claves son las de ANTES de normalizar. `ProjectMemoryService`
      // recalcula `database_schema` recorriendo ESE mapa y filtrando por
      // `supabase/migrations/`, así que una migración recolocada entraba en la
      // memoria por su path VIEJO —el que no empieza por el prefijo— y
      // desaparecía del schema. El archivo quedaba escrito y aprobable en
      // forge_files y a la vez INVISIBLE para el contexto que vuelve al
      // modelo: el mismo silencio que la normalización vino a matar,
      // sobreviviendo un paso más abajo, en el único consumidor que leía el
      // mapa en crudo en vez de `persistedPaths`.
      //
      // La normalización SÍ produce el mapa viejo→nuevo (`migrationRenames`);
      // lo que faltaba era consumirlo aquí. El contenido se resuelve con la
      // MISMA caída que la persistencia (`finalFiles` manda, `files` es el
      // respaldo del huérfano barrido), así que memoria y forge_files no
      // pueden divergir.
      //
      // El origen se VACÍA, y en dos pasadas: dejarlo contaría dos veces la
      // misma migración en el schema cuando el renombrado ocurre DENTRO del
      // prefijo —viejo y nuevo empiezan igual, los dos pasan el filtro— y
      // dejaría en la memoria un path que en el proyecto ya no existe. Los
      // borrados van después de todas las escrituras porque un destino de este
      // lote podría, en el límite, coincidir con el origen de otro.
      // ----------------------------------------------------------------
      const memoryFiles = new Map(finalFiles);
      for (const [from, to] of migrationRenames) {
        memoryFiles.set(to, finalFiles.get(from) ?? files.get(from)!);
      }
      for (const from of migrationRenames.keys()) memoryFiles.delete(from);

      // ----------------------------------------------------------------
      // PIEZA A — gate de propuesta. CUALQUIER intent que dejó al menos una
      // migración escrita NO ha tocado la base de datos: la generación jamás
      // ejecuta DDL. Antes, sólo un 'database_change' calculaba esta marca —
      // pero la etiqueta la produce un LLM, y un modify_existing o
      // new_feature cuyo plan también escribe bajo supabase/migrations/
      // cerraba en 'success' con el archivo persistido y nada distinguía "la
      // tabla existe" de "hay un .sql esperando a que alguien lo apruebe".
      // El log quedaba mudo mientras el CHAT sí mostraba el botón de
      // aprobación (ddlProposedMark en ChatInterface.tsx / StudioEngine.tsx,
      // calculado sobre result.modifiedFiles sin este gate) — el gate no
      // evitaba falsos positivos, sólo apagaba verdaderos.
      // Ahora el log calcula exactamente lo mismo, con la misma lista
      // (persistedPaths filtrados por isMigrationPath), que la marca del chat.
      // Mismo mecanismo que restoredMark / danglingMark: sufijo concatenado a
      // user_prompt, sin columnas nuevas ni valores de enum nuevos.
      // ----------------------------------------------------------------
      const ddlProposedMark = ddlProposedTelemetry(persistedPaths.filter(isMigrationPath));

      // ----------------------------------------------------------------
      // CIRUGÍA 2.2 — GUARDA DE LA NORMALIZACIÓN.
      //
      // RED DE SEGURIDAD INACTIVA (G-4). La premisa de arriba —"los
      // preexistentes no se mueven"— es FALSA desde C-D': resolveMigrationTargets
      // ahora recibe `normalizeDir: intent.type === 'database_change' ||
      // touchesMigrations(migrationInputPaths)`, un OR por contenido, y con
      // normalizeDir activo mueve TODO `.sql` fuera del prefijo, preexistentes
      // incluidos (ver 'un .sql PREEXISTENTE fuera de sitio SÍ se recupera' en
      // migrationDirNormalization.test.js). Con normalizeDir inactivo,
      // touchesMigrations dio false sobre migrationInputPaths, lo que significa
      // que ese lote no traía ningún `.sql` que colocar — misplacedMigrations
      // corre sobre un persistedPaths sin ningún candidato.
      // En ambas ramas `misplacedSql` sale vacío: esta guarda no puede disparar
      // HOY. Se deja en el código (y este comentario documenta por qué está
      // inerte, no por qué es innecesaria) porque deja de estarlo el día que:
      //   (a) algo empuje a `persistedPaths` un `.sql` fuera del bucle de
      //       migrationInputPaths (sin pasar por resolveMigrationTargets), o
      //   (b) resolveMigrationTargets deje de mover los preexistentes
      //       (revertir C-D', o acotar su OR sólo a los `.sql` nuevos).
      // Si eso ocurre, el archivo vuelve a ser invisible para el botón de
      // aprobación y para el contexto de schema, y esta guarda vuelve a tener
      // algo que reportar: deja rastro en el log y aviso en el chat.
      // ----------------------------------------------------------------
      const misplacedSql = intent.type === 'database_change'
        ? misplacedMigrations(persistedPaths)
        : [];
      const ddlMisplacedMark = misplacedSql.length > 0
        ? ` [DDL_MISPLACED:${misplacedSql.join(',')}]`
        : '';
      if (misplacedSql.length > 0) {
        console.warn(
          '[AIOrchestrator] .sql fuera de supabase/migrations/ (preexistente, no se mueve):',
          misplacedSql.join(', ')
        );
      }

      // ----------------------------------------------------------------
      // G-2 — HUÉRFANO DE CREACIÓN (telemetría, no reparación). Un componente
      // que este plan creó bajo src/components/ y que el proyecto final no
      // importa desde ningún sitio compila en verde, persiste, y no produce
      // error, warning ni marca: invisible en el preview (nadie lo monta) e
      // invisible en el log. La marca es lo único que lo hace contable.
      //
      // Va SÓLO aquí, en el cierre de éxito, y es una consecuencia del
      // contrato del Verifier, no una preferencia: en el camino de fallo
      // `verifyResult.files` es `originalFiles` —el mapa PRE-plan, sin los
      // archivos creados (Verifier.ts, los dos returns con success:false)— y
      // ese logIntent cierra con `modifiedFiles: []`. Medido allí, el criterio
      // "existe en el mapa final" no se cumpliría nunca y la marca sería
      // estructuralmente vacía. La marca significa, por tanto, "quedó un
      // huérfano PERSISTIDO en el proyecto".
      //
      // NO repara: no recablea, no avisa al usuario, no cambia el flujo.
      // Tampoco cubre la variante C (importado pero desactualizado) — ésa es
      // de G-1. Aquí sólo huérfanos de creación.
      // ----------------------------------------------------------------
      const createdOrphans = detectCreatedOrphans(steps, finalFiles);
      const orphanCreatedMark = orphanCreatedTelemetry(createdOrphans);
      if (createdOrphans.length > 0) {
        console.warn(
          '[AIOrchestrator] componente creado que nadie importa:',
          createdOrphans.join(', ')
        );
      }

      // Notify StudioEngine about each DELETED file. This needs its own bridge:
      // diffPaths is built by iterating finalFiles, which by definition can no
      // longer contain a path that was deleted — without this loop the plan's
      // delete steps die in memory and the file survives in forge_files.
      // Un path que el repair RECREÓ deja de ser un borrado: el plan lo borró de
      // más (otro archivo seguía importándolo) y la recreación ES la corrección
      // de ese plan. Sin este filtro el notifyFileDelete de abajo vuelve a
      // borrarlo en forge_files justo después de que notifyFileUpdate lo
      // escribiera, y el proyecto queda otra vez sin el archivo.
      // Un delete revertido lo es por las dos vías: `restoredPaths` (el verify
      // repuso el contenido EXACTO desde el mapa original, sin modelo) y
      // `recreatedPaths` (lo escribió el modelo). El descuento sobre los
      // borrados es idéntico en ambos casos — el archivo vuelve a estar en el
      // proyecto y no debe re-borrarse en forge_files.
      const recreatedByRepair = new Set([
        ...(verifyResult.recreatedPaths ?? []),
        ...(verifyResult.restoredPaths ?? []),
      ]);
      const revertedDeletes = deletedPaths.filter(p => recreatedByRepair.has(p));
      if (revertedDeletes.length > 0) {
        console.warn('[AIOrchestrator] delete revertido por el repair (el archivo seguía en uso):',
          revertedDeletes.join(', '));
      }
      const erasedPaths = deletedPaths.filter(p => files.has(p) && !recreatedByRepair.has(p));
      // C-D' — los orígenes vaciados por una recuperación salen de forge_files
      // por el MISMO puente que los borrados del plan, no por un mecanismo
      // propio: un path que deja de existir en el proyecto es un path que deja
      // de existir, venga de un delete step o de un rename. Entrar por aquí es
      // lo que les da el trato completo río abajo —notifyFileDelete, el
      // re-indexado de la memoria y modified_files— en vez de esquivarlo.
      // `erasedPaths` (deletes del plan, ausentes de finalFiles) y
      // `vacatedPaths` (orígenes de rename) siguen siendo disjuntos: un origen
      // vacío viene de `diffPaths` —y un delete que reaparece en finalFiles es
      // un delete revertido, ya descontado arriba— o de `sweptOrphans`, que
      // excluye `deletedPaths` justo para esto. El Set es cinturón, no lógica.
      const removedPaths = [...new Set([...erasedPaths, ...vacatedPaths])];
      for (const path of removedPaths) {
        this.notifyFileDelete(path);
      }

      // Deduct credits for main pipeline
      if (creditUserId) {
        await this.settleCredits(
          intent.type,
          verifyResult.tokensInput ?? 0,
          verifyResult.tokensOutput ?? 0,
          projectId
        );
      }

      // Update memory and record success
      if (projectId) {
        // Deleted paths go in too. Ya NO porque la lista los borre del registro
        // —updateAfterChange recomputa cada campo entero desde `memoryFiles` y
        // la lista no decide nada—, sino porque `memoryFiles` es el mapa
        // COMPLETO del proyecto YA sin ellos: un archivo borrado sale de la
        // memoria por ausencia, no por mención. La lista se sigue pasando como
        // anotación de intención (qué escribió y qué borró este intent).
        await ProjectMemoryService.updateAfterChange(projectId, [...persistedPaths, ...removedPaths], memoryFiles);
        await ProjectMemoryService.recordAction(projectId, {
          action: input.slice(0, 120),
          outcome: 'success',
        });
        // trackAICall va al final, no antes, de las dos escrituras de memoria
        // de arriba, y ahora SE LE HACE AWAIT. Antes era fire-and-forget: su
        // PATCH interno a forge_projects corría en una carrera de microtasks
        // contra los dos await secuenciales de encima, sin ninguna garantía de
        // orden ni de haber terminado cuando el pipeline devuelve. Casi
        // siempre resolvía después de ambos (P,P,PATCH) —lo que el test de las
        // 3 escrituras selló— pero un cambio de timing ajeno al pipeline
        // (versión de dependencia, engine) bastaba para voltear el resultado
        // de la carrera (P,PATCH,P) sin tocar una sola línea de este archivo.
        // trackAICall sigue sin poder tumbar el pipeline (su propio try/catch
        // absorbe cualquier fallo, "non-critical"), así que este await sólo
        // paga una vuelta de red más antes de responder al usuario, a cambio
        // de que el orden deje de ser una apuesta.
        await trackAICall(projectId);
        await this.logIntent({
          projectId,
          // PIEZA 3 — telemetría de fallo parcial: mismo patrón que
          // [CLARIFY_ASKED], sufijo en el prompt, sin tocar columnas ni enums.
          prompt: (hasPartial ? `${input} [PARTIAL:${partialOrders.join(',')}]` : input) +
            targetsMark + rejectedDeleteMark + restoredMark + danglingMark + ddlProposedMark + funcGuardMark + statusPinMark +
            ddlMisplacedMark + planUnreadableMark + infraUnrequestedMark + infraCite + planRepairedMark + truncatedMark + missingBuiltMark + orphanCreatedMark +
            functionDeployFailedMark + rlsPolicyBlockedMark + rlsEnabledMark + rlsUnreadableMark +
            clientSecretMark + clientRoleWriteMark + typeCheckMark + contractMark,
          intentType: intent.type,
          intentRisk: intent.risk,
          planSteps: steps,
          modifiedFiles: [...persistedPaths, ...removedPaths],
          affectedFiles: intent.affected_files,
          outcome: 'success',
          // PIEZA 4 — telemetría cableada: compiló, sin error.
          compileAttempts: verifyResult.attempts,
          errorMessage: null,
          durationMs: Date.now() - startTime,
          requiredPatternIds: intent.requiredPatternIds,
          domain: intent.domain,
          classifierDefault: intent.classifierDefault,
          needsServer: intent.needs_server,
        });
      }
      timer.mark('save');
      console.log('[Timing] plan lane:', timer.summary());

      this.lastModifiedFiles = persistedPaths;

      // ----------------------------------------------------------------
      // PIEZA 3 — fin del éxito falso. "No files needed changing" SÓLO es
      // honesto cuando no se persistió nada Y el proyecto compiló limpio a la
      // primera (attempts === 1). Si hubo reparaciones (diff no vacío) o
      // intentos extra, el mensaje debe reflejarlo.
      // ----------------------------------------------------------------
      // 2026-10-19 (Samuel): lo informativo va en el texto de la respuesta (`notices`); en la
      // tarjeta sólo lo que pide atención (`warnings`), con título de seguridad sólo si lo es.
      const notices: string[] = [];
      const warnings: string[] = [];
      if (extras.length > 0) {
        notices.push(tr('orch.alsoRepaired', { files: extras.join(', ') }));
      }
      if (auditedDeps.length > 0) {
        // No es una reparación: el código nuevo importa estos paquetes y sin
        // declararlos el zip exportado no instalaría. Decir "reparé un error
        // preexistente en package.json" describía la causa equivocada.
        notices.push(trn('orch.addedDeps', auditedDeps.length, { deps: auditedDeps.join(', ') }));
      }
      if (erasedPaths.length > 0) {
        notices.push(tr('orch.erased', { files: erasedPaths.join(', ') }));
      }
      if (revertedDeletes.length > 0) {
        notices.push(tr('orch.restoredDeletes', { files: revertedDeletes.join(', ') }));
      }
      if (diffPaths.length === 0 && verifyResult.attempts > 1) {
        // Caso raro: hubo reparación durante el verify pero el resultado neto no
        // difiere del original. No lo reportamos como éxito plano.
        notices.push(tr('orch.fixedDuringVerify'));
      }
      // C-D' — el aviso cambia de tiempo verbal. Antes esto sólo podía decir
      // "está fuera de sitio, pídeme que la vuelva a crear": la máquina veía el
      // archivo huérfano y le pasaba la reparación al usuario. Ahora la hace, y
      // lo que se reporta es dónde quedó — el path final es lo que el usuario
      // necesita para reconocerla en el explorador y en el botón de aprobación.
      if (recoveredMigrations.length > 0) {
        notices.push(tr('orch.movedMigrations', { moves: recoveredMigrations.map(([from, to]) => `${from} → ${to}`).join(', ') }));
      }
      // Lo que sobrevive a la recuperación ya no debería existir para un
      // database_change (todo .sql del lote acaba bajo el prefijo). Se queda
      // como checkpoint mecánico: si algún día vuelve a dispararse, es la señal
      // de que la normalización dejó de cubrir un caso, y decirlo sigue siendo
      // mejor que el silencio de antes.
      if (misplacedSql.length > 0) {
        notices.push(tr('orch.misplacedSql', { files: misplacedSql.join(', ') }));
      }
      // BLOQUE 1 (cirugía G-2) — el aviso NO es opcional: un guard que actúa
      // sin rastro visible es el mismo patrón de fallo que esta cirugía viene
      // a matar. `warning` es el campo que esta rama de éxito de verdad pinta
      // en el chat (ver rlsPolicyGuard.test.js, el test que ancla esto contra
      // la fuente).
      for (const rlsWarning of rlsWarnings) {
        warnings.push(rlsWarning);
      }
      // G-6 — mismo principio que el aviso de RLS: un guard que detecta sin
      // rastro visible en el chat es el mismo patrón de fallo que esa cirugía
      // vino a matar. clientCodeGuard nunca reescribe, así que el aviso es lo
      // único que deja constancia visible de lo que encontró.
      for (const clientCodeWarning of clientCodeWarningsList) {
        warnings.push(clientCodeWarning);
      }
      if (hasPartial) {
        const total = steps.length;
        const completedCount = total - partialSteps.length;
        const failedList = partialSteps.map(describeStep).join(', ');
        warnings.push(tr('orch.partial', { done: completedCount, total, failed: failedList }));
      }
      // PIEZA 4 del deploy — "se escribió" y "se desplegó" son dos verdades
      // independientes, y un deploy fallido no revierte los archivos escritos.
      if (databaseWarning) warnings.push(databaseWarning);
      if (functionDeployWarning) {
        warnings.push(functionDeployWarning);
      }
      if (contractLeft > 0) warnings.push(tr('orch.contractLeft'));
      if (this.unusedAssets.length > 0) {
        warnings.push(tr(this.unusedAssets.length === 1 ? 'orch.assetUnusedOne' : 'orch.assetUnused', { list: this.unusedAssets.join(', ') }));
      }
      if (this.checksLeft.length > 0) {
        const list = this.checksLeft.map((r) => tr(`orch.check.${r}` as 'orch.check.duplicado')).filter((v, i, a) => a.indexOf(v) === i);
        warnings.push(tr(list.length === 1 ? 'orch.checksLeftOne' : 'orch.checksLeft', { n: list.length, list: list.join('; ') }));
      }
      if (formFiles.length > 0) warnings.push(tr('orch.publicFormRisk', { files: formFiles.join(', ') }));

      return {
        modifiedFiles: persistedPaths,
        // Lo que este turno borró: el chat lo necesita para no seguir ofreciendo
        // una migración cuyo archivo ya no existe (2026-10-01).
        removedFiles: removedPaths,
        steps,
        outcome: 'success',
        warning: warnings.length > 0 ? warnings.join(' ') : undefined,
        warningKind: rlsWarnings.length > 0 || clientCodeWarningsList.length > 0 ? 'security' : 'attention',
        ...(notices.length > 0 ? { notice: notices.join(' ') } : {}),
        // Botón "Arreglarlo" de la tarjeta de seguridad (2026-10-12). Si faltan
        // pasos, primero se completan; el guard vuelve a correr y lo ofrece.
        // 2026-10-13: también el arreglo de la migración (escritura de cliente).
        suggestedAction: suggestedAction ?? ([
          clientCodeFixPrompt(clientCodeVerdict.findings, getForgeLang()),
          rlsFixPrompt(rlsVerdict.findings, getForgeLang()),
        ].filter(Boolean).join('\n\n') || undefined),
        typeErrors: verifyResult.typeErrors ?? [],
        typeCheck: verifyResult.typeCheck,
        offer: infraAsked ?? infraOffer({ holdDatabase, lang: getForgeLang() }),
      };
    } else {
      // ----------------------------------------------------------------
      // PIEZA 3 — verify falló: outcome 'failed', NO persistir nada nuevo,
      // mensaje honesto con la misma taxonomía del SimpleLane. Si el archivo
      // culpable está FUERA de los archivos del plan, decirlo explícitamente.
      // ----------------------------------------------------------------
      const errorMsg = verifyResult.error ?? 'Unknown compilation error';
      const errorFile = verifyResult.errorFile ?? null;
      const planPaths = new Set(
        steps.map(s => s.file_path).filter((p): p is string => !!p)
      );
      const honest =
        errorFile && !planPaths.has(errorFile)
          ? `No pude aplicar el cambio: existe un error de compilación previo en ${errorFile} que no logré reparar automáticamente. Error: ${errorMsg.slice(0, 200)}`
          : `No pude aplicar el cambio sin romper la compilación. Error: ${errorMsg.slice(0, 200)}`;

      // Verification failed after all retries — record failure and return error
      if (projectId) {
        await ProjectMemoryService.recordAction(projectId, {
          action: input.slice(0, 120),
          outcome: 'failed',
        });
        await this.logIntent({
          projectId,
          // [PLAN_REPAIRED:...] y [PLAN_TRUNCATED:...] van TAMBIÉN aquí: reparación y
          // recorte son hechos del plan, anteriores a saber si compila. Si sólo
          // estuvieran en el camino de éxito, un intent recortado que luego
          // falla el verify sería invisible — y son justamente los planes
          // recortados los que más probablemente fallan.
          prompt: input + targetsMark + rejectedDeleteMark + restoredMark + danglingMark +
            planUnreadableMark + infraUnrequestedMark + infraCite + planRepairedMark + truncatedMark + missingBuiltMark,
          intentType: intent.type,
          intentRisk: intent.risk,
          planSteps: steps,
          modifiedFiles: [],
          affectedFiles: intent.affected_files,
          outcome: 'failed',
          // PIEZA 4 — telemetría cableada: intentos reales + error real.
          compileAttempts: verifyResult.attempts,
          errorMessage: errorMsg,
          durationMs: Date.now() - startTime,
          requiredPatternIds: intent.requiredPatternIds,
          domain: intent.domain,
          classifierDefault: intent.classifierDefault,
          needsServer: intent.needs_server,
        });
      }

      return {
        modifiedFiles: [],
        steps,
        outcome: 'failed',
        error: honest,
        // F2-A (2026-10-16): lo generado se guarda como borrador SIN aplicar, para
        // no perder la construcción entera por un error que se puede reparar.
        draftFiles: verifyResult.draftFiles,
      };
    }
  }

  // -------------------------------------------------------------------------
  // Fast lane — direct /api/ai-action call for style/text tweaks
  // -------------------------------------------------------------------------

  private static async runFastLane(
    input: string,
    files: Map<string, string>,
    selectedElement: { tagName: string; className?: string; filePath?: string; ordinal?: number; dataOid?: string },
    signal?: AbortSignal
  ): Promise<OrchestratorResult> {
    // CAMBIO 4 — target the real file the selection resolved to (no hardcode). The
    // caller only enters the fast lane when filePath is set and exists.
    const filePath = selectedElement.filePath;
    if (!filePath) return { modifiedFiles: [] };
    const fileContent = files.get(filePath);
    if (!fileContent) return { modifiedFiles: [] };

    try {
      const { Authorization } = await SupabaseService.getInstance().getAuthHeader();
      const response = await fetch('/api/ai-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization },
        body: JSON.stringify({
          userPrompt: input,
          selectedElementContext: `<${selectedElement.tagName} className='${selectedElement.className || ''}' />`,
        }),
        signal,
      });

      const data = await response.json();

      let newContent = fileContent;
      if (data.action === 'update-style') {
        newContent = updateCode(fileContent, selectedElement, { className: data.className });
      } else if (data.action === 'update-text') {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        newContent = updateCode(fileContent, selectedElement, { textContent: data.text } as any);
      }

      this.notifyFileUpdate(filePath, newContent);
      this.lastModifiedFiles = [filePath];
      // G-6 — el fast lane nunca toca .sql (canEnterFastLane lo excluye), así
      // que sólo puede disparar Comprobación 1 (credencial hardcodeada):
      // evaluateClientCode sin segundo argumento (roleTables vacío por
      // defecto) hace que Comprobación 2 no evalúe nada por construcción.
      const clientSecretMark = clientSecretTelemetry(
        evaluateClientCode([{ path: filePath, content: newContent }]).findings
      );
      return { modifiedFiles: [filePath], outcome: 'success', clientSecretMark };
    } catch (e) {
      if (isAbortError(e)) return { modifiedFiles: [], outcome: 'cancelled' };
      console.error('[AIOrchestrator] Fast lane error:', e);
      return { modifiedFiles: [] };
    }
  }

  // -------------------------------------------------------------------------
  // Simple lane — single Claude call for low-risk / style edits
  // -------------------------------------------------------------------------

  private static async runSimpleLane(
    input: string,
    files: Map<string, string>,
    selectedElement: { tagName: string; className?: string } | null,
    intent: Intent,
    projectId?: string,
    signal?: AbortSignal,
    previousClarifyQuestion?: string | null,
    timer?: StageTimer,
    // Archivos subidos por el usuario (assetsNote.js, 2026-10-05).
    assetsNote: string = ''
  ): Promise<OrchestratorResult> {
    // El contexto de diseño no depende del archivo elegido: se pide en paralelo
    // con el targeting (bucket 6, 2026-09-30: iban en serie, ~9 s).
    const designContextPending = DesignContextService.getContext(input, files, projectId);
    // Si el targeting termina antes (aclaración, cancelación), que un fallo
    // suyo no quede suelto; el await de abajo lo sigue recibiendo.
    designContextPending.catch(() => {});
    const target = await this.resolveTarget(input, files, selectedElement, intent, signal, previousClarifyQuestion);
    timer?.mark('target');
    if (!target) return { modifiedFiles: [] };

    // Targeting pidió aclaración (ambigüedad genuina): no editamos nada, no
    // llamamos al Verifier. Devolvemos la pregunta como respuesta de chat; la
    // respuesta del usuario re-correrá el pipeline como un mensaje nuevo.
    if ('clarify' in target) {
      console.log('[SimpleLane] clarify requested:', target.clarify);
      return {
        modifiedFiles: [],
        outcome: 'success',
        chatResponse: target.clarify,
        clarifyAsked: true,
      };
    }

    console.log('[SimpleLane] target:', target.path, '| method:', target.method);

    // Design context (incl. the mandatory DESIGN.md brief) must reach the simple
    // lane edit too, so a one-off tweak still honors the project's palette,
    // fonts and anti-template rules. Non-blocking: getContext swallows failures.
    // Kits (2026-10-14): también aquí, p. ej. "añade un botón de WhatsApp".
    const simpleKitNote = buildKitContractsNote(
      offeredKitPieces({ direction: designDirectionOf(files), request: input, catalog: KIT_PIECES, byDirection: FIRMA_BY_DIRECTION, designMd: files.get("DESIGN.md") }),
      files, KIT_MANIFEST_PATH, KIT_PIECES,
    );
    const baseSimpleContext = await designContextPending;
    const designContext = [baseSimpleContext, buildDirectionNote(files), simpleKitNote].filter(Boolean).join('\n\n');
    timer?.mark('design-context');

    // Site data contract: always surface src/data/site.ts (single source of
    // truth for contact/brand facts, ~15 lines, fixed shape) so a one-off edit
    // consumes siteInfo with the exact field shapes and never assumes a shape it
    // never saw. Skip only when the edit target IS site.ts (already in CONTENT).
    const siteTs = files.get('src/data/site.ts');
    const siteBlock =
      siteTs && target.path !== 'src/data/site.ts'
        ? `\n\nSITE DATA CONTRACT (src/data/site.ts — import facts from here; use these EXACT field shapes. hours is an array of {days, open, close}):\n${siteTs}`
        : '';

    // REMATE — prompt caching en el simple lane (mismo patrón del plan lane): el
    // prefijo ESTABLE (reglas + brief) es byte-idéntico al del
    // Architect/Implementer/Verifier de esta generación Y entre intents en este
    // proyecto, así que el primer edit lo escribe una vez a cache y las llamadas
    // siguientes de la ventana de 5 min (incl. el primer Sonnet del siguiente
    // intent y las reparaciones del Verifier que dispara abajo) lo leen como
    // cache_read en vez de re-facturarlo. El blueprint mutable va en su propio
    // bloque después del prefijo estable para no romper ese cache_read cruzado.
    // REACT_TAILWIND_RULES ya incluye el AVAILABLE RUNTIME, por eso ya no se
    // antepone aparte. El Task (archivo + cambio pedido) viaja en el user message.
    const blueprint = generateBlueprintFromFiles(files);
    const stablePrefix = buildProjectContextPrefix(designContext);
    const blueprintBlock = buildBlueprintBlock(blueprint);
    const fullRoleBlock =
      'You are a React/Tailwind expert. The user wants a simple change. ' +
      'Return ONLY the complete updated file content. No explanation, ' +
      'no markdown fences. Just the raw file starting from line 1. ' +
      'Never write the file path as the first line of the file content. File ' +
      'content must start directly with code (imports, comments, or declarations).' +
      siteBlock;
    // Cambios exactos (bucket 6, 2026-09-30): 47 de 86 s eran reescribir el
    // archivo entero para cambiar una clase. Decisión de Samuel: archivo
    // completo SÓLO si el usuario lo pide o tras agotar los intentos.
    const patchRoleBlock =
      'You are a React/Tailwind expert. The user wants a simple change. ' +
      'Do NOT return the whole file. Return ONLY SEARCH/REPLACE blocks, exactly in this format:\n' +
      '<<<<<<< SEARCH\n<exact lines copied from the file>\n=======\n<the new lines>\n>>>>>>> REPLACE\n' +
      'Rules: copy SEARCH text character by character from CONTENT, including indentation; include ' +
      'enough lines that it matches exactly ONE place; use several blocks for changes in several ' +
      'places; an empty REPLACE deletes the lines; change only what the request needs. No explanation.' +
      siteBlock;
    const taskMessage = `FILE: ${target.path}\n\nCONTENT:\n${target.content}\n\n${assetsNote ? `${assetsNote}\n\n` : ''}CHANGE REQUESTED: ${input}`;
    const MAX_PATCH_ATTEMPTS = 3;

    try {
      let tokensIn = 0;
      let tokensOut = 0;
      const callEdit = async (roleBlock: string, messages: { role: 'user' | 'assistant'; content: string }[], maxTokens: number) => {
        const response = await platformService.callForgeChat({
          model: 'claude-sonnet-4-6',
          max_tokens: maxTokens,
          system: cachedSystemBlocks(stablePrefix, blueprintBlock, roleBlock),
          messages,
        }, signal);
        const data = await response.json();
        if (data.error) throw new Error(data.error.message || JSON.stringify(data.error));
        tokensIn += data.usage?.input_tokens ?? 0;
        tokensOut += data.usage?.output_tokens ?? 0;
        return (data.content?.[0]?.text ?? '') as string;
      };

      let newContent: string | null = null;
      let fullReason: string | null = wantsFullRewrite(input) ? 'pedido explícito del usuario' : null;

      if (!fullReason) {
        const messages: { role: 'user' | 'assistant'; content: string }[] = [{ role: 'user', content: taskMessage }];
        for (let attempt = 1; attempt <= MAX_PATCH_ATTEMPTS && newContent === null; attempt++) {
          const replyText = await callEdit(patchRoleBlock, messages, 4096);
          const blocks = parseEditBlocks(replyText);
          const applied = blocks.length > 0 ? applyEditBlocks(target.content, blocks) : null;
          if (applied?.content != null && applied.content !== target.content) {
            newContent = applied.content;
            console.log(`[SimpleLane] patch aplicado (intento ${attempt}, ${blocks.length} bloque${blocks.length === 1 ? '' : 's'})`);
            break;
          }
          const feedback = blocks.length === 0
            ? 'Your reply had no SEARCH/REPLACE blocks. Reply ONLY with blocks in the required format.'
            : applied?.content === target.content
            ? 'Your blocks did not change anything. Make the requested change.'
            : describeFailures(applied!.failures, blocks);
          console.log(`[SimpleLane] patch no encajó (intento ${attempt}): ${feedback.split('\n')[0]}`);
          messages.push({ role: 'assistant', content: replyText || '(empty)' }, { role: 'user', content: feedback });
        }
        timer?.mark('edit (patch)');
        if (newContent === null) fullReason = `${MAX_PATCH_ATTEMPTS} intentos de cambio exacto fallidos`;
      }

      if (newContent === null) {
        console.log(`[SimpleLane] archivo completo: ${fullReason}`);
        const rawText = await callEdit(fullRoleBlock, [{ role: 'user', content: taskMessage }], 8192);
        timer?.mark('edit (archivo completo)');
        if (!rawText) return { modifiedFiles: [] };
        newContent = AIOrchestrator.sanitizeFileContent(this.stripCodeFences(rawText));
        if (!newContent) return { modifiedFiles: [] };
      }

      if (!this.looksLikeCode(newContent)) {
        console.warn('[AIOrchestrator] Simple lane: model returned non-code output, aborting write');
        return {
          modifiedFiles: [],
          outcome: 'failed',
          error: `Model returned prose instead of code: ${newContent.slice(0, 300)}`,
        };
      }

      // ----------------------------------------------------------------
      // CAMBIO 1 — Verifier post-edición: compilar el cambio antes de escribir,
      // entrando al MISMO ciclo de reparación por lotes del plan lane (misma
      // función Verifier.verify), pero con tope de 2 intentos: una edición
      // puntual sólo amerita una ronda de reparación por lotes. compile_attempts
      // y error_message se pueblan igual que en el plan lane.
      // ----------------------------------------------------------------
      this.emitPhase('checking');
      const verifyResult = await Verifier.verify(
        this.withSiteData(this.withDesignTheme(this.withAppRoutes(this.withModules(this.withKitPieces(new Map([[target.path, newContent]]), files), files, allowedKeepingMode(files, MODULE_MANIFEST_PATH), false), files), files), files),
        files,
        undefined,
        signal,
        2,
        // REMATE — reparaciones Sonnet del simple lane comparten el prefijo
        // cacheado (reglas + brief) igual que el plan lane. Es el MISMO
        // stablePrefix del edit de arriba, así que se sirve desde cache; el
        // blueprint mutable lo reconstruye el Verifier en su propio bloque.
        designContext,
        blueprint
      );
      timer?.mark('verify');

      if (verifyResult.success) {
        // Revisor por dirección (2c, 2026-10-15): también en ediciones, una vez.
        const editChanged = [...verifyResult.files].filter(([p, c]) => files.get(p) !== c).map(([p]) => p);
        const lint = await Verifier.repairDirection(verifyResult.files, files, editChanged, signal, designContext);
        for (const [p, c] of lint.files) verifyResult.files.set(p, c);
        if (lint.report && projectId) void platformService.postLintRun(projectId, { ...lint.report, lane: 'edit' });
        if (lint.report) this.noteHeroMismatch(lint.report);
        // Enlaces a rutas que no existen (2026-10-21): también en ediciones, un intento, sólo en lo que tocó el pedido.
        const links = await Verifier.repairLinks(verifyResult.files, files, signal, designContext, '', editChanged);
        for (const [p, c] of links.files) verifyResult.files.set(p, c);
        // Revisión visual: también en ediciones; sólo se repara lo que tocó el pedido.
        const visual = await Verifier.reviewVisual(verifyResult.files, files, editChanged, signal, designContext);
        for (const [p, c] of visual.files) verifyResult.files.set(p, c);
        this.afterVisualReview(visual.report, projectId, verifyResult.files, editChanged, designContext, '', 'edit');

        // Diff real: cualquier path cuyo contenido difiera del original. El
        // Verifier pudo reparar un archivo DISTINTO al editado (un huérfano roto
        // preexistente), así que no asumimos que sólo cambió target.path.
        const diffPaths: string[] = [];
        for (const [path, content] of verifyResult.files) {
          if (!files.has(path) || files.get(path) !== content) {
            if (!diffPaths.includes(path)) diffPaths.push(path);
          }
        }
        if (!diffPaths.includes(target.path)) diffPaths.push(target.path);

        for (const path of diffPaths) {
          const content = verifyResult.files.get(path);
          if (content != null) this.notifyFileUpdate(path, content);
        }

        if (projectId) {
          trackAICall(projectId);
        }
        this.lastModifiedFiles = diffPaths;

        const otherPaths = userFacingPaths(diffPaths.filter(p => p !== target.path && !this.paletteMapped.has(p) && !this.wyrdWrittenPaths.has(p)));
        // G-6 — el simple lane tampoco toca .sql (isSimpleEditIntent excluye
        // database_change), mismo trato que el fast lane: sólo Comprobación 1.
        const clientSecretMark = clientSecretTelemetry(
          evaluateClientCode(
            diffPaths
              .filter((p) => this.isSelectableSrcFile(p))
              .map((p) => ({ path: p, content: verifyResult.files.get(p) }))
          ).findings
        );
        warnIfTypesUnchecked(verifyResult.typeCheck);
        return {
          modifiedFiles: diffPaths,
          outcome: 'success',
          tokensInput: tokensIn,
          tokensOutput: tokensOut,
          compileAttempts: verifyResult.attempts,
          ...(otherPaths.length > 0 ? { notice: tr('orch.alsoRepaired', { files: otherPaths.join(', ') }) } : {}),
          clientSecretMark,
          typeErrors: verifyResult.typeErrors ?? [],
          typeCheckMark: typeCheckTelemetry(verifyResult.typeCheck, verifyResult.typeErrors?.length ?? 0),
          typeCheck: verifyResult.typeCheck,
        };
      }

      // CAMBIO 1 — fallo tras los intentos del Verifier: NO persistir el estado
      // roto. El simple lane nunca llamó notifyFileUpdate antes del éxito, así
      // que el preview conserva el contenido previo del archivo: el revert es
      // efectivo (nada roto llegó nunca al preview). Cerramos con outcome
      // 'failed', error_message real y un mensaje honesto que dice que se revirtió.
      const errorMsg = verifyResult.error ?? 'Unknown compilation error';
      const errorFile = verifyResult.errorFile ?? null;
      const honest =
        errorFile && errorFile !== target.path
          ? `El cambio no compiló y lo revertí: existe un error de compilación previo en ${errorFile} que no logré reparar automáticamente. Error: ${errorMsg.slice(0, 200)}`
          : `El cambio no compiló y lo revertí: ${errorMsg.slice(0, 200)}`;

      return {
        modifiedFiles: [],
        outcome: 'failed',
        error: honest,
        compileAttempts: verifyResult.attempts,
      };
    } catch (e) {
      // Cancelación: el simple lane no persiste nada hasta el éxito, así que un
      // abort deja 0 archivos. Cerramos como cancelado (no como fallo).
      if (isAbortError(e)) {
        return {
          modifiedFiles: [],
          outcome: 'cancelled',
          chatResponse: trn('orch.cancelled.kept', 0),
        };
      }
      console.error('[AIOrchestrator] Simple lane error:', e);
      return { modifiedFiles: [], outcome: 'failed' };
    }
  }

  /**
   * ¿Es un archivo de código editable bajo src/? Mismo filtro de
   * extensión/directorio que usa selectRelevantFiles.
   */
  private static isSelectableSrcFile(path: string): boolean {
    if (
      path.includes('node_modules') ||
      path.includes('dist/') ||
      !path.startsWith('src/')
    ) {
      return false;
    }
    return (
      path.endsWith('.tsx') ||
      path.endsWith('.ts') ||
      path.endsWith('.jsx') ||
      path.endsWith('.js')
    );
  }

  /**
   * Targeting en cascada para el simple lane. Resuelve el archivo que PINTA el
   * elemento que el usuario quiere cambiar, en tres niveles de confianza:
   *   1) determinista por elemento seleccionado (data-oid → className únicos),
   *   2) targeting LLM entre candidatos por keywords + intent.affected_files,
   *   3) fallback histórico: selectRelevantFiles(input, files)[0].
   */
  private static async resolveTarget(
    input: string,
    files: Map<string, string>,
    selectedElement: { tagName: string; className?: string } | null,
    intent: Intent,
    signal?: AbortSignal,
    previousClarifyQuestion?: string | null
  ): Promise<
    | { path: string; content: string; method: 'data-oid' | 'className' | 'quoted-text' | 'named-file' | 'llm' | 'keywords' }
    | { clarify: string }
    | null
  > {
    // Universo de candidatos (usado por niveles 2/3, logueado para telemetría).
    // Orden de prioridad (bucket 6, 2026-09-30): (a) intent.affected_files
    // válidos — predicción del classifier, ANTES que los imports de página: en
    // Vertigo (30 componentes) el acierto del classifier quedaba detrás de las
    // secciones de la página; (b) imports de las páginas ruteadas — los que
    // pintan píxeles; (c) selectRelevantFiles(...).slice(0, 5) — keywords.
    // Deduplicado por path preservando el orden a→b→c. Cap total: 8.
    type CandidateSource = 'page-imports' | 'classifier' | 'keywords';
    const pageImportCandidates = getPageImportFiles(files);
    const affectedCandidates = (intent.affected_files ?? []).filter(
      p => files.has(p) && this.isSelectableSrcFile(p)
    );
    const keywordCandidates = selectRelevantFiles(input, files)
      .slice(0, 5)
      .map(f => f.path);

    const pool: { path: string; source: CandidateSource }[] = [];
    const seenCandidates = new Set<string>();
    const addCandidates = (paths: string[], source: CandidateSource) => {
      for (const p of paths) {
        if (seenCandidates.has(p)) continue;
        seenCandidates.add(p);
        pool.push({ path: p, source });
      }
    };
    addCandidates(affectedCandidates, 'classifier');
    addCandidates(pageImportCandidates, 'page-imports');
    addCandidates(keywordCandidates, 'keywords');

    const cappedPool = pool.slice(0, 8);
    const cappedCandidates = cappedPool.map(p => p.path);
    console.log('[SimpleLane] targeting candidates:',
      JSON.stringify(cappedPool.map(p => ({ path: p.path, source: p.source }))));

    // ----------------------------------------------------------------
    // NIVEL 1 — determinista por elemento seleccionado
    // ----------------------------------------------------------------
    if (selectedElement) {
      // El tipo real (TargetElement) declara dataOid; accedemos también a la
      // forma 'data-oid' por si el objeto río arriba la trae con guión.
      const dataOid: unknown =
        (selectedElement as Record<string, unknown>)['dataOid'] ??
        (selectedElement as Record<string, unknown>)['data-oid'];

      if (typeof dataOid === 'string' && dataOid.length > 0) {
        const matches: string[] = [];
        for (const [path, content] of files) {
          if (!path.startsWith('src/') || !path.endsWith('.tsx')) continue;
          if (path.includes('node_modules') || path.includes('dist/')) continue;
          if (content.includes(dataOid)) matches.push(path);
        }
        if (matches.length === 1) {
          return { path: matches[0], content: files.get(matches[0])!, method: 'data-oid' };
        }
      } else if (selectedElement.className && selectedElement.className.trim().length > 0) {
        const cn = selectedElement.className;
        const matches: string[] = [];
        for (const [path, content] of files) {
          if (!this.isSelectableSrcFile(path)) continue;
          if (content.includes(cn)) matches.push(path);
        }
        // Exactamente 1 → determinista. 0 o >1 → la ambigüedad NO se adivina;
        // seguimos al nivel 2.
        if (matches.length === 1) {
          return { path: matches[0], content: files.get(matches[0])!, method: 'className' };
        }
      }
    }

    // ----------------------------------------------------------------
    // NIVEL 1.5 — pistas que el usuario ya dio (bucket 6, 2026-09-30): un
    // texto citado que aparece en UN solo archivo, o un archivo nombrado que
    // existe. Decide sin Haiku. Ver src/utils/targetHints.js.
    // ----------------------------------------------------------------
    const hinted = resolveHintedTarget(input, files, (p: string) => this.isSelectableSrcFile(p));
    if (hinted) {
      return { path: hinted.path, content: files.get(hinted.path)!, method: hinted.method };
    }
    const quotedTexts = extractQuotedTexts(input);

    // ----------------------------------------------------------------
    // NIVEL 2 — targeting LLM
    // ----------------------------------------------------------------
    if (cappedCandidates.length === 1) {
      const path = cappedCandidates[0];
      return { path, content: files.get(path)!, method: 'keywords' };
    }

    if (cappedCandidates.length >= 2) {
      // REMATE (caché del Haiku de targeting): NO se cachea a propósito. El
      // prompt es mayormente dinámico — el grueso de los ~3.8k tokens de input
      // es el contenido de los archivos candidatos (cada uno recortado a 1500
      // chars, varios por edición), que cambia en cada llamada. La única parte
      // estática es el system (~580 tokens), muy por debajo del piso de caché de
      // Haiku (2048 tokens), así que marcarlo con cache_control no produciría
      // ningún cache_read. Se deja como está (ver criterio del remate).
      // La llamada de targeting NUNCA debe romper el lane: try/catch → nivel 3.
      try {
        let userMessage = `USER REQUEST: ${input}`;
        // CAMBIO 5 — the user is answering a prior clarification: echo the question
        // and forbid re-asking, so this turn resolves to a file instead of looping.
        if (previousClarifyQuestion) {
          userMessage =
            `PREVIOUS CLARIFYING QUESTION (you asked this last turn; the USER REQUEST below is their answer — ` +
            `do NOT ask for clarification again, use their answer to pick the file): ${previousClarifyQuestion}\n\n` +
            userMessage;
        }
        for (const path of cappedCandidates) {
          const content = files.get(path) ?? '';
          // El trozo donde aparece lo citado, no sólo el principio del archivo.
          userMessage += `\n\n--- ${path} ---\n${snippetForTargeting(content, quotedTexts, 1500)}`;
        }

        const response = await platformService.callForgeChat({
          model: 'claude-haiku-4-5-20251001',
          max_tokens: 256,
          system:
            (previousClarifyQuestion
              ? 'The user is answering a clarifying question you asked last turn — you MUST choose a file now and MUST NOT return "clarify" again. '
              : '') +
            'You choose which source file paints a visual element. Given a user ' +
            'request and several candidate files, pick the ONE file that renders ' +
            'the visual element the user wants to change — the leaf component that ' +
            'contains the relevant JSX, not the page that composes it. ' +
            'CRITICAL VISIBILITY RULE: a page-level wrapper (files in src/pages/) often has a ' +
            'background class that is NOT the visible background — child sections covering the ' +
            'viewport paint their own backgrounds on top of it. When the user refers to a visible ' +
            'surface (background, color, image of "the page" or an unnamed section), prefer the ' +
            'SECTION component whose JSX actually paints that visible surface. Only choose a ' +
            'page file when the user explicitly refers to the whole page/layout or when no ' +
            'section paints its own background. ' +
            'AMBIGUITY ESCAPE: if two or more candidates are genuinely defensible AND would ' +
            'produce visibly different results (e.g. "change the background" in a page with ' +
            'several sections that each paint their own), do NOT guess. Respond instead with ' +
            `{"reasoning": ..., "clarify": "<ONE short question written in ${this.replyLanguage()} (the user's interface language, whatever language the request is in), naming ` +
            'the concrete options, e.g. ¿El fondo de qué sección: el hero, los productos, o el ' +
            'contacto?>"}. Use this ONLY for genuine ambiguity — if a reasonable person looking ' +
            'at the page would know what to change, decide. Asking when you could know is a ' +
            'failure. ' +
            'Respond with ONLY a JSON object. To choose a file: ' +
            '{"reasoning": "<1-2 sentences>", "path": "<one of the given paths>"}. ' +
            'To ask for clarification: {"reasoning": "<1-2 sentences>", "clarify": "<question>"}. ' +
            'The reasoning field comes FIRST — reason before you decide. ' +
            'No markdown, no code fences, no prose outside the JSON.',
          messages: [{ role: 'user', content: userMessage }],
        }, signal);

        const data = await response.json();
        if (data.error) throw new Error(data.error.message || JSON.stringify(data.error));

        const text: string = data.content?.[0]?.text ?? '';
        const parsed = JSON.parse(this.extractJson(text)) as {
          reasoning?: unknown;
          path?: unknown;
          clarify?: unknown;
        };
        console.log('[SimpleLane] targeting reasoning:', parsed.reasoning ?? '(none)');

        const chosen = parsed?.path;
        if (typeof chosen === 'string' && files.has(chosen)) {
          return { path: chosen, content: files.get(chosen)!, method: 'llm' };
        }

        // Sin path válido pero con pregunta: escape por ambigüedad genuina.
        const clarify = parsed?.clarify;
        if (typeof clarify === 'string' && clarify.trim().length > 0) {
          return { clarify: clarify.trim() };
        }
      } catch (e) {
        // Una cancelación no debe degradar a keywords (eso dispararía la edición):
        // se propaga para que runSimpleLane la cierre como cancelada.
        if (isAbortError(e)) throw e;
        console.warn('[SimpleLane] LLM targeting failed, falling back to keywords:', e);
      }
    }

    // ----------------------------------------------------------------
    // NIVEL 3 — fallback: comportamiento histórico exacto.
    // ----------------------------------------------------------------
    const fallback = selectRelevantFiles(input, files)[0];
    if (!fallback) return null;
    return { path: fallback.path, content: files.get(fallback.path)!, method: 'keywords' };
  }

  // -------------------------------------------------------------------------
  // Question lane — answer the user's question in chat, never touch files
  // -------------------------------------------------------------------------

  /**
   * Copias guardadas que sirven para esta pregunta (savedReadings.js). Nunca
   * lanza: sin copias (o si el servidor falla) la respuesta sigue sin ellas.
   */
  private static async savedReadingsNote(
    projectId: string | undefined,
    assets: ProjectAsset[],
    question: string,
    attachments: ProjectAsset[],
    signal?: AbortSignal
  ): Promise<{ note: string; hasDocument: boolean }> {
    // Un documento adjunto también cuenta: con él se compara contra src/data/.
    const attachedDocument = attachments.some((a) => a.kind === 'document');
    if (!projectId || signal?.aborted) return { note: '', hasDocument: attachedDocument };
    const picked = pickSavedReadings(assets, question, attachments.map((a) => a.id));
    if (picked.length === 0) return { note: '', hasDocument: attachedDocument };
    const read = await Promise.all(picked.map(async (a) => {
      try {
        const r = await platformService.getAssetReading(projectId, a.id);
        return r ? { kind: a.kind, original_name: a.original_name, text: r.text, truncated: r.truncated } : null;
      } catch {
        return null;
      }
    }));
    const items = read.filter((x): x is NonNullable<typeof x> => x !== null);
    console.log('[AIOrchestrator] copias guardadas usadas al responder (sin costo):',
      items.map((i) => i.original_name).join(', ') || 'ninguna');
    return {
      note: buildSavedReadingsNote(items),
      hasDocument: attachedDocument || items.some((i) => i.kind === 'document'),
    };
  }

  private static async answerQuestion(
    input: string,
    files: Map<string, string>,
    memory: ProjectMemory | null,
    chatHistory: Array<{ role: string; content: string }> | undefined,
    projectId: string | undefined,
    creditUserId: string | null,
    startTime: number,
    intent: Intent,
    signal?: AbortSignal,
    // Archivos del proyecto (2026-10-08): sin la lista, la IA decía "no tengo
    // acceso a archivos subidos" y mandaba a Google Drive.
    assetsNote: string = '',
    // Copias guardadas de archivos ya leídos que la pregunta menciona
    // (savedReadings.js, 2026-10-08): sin adjuntarlos, sin volver a pagar.
    // hasDocument (2026-10-12): hay un documento de por medio → la IA recibe
    // también src/data/ para comparar sola (siteDataFiles.js).
    savedReadings: { note: string; hasDocument: boolean } = { note: '', hasDocument: false }
  ): Promise<OrchestratorResult> {
    const savedReadingsNote = savedReadings.note;
    const siteData = savedReadings.hasDocument ? buildSiteDataNote(files) : { note: '', paths: [] };
    if (siteData.paths.length > 0) {
      console.log('[AIOrchestrator] archivos de datos incluidos:', siteData.paths.join(', '));
    }
    const blueprint = generateBlueprintFromFiles(files);
    const memorySummary = memory
      ? ProjectMemoryService.formatForPrompt(memory)
      : '';

    const relevantFiles = selectRelevantFiles(input, files);
    const fileContext = relevantFiles
      .slice(0, 2)
      .map(f => {
        const fullContent = files.get(f.path) ?? f.content;
        return `--- FILE: ${f.path} ---\n${fullContent.slice(0, 6000)}`;
      })
      .join('\n\n');

    const systemPrompt =
      "You are Wyrd Forge's AI assistant inside a web-builder IDE. The user is " +
      'asking a question about their project — answer it helpfully, in the REPLY ' +
      'LANGUAGE stated at the end of the user message (even if the question or earlier ' +
      'messages are in another language). You have the project structure and the most ' +
      'relevant file contents below for context.\n\n' +
      AVAILABLE_RUNTIME_CONTEXT + '\n\n' +
      'FORMAT RULES:\n' +
      '- Markdown is supported: use **bold** and inline `code` freely; short code\n' +
      '  snippets in fences are OK when they help. Avoid headings and emojis.\n' +
      '- Be brief: maximum ~120 words of prose. This is a chat, not documentation.\n' +
      '- You can see the project files provided — never ask the user to share code.\n' +
      "- Wyrd shows you the user's photos and PDFs: the ones attached to the message\n" +
      '  (already read for you) and the PROJECT FILES list. NEVER say you cannot see or\n' +
      '  access uploaded files, and never ask for a Google Drive/Dropbox/Instagram link.\n' +
      '  If a photo is missing, tell the user to attach it with the paperclip in the\n' +
      '  chat bar or pick it from Files; if it is already in PROJECT FILES, name it.\n' +
      '  SAVED READINGS (when present) are the real content of those files: use them.\n' +
      "  If the user asks about a file's content and it is NOT in SAVED READINGS or\n" +
      '  attached, say you have not read it yet and ask them to attach it with the\n' +
      '  paperclip (or pick it from Files) so you can read it.\n' +
      '  Stock photos (Unsplash) remain a valid option.\n' +
      '- When SITE DATA FILES are present and the user asks whether the site matches a\n' +
      '  document, compare them yourself: say yes, or list each difference. Never ask\n' +
      '  the user to compare or to open a file.\n' +
      '- Packages resolve automatically in the preview; NEVER tell the user to run\n' +
      '  npm install or any terminal command.\n' +
      '- Never end with a question offering to implement something; the\n' +
      '  SUGGESTED_ACTION line is the only call to action.\n' +
      '- This reply CANNOT change files or run anything. Never promise or announce an\n' +
      '  action ("give me a moment", "I will check/update…", "dame un momento", "voy a\n' +
      '  revisar…"). Answer with what you know now; if a change would help, describe it\n' +
      '  and put it in the SUGGESTED_ACTION line.\n\n' +
      'After your answer, if the question implies something that could be built or ' +
      'changed, end with one final line in this exact format:\n' +
      'SUGGESTED_ACTION: <a short imperative prompt in the REPLY LANGUAGE that ' +
      'would implement it>\n' +
      'If nothing actionable applies, omit that line entirely.';

    const contextBlock =
      `PROJECT STRUCTURE:\n${blueprint}\n\n` +
      (memorySummary ? `PROJECT MEMORY:\n${memorySummary}\n\n` : '') +
      (assetsNote ? `${assetsNote}\n\n` : 'PROJECT FILES: none uploaded yet.\n\n') +
      (savedReadingsNote ? `${savedReadingsNote}\n\n` : '') +
      (siteData.note ? `${siteData.note}\n\n` : '') +
      (fileContext ? `RELEVANT FILES:\n${fileContext}\n\n` : '') +
      `USER QUESTION:\n${input}\n\n` +
      // i18n de Wyrd (ítem 5.4): la IA responde en el idioma de la interfaz,
      // no en el de la pregunta. Va aquí y no en el system para no partir el
      // prefijo cacheado en dos.
      `REPLY LANGUAGE: ${this.replyLanguage()}`;

    const priorMessages = (chatHistory ?? []).map(msg => ({
      role: msg.role === 'assistant' ? ('assistant' as const) : ('user' as const),
      content: msg.content,
    }));

    try {
      // CAMBIO 1 — el prefijo estático (rol + reglas de formato) no cambia entre
      // preguntas, así que se marca cacheable: la 1ª pregunta lo escribe a cache
      // y las siguientes de la ventana lo leen como cache_read. El contexto por
      // proyecto (blueprint + memoria + archivos + pregunta) viaja en el user
      // message, fuera del prefijo cacheado.
      const response = await platformService.callForgeChat({
        model: 'claude-sonnet-4-6',
        max_tokens: 1024,
        system: cachedSystem(systemPrompt),
        messages: [
          ...priorMessages,
          { role: 'user' as const, content: contextBlock },
        ],
      }, signal);

      const data = await response.json();
      if (data.error) throw new Error(data.error.message || JSON.stringify(data.error));

      // Sin emojis (2026-10-08): el prompt los prohíbe y aun así llegaban.
      const rawText: string = stripEmoji(data.content?.[0]?.text ?? '').trim();

      // Parse out a trailing SUGGESTED_ACTION line, if present.
      let answer = rawText;
      let suggestedAction: string | undefined;
      const lines = rawText.split('\n');
      let lastNonEmpty = lines.length - 1;
      while (lastNonEmpty >= 0 && lines[lastNonEmpty].trim() === '') lastNonEmpty--;
      if (lastNonEmpty >= 0 && lines[lastNonEmpty].trim().startsWith('SUGGESTED_ACTION:')) {
        suggestedAction = lines[lastNonEmpty]
          .trim()
          .slice('SUGGESTED_ACTION:'.length)
          .trim();
        answer = lines.slice(0, lastNonEmpty).join('\n').trim();
      }

      // Settle credits (same accounting as runSimpleLane).
      if (creditUserId) {
        await this.settleCredits(
          'question',
          data.usage?.input_tokens ?? 0,
          data.usage?.output_tokens ?? 0,
          projectId
        );
      }

      if (projectId) {
        await this.logIntent({
          projectId,
          prompt: input,
          intentType: 'question',
          intentRisk: intent.risk,
          modifiedFiles: [],
          affectedFiles: intent.affected_files,
          outcome: 'success',
          durationMs: Date.now() - startTime,
          requiredPatternIds: intent.requiredPatternIds,
          domain: intent.domain,
          classifierDefault: intent.classifierDefault,
          needsServer: intent.needs_server,
        });
      }

      return {
        modifiedFiles: [],
        outcome: 'success',
        chatResponse: answer,
        suggestedAction,
      };
    } catch (e) {
      if (isAbortError(e)) {
        return {
          modifiedFiles: [],
          outcome: 'cancelled',
          chatResponse: tr('orch.cancelled.plain'),
        };
      }
      console.error('[AIOrchestrator] Question lane error:', e);
      return { modifiedFiles: [], outcome: 'failed' };
    }
  }

  // -------------------------------------------------------------------------
  // Self-correction (called externally when compilation fails)
  // -------------------------------------------------------------------------

  static async handleBuildError(error: string, _files: Map<string, string>): Promise<void> {
    if (this.retryCount >= this.maxRetries) {
      console.warn('[Self-Correction] Max retries reached. Stopping.');
      return;
    }

    this.retryCount++;
    console.log(`[Self-Correction] Attempt ${this.retryCount}/${this.maxRetries}`);

    const systemPrompt =
      'You are an expert React Engineer. You recently modified files and the build failed. ' +
      FORMAT_INSTRUCTION + '\n' +
      'Error Trace:\n' + error + '\n\n' +
      'Recently Modified Files:\n' + this.lastModifiedFiles.join(', ');

    const userMessage = 'Fix the build error.';

    try {
      const rawResponse = await this.callLLM(userMessage, systemPrompt);
      const cleanJson = this.cleanJsonOutput(rawResponse);
      const response: LLMResponse = JSON.parse(cleanJson);

      const modifiedPaths: string[] = [];
      for (const file of response.modifiedFiles) {
        this.notifyFileUpdate(file.path, this.stripCodeFences(file.newContent));
        modifiedPaths.push(file.path);
      }

      this.lastModifiedFiles = modifiedPaths;
      console.log('[Self-Correction] Applied fixes.');
    } catch (e) {
      console.error('[Self-Correction] Failed:', e);
    }
  }

  // -------------------------------------------------------------------------
  // LLM gateway — uses PlatformService to attach auth header
  // -------------------------------------------------------------------------

  static async callLLM(
    userMessage: string,
    systemPrompt: string,
    priorMessages: { role: 'user' | 'assistant'; content: string }[] = [],
    signal?: AbortSignal
  ): Promise<string> {
    const result = await this.callLLMWithUsage(userMessage, systemPrompt, priorMessages, signal);
    return result.text;
  }

  static async callLLMWithUsage(
    userMessage: string,
    systemPrompt: string,
    priorMessages: { role: 'user' | 'assistant'; content: string }[] = [],
    signal?: AbortSignal
  ): Promise<{ text: string; tokensInput: number; tokensOutput: number }> {
    try {
      const response = await platformService.callForgeChat({
        model: 'claude-sonnet-4-6',
        max_tokens: 8192,
        system: systemPrompt,
        messages: [
          ...priorMessages,
          { role: 'user' as const, content: userMessage },
        ],
      }, signal);

      const data = await response.json();

      if (data.error) {
        throw new Error(data.error.message || JSON.stringify(data.error));
      }

      if (!data.content || !data.content[0] || !data.content[0].text) {
        console.error('[AIOrchestrator] Unexpected response format:', data);
        return { text: JSON.stringify({ modifiedFiles: [] }), tokensInput: 0, tokensOutput: 0 };
      }

      return {
        text: data.content[0].text,
        tokensInput: data.usage?.input_tokens ?? 0,
        tokensOutput: data.usage?.output_tokens ?? 0,
      };
    } catch (error) {
      // Cancelación: propagar para que el heavy lane la cierre como cancelada,
      // en vez de disfrazarla de "modifiedFiles: []" (que se leería como éxito).
      if (isAbortError(error)) throw error;
      console.error('[AIOrchestrator] Error calling LLM:', error);
      return { text: JSON.stringify({ modifiedFiles: [] }), tokensInput: 0, tokensOutput: 0 };
    }
  }

  // -------------------------------------------------------------------------
  // CAMBIO 1 — Fix dirigido con contexto automático
  //
  // Construye el prompt del botón "Corregir con AI" de un 'preview-runtime-error'
  // con: el error + stack, el CONTENIDO COMPLETO del archivo implicado y hasta 3
  // imports directos de proyecto (relativos/@), priorizando los que aparecen en
  // el stack. Instrucción explícita de fix mínimo. Si el archivo no se resuelve,
  // degrada al comportamiento actual (solo error + stack). El prompt viaja DENTRO
  // del flujo del intent normal — el simple lane lo procesa con su targeting.
  // -------------------------------------------------------------------------

  static buildRuntimeErrorFixPrompt(
    errorInfo: {
      message?: string;
      filename?: string;
      lineno?: number;
      componentName?: string;
      componentStack?: string;
      stack?: string;
    },
    files: Map<string, string>,
    memory: ProjectMemory | null
  ): string {
    const { message, filename, lineno, componentName, componentStack, stack } = errorInfo;
    const where = componentName || filename || 'el preview';

    const MINIMAL_INSTRUCTION =
      'Fix ONLY the reported error with the minimal change. Do not rebuild or ' +
      'rewrite components beyond what the error requires.';

    const header = [
      'Corrige este error de runtime que ocurre en el preview.',
      MINIMAL_INSTRUCTION,
      '',
      `Error: ${message ?? '(sin mensaje)'}`,
      `Ubicación: ${where}${lineno ? `:${lineno}` : ''}`,
      // CAMBIO 2 — dieta del fix-prompt: el stack se recorta a 5 frames útiles.
      // Los frames profundos (runtime de React, bundler) rara vez señalan el bug
      // del usuario y sólo inflan el prompt; los 5 primeros bastan para ubicarlo.
      stack ? `\nStack:\n${this.trimStack(stack)}` : '',
      componentStack ? `\nComponent stack:\n${this.trimStack(componentStack)}` : '',
    ];

    // a. Resolver el archivo implicado.
    const resolvedPath = this.resolveErrorFilePath(errorInfo, files, memory);
    if (!resolvedPath) return header.filter(Boolean).join('\n'); // degradar

    const fileContent = files.get(resolvedPath) ?? '';

    // b. Imports directos de proyecto (máx 3), priorizando los del stack.
    const importPaths = this.resolveDirectProjectImports(resolvedPath, fileContent, files);
    const stackText = `${componentStack ?? ''}\n${stack ?? ''}`;
    const extra = this.prioritizeByStack(importPaths, stackText).slice(0, 3);

    const parts = [
      ...header,
      `\nArchivo implicado (${resolvedPath}) — CONTENIDO COMPLETO:\n${fileContent}`,
    ];
    // CAMBIO 2 — dieta del fix-prompt: los imports que son PRIMITIVAS DEL TEMPLATE
    // (components/motion/*, lib/utils, components/ui/*) casi nunca son la causa del
    // error y su fuente completa es cara. Van como FIRMA (nombre + props del
    // interface) para que el modelo sepa cómo usarlos sin pagar su cuerpo. El
    // archivo objetivo y los imports NO primitivos siguen en contenido completo.
    for (const p of extra) {
      const content = files.get(p) ?? '';
      if (this.isTemplatePrimitive(p)) {
        parts.push(`\nImport (primitiva del template ${p}) — FIRMA:\n${this.extractSignature(content)}`);
      } else {
        parts.push(`\nImport directo (${p}):\n${content}`);
      }
    }
    return parts.filter(Boolean).join('\n');
  }

  /**
   * CAMBIO 2 — ¿es este path una primitiva del template? Son los building blocks
   * que el scaffold provee y que el usuario rara vez rompe: envoltorios de
   * animación (components/motion/*), el helper cn() (lib/utils) y los primitivos
   * shadcn (components/ui/*). Para el fix basta su FIRMA, no su fuente.
   */
  private static isTemplatePrimitive(path: string): boolean {
    return (
      path.startsWith('src/components/motion/') ||
      path.startsWith('src/components/ui/') ||
      path.startsWith('src/lib/utils')
    );
  }

  /**
   * CAMBIO 2 — firma pública de un módulo: sus declaraciones exportadas
   * (function/const/class, sólo la línea de declaración) y los bloques completos
   * de interface/type exportados (donde vive la forma de las props). Extracción
   * determinista por líneas, sin LLM. Da al modelo cómo se LLAMA e INVOCA cada
   * export sin arrastrar su implementación.
   */
  private static extractSignature(content: string): string {
    if (!content.trim()) return '// (módulo vacío)';
    const lines = content.split('\n');
    const out: string[] = [];
    let braceDepth = 0;
    let capturing = false;

    for (const line of lines) {
      if (capturing) {
        out.push(line);
        braceDepth += (line.match(/\{/g)?.length ?? 0) - (line.match(/\}/g)?.length ?? 0);
        if (braceDepth <= 0) { capturing = false; braceDepth = 0; }
        continue;
      }
      const trimmed = line.trim();
      // Bloque interface/type exportado: capturar completo (la forma de las props).
      if (/^export\s+(interface|type)\b/.test(trimmed)) {
        out.push(line);
        braceDepth = (line.match(/\{/g)?.length ?? 0) - (line.match(/\}/g)?.length ?? 0);
        // Un `type X = ...;` de una sola línea no abre llaves: no entra en captura.
        capturing = braceDepth > 0;
        continue;
      }
      // Declaración function/const/class exportada: sólo la firma, sin cuerpo.
      if (/^export\s+(default\s+)?(abstract\s+)?(function|const|let|class)\b/.test(trimmed)) {
        out.push(line.replace(/\s*[{=]\s*$/, '').replace(/\s*=>\s*$/, '').trimEnd());
        continue;
      }
    }

    return out.length > 0 ? out.join('\n') : '// (sin exports detectables)';
  }

  /**
   * CAMBIO 2 — recorta un stack (JS `error.stack` o React componentStack) a los
   * primeros `maxFrames` frames útiles, conservando las líneas de mensaje (no
   * frame) del encabezado. Señala cuántos frames se omitieron.
   */
  private static trimStack(stack: string, maxFrames = 5): string {
    const lines = stack.split('\n');
    const out: string[] = [];
    let frames = 0;
    let dropped = 0;
    for (const line of lines) {
      const isFrame = /^\s*(at\b|in\b)/.test(line);
      if (isFrame) {
        if (frames >= maxFrames) { dropped++; continue; }
        frames++;
      }
      out.push(line);
    }
    if (dropped > 0) out.push(`    … (${dropped} frame(s) más omitidos)`);
    return out.join('\n').trim();
  }

  /**
   * Resuelve el path del archivo que originó el error de runtime. Prioridad:
   * (1) componentName / nombres del componentStack → component_registry de la
   * project memory; (2) fallback: nombre de componente ↔ nombre de archivo en
   * los files; (3) fallback: basename del filename del payload.
   */
  private static resolveErrorFilePath(
    errorInfo: { componentName?: string; componentStack?: string; filename?: string },
    files: Map<string, string>,
    memory: ProjectMemory | null
  ): string | null {
    const { componentName, componentStack, filename } = errorInfo;

    const names: string[] = [];
    if (componentName) names.push(componentName);
    if (componentStack) {
      // React componentStack: líneas tipo "    in Foo (created by Bar)".
      const re = /(?:^|\n)\s*(?:in|at)\s+([A-Z][A-Za-z0-9_]*)/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(componentStack)) !== null) names.push(m[1]);
    }

    // 1. component_registry (nombre → path).
    const registry = memory?.component_registry ?? [];
    for (const name of names) {
      const hit = registry.find(e => e.name === name);
      if (hit && files.has(hit.path)) return hit.path;
    }

    // 2. Fallback: nombre de componente ↔ basename de archivo.
    for (const name of names) {
      for (const path of files.keys()) {
        if (!path.startsWith('src/')) continue;
        const base = path.split('/').pop() ?? '';
        if (base === `${name}.tsx` || base === `${name}.ts` || base === `${name}.jsx`) {
          return path;
        }
      }
    }

    // 3. Fallback: basename del filename del payload (puede venir como URL).
    if (filename) {
      const base = filename.split(/[\\/]/).pop()?.split('?')[0] ?? '';
      if (base && (base.endsWith('.tsx') || base.endsWith('.ts') || base.endsWith('.jsx') || base.endsWith('.js'))) {
        for (const path of files.keys()) {
          if (path === base || path.endsWith('/' + base)) return path;
        }
      }
    }

    return null;
  }

  /**
   * Paths de proyecto (src/…) importados directamente por `content` vía
   * especificadores relativos (./ ../) o alias @/. Un solo nivel, sin recursión.
   * Ignora paquetes npm. Deduplicado, preservando el orden de aparición.
   */
  private static resolveDirectProjectImports(
    fromPath: string,
    content: string,
    files: Map<string, string>
  ): string[] {
    const dir = fromPath.slice(0, fromPath.lastIndexOf('/'));
    const importRe = /import\s+[^'"]*from\s+['"]([^'"]+)['"]/g;
    const out: string[] = [];
    const seen = new Set<string>();
    let m: RegExpExecArray | null;

    while ((m = importRe.exec(content)) !== null) {
      const spec = m[1];
      let base: string | null = null;

      if (spec.startsWith('@/')) {
        base = 'src/' + spec.slice(2);
      } else if (spec.startsWith('./') || spec.startsWith('../')) {
        const parts = dir.split('/');
        for (const seg of spec.split('/')) {
          if (seg === '' || seg === '.') continue;
          if (seg === '..') { parts.pop(); continue; }
          parts.push(seg);
        }
        base = parts.join('/');
      } else {
        continue; // paquete npm
      }
      if (!base) continue;

      for (const suffix of ['', '.tsx', '.ts', '/index.tsx', '.jsx', '.js']) {
        const cand = base + suffix;
        if (files.has(cand) && !seen.has(cand)) {
          seen.add(cand);
          out.push(cand);
          break;
        }
      }
    }
    return out;
  }

  /**
   * Ordena `paths` poniendo primero aquellos cuyo nombre de archivo aparece en
   * el texto del stack (candidatos más probables de estar implicados en el error).
   * Orden estable para el resto.
   */
  private static prioritizeByStack(paths: string[], stackText: string): string[] {
    const inStack = (p: string): boolean => {
      const base = (p.split('/').pop() ?? '').replace(/\.(tsx?|jsx?)$/, '');
      if (!base) return false;
      return new RegExp(`\\b${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(stackText);
    };
    return paths
      .map((p, i) => ({ p, i, hit: inStack(p) }))
      .sort((a, b) => (Number(b.hit) - Number(a.hit)) || (a.i - b.i))
      .map(x => x.p);
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private static looksLikeCode(text: string): boolean {
    const firstLine = text.split('\n').find(l => l.trim().length > 0)?.trim() ?? '';
    const validStart = /^(import\s|export\s|const\s|function\s|type\s|interface\s|\/\/|\/\*|['"]use )/;
    if (!validStart.test(firstLine)) return false;
    if (!/\bexport\b/.test(text)) return false;
    return true;
  }

  private static stripCodeFences(text: string): string {
    const fenced = text.match(/```(?:tsx?|jsx?|typescript|javascript|css|html)?\s*([\s\S]*?)```/);
    if (fenced) return fenced[1].trim();
    return text.trim();
  }

  static sanitizeFileContent(content: string): string {
    return sanitizeFileContent(content);
  }

  /**
   * Extrae un objeto JSON de la respuesta del modelo, con el mismo patrón
   * defensivo que IntentClassifier: fence → llaves más externas → '{}'.
   */
  private static extractJson(text: string): string {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenced) return fenced[1].trim();

    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) return text.slice(start, end + 1);

    return '{}';
  }

  private static cleanJsonOutput(text: string): string {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenced) return fenced[1].trim();

    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end !== -1 && end > start) {
      return text.slice(start, end + 1);
    }

    return text.trim();
  }
}
