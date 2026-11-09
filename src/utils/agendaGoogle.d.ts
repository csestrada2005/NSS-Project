/** Type surface for src/utils/agendaGoogle.js (2026-11-09). */
export function agendaWithGoogle(request: string | undefined, designMd: string | undefined): boolean;
export const AGENDA_LINE: string;
export function agendaVerdict(request: string | undefined, designMd: string | undefined): 'google' | 'base' | 'unsure' | null;
export function agendaAnswerOf(designMd: string | undefined): 'google' | 'panel' | null;
export function classifyAgendaAnswer(answer: string | undefined): 'google' | 'panel';
export function needsAgendaQuestion(prompt: string | undefined): boolean;
export function agendaQuestion(prompt: string | undefined): import('./briefQuestions.js').BriefQuestion;
