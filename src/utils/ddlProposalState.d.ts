/**
 * Type surface for the plain-JS DDL proposal state resolver
 * (src/utils/ddlProposalState.js). Hand-written so the browser build stays
 * typed while the implementation remains node-test-importable JavaScript —
 * same arrangement as ddlGuard.d.ts, ddlVerdict.d.ts y migrationPath.d.ts.
 */

/** State of one `[DDL_PROPOSED:]` mark. At most one proposal is 'executable'. */
export type ProposalState =
  | 'executable'
  | 'superseded'
  | 'applied'
  | 'failed'
  | 'skipped'
  | 'dismissed';

/** Raw runner verdict carried by a `[DDL_OUTCOME:]` mark (MigrationOutcome). */
export type ProposalOutcome = 'applied' | 'failed' | 'unverified' | 'skipped' | 'dismissed';

export const EXECUTABLE: 'executable';
export const SUPERSEDED: 'superseded';
export const APPLIED: 'applied';
export const FAILED: 'failed';
export const SKIPPED: 'skipped';
export const DISMISSED: 'dismissed';

export const OUTCOME_APPLIED: 'applied';
export const OUTCOME_FAILED: 'failed';
export const OUTCOME_UNVERIFIED: 'unverified';
export const OUTCOME_SKIPPED: 'skipped';
export const OUTCOME_DISMISSED: 'dismissed';

/** One proposal found in the chat history, with its derived state. */
export interface DdlProposal {
  /** Migration paths the proposal covers, in mark order. */
  paths: string[];
  /** Identity of the proposal: `paths.join(',')`. */
  key: string;
  /** Index of the message carrying the `[DDL_PROPOSED:]` mark. */
  messageIndex: number;
  /** Runner verdict once the button ran, else null. */
  outcome: ProposalOutcome | null;
  /** Index of the message carrying the verdict, else null. */
  outcomeMessageIndex: number | null;
  /** Derived state. 'unverified' collapses into 'failed'; see `outcome`. */
  state: ProposalState;
}

/** Minimal shape this module reads off the chat history. */
export interface ProposalSourceMessage {
  role?: string;
  content?: string;
}

/** Trim, keep only `supabase/migrations/*.sql`, dedupe, preserve order. */
export function normalizeProposalPaths(paths: Iterable<string>): string[];

/** ` [DDL_PROPOSED:a,b]` for the assistant message; '' when there are none. */
export function ddlProposedMark(paths: Iterable<string>): string;

/** ` [DDL_OUTCOME:<outcome>:a,b]`; '' when outcome or paths are invalid. */
export function ddlOutcomeMark(outcome: string, paths: Iterable<string>): string;

/** The message text without any DDL mark, for display. */
export function isDdlOutcomeMessage(content: string | null | undefined): boolean;
export function stripDdlMarks(content: string): string;

/** Every proposal in the history, chronologically, with its state. */
export function resolveDdlProposals(messages: ProposalSourceMessage[]): DdlProposal[];

/** The one executable proposal, or null. Call this again at click time. */
export function findExecutableProposal(messages: ProposalSourceMessage[]): DdlProposal | null;

/** True when `proposal` is still THE executable one for the current history. */
export function isStillExecutable(
  messages: ProposalSourceMessage[],
  proposal: { key?: string } | null | undefined
): boolean;

/** What the button writes to the chat after running: user text + closing mark. */
export function buildOutcomeMessage(result: {
  outcome: string;
  paths: Iterable<string>;
  /** Paths of a batch that DID apply before it stopped. */
  appliedPaths?: Iterable<string>;
  /** Tables the schema diff showed touched. */
  tables?: Iterable<string>;
  /** Runner reason, brackets stripped before it reaches the message. */
  reason?: string | null;
  /** Path whose run produced a non-applied verdict. */
  failedPath?: string | null;
}, lang?: 'es' | 'en'): string;

/** True when this per-file verdict stops the batch: anything but 'applied'. */
export function stopsBatch(outcome: string): boolean;
/** Candado sincrónico del Aplicar: un solo lote a la vez por proyecto (un doble clic no lo aplica dos veces). */
export function tryAcquireApply(key: string): boolean;
export function releaseApply(key: string): void;
/** Como !stopsBatch, salvo que un archivo de Wyrd (idempotente) que no cambió el esquema NO frena el lote. */
export function continuesBatch(path: string, result: { outcome?: string; reason?: string | null }): boolean;

/** Migraciones propuestas y no aplicadas según el chat (excluye 'unverified'). */
export function unappliedMigrationPaths(messages: ProposalSourceMessage[]): string[];

/** Paths de la propuesta del turno: la pendiente + las nuevas, sin las borradas. */
export function nextProposalPaths(
  previous: { paths: string[] } | null | undefined,
  modifiedFiles: Iterable<string>,
  removedFiles?: Iterable<string>
): string[];

/** Migraciones que ya no sirven tras este veredicto (sólo supabase/migrations/*.sql). */
export function migrationFilesToRemove(result: {
  outcome: string;
  paths: Iterable<string>;
  appliedPaths?: Iterable<string>;
  reason?: string | null;
}): string[];
