/** Type surface for src/utils/formDestination.js (Bloque 3, 2026-11-05). */
import type { BriefQuestion } from './briefQuestions.js';
export type FormDestination = 'email' | 'whatsapp' | 'panel';
export const FORM_DEST_LINE: string;
export function needsFormDestQuestion(prompt: string | undefined): boolean;
export function formDestQuestion(prompt: string | undefined): BriefQuestion;
export function classifyFormAnswer(answer: string | undefined): FormDestination;
export function formDestinationOf(designMd: string | undefined): FormDestination | null;
export function formWithoutDatabase(designMd: string | undefined): boolean;
export function withFormEnv<T extends Record<string, string>>(files: T, ctx: { origin: string | undefined; projectId: string | undefined }): T;
