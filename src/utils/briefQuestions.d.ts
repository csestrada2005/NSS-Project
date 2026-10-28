/** Type surface for src/utils/briefQuestions.js (6D-2, 2026-10-28). */
export interface BriefQuestion { id: string; q: string; options: string[] }
export interface OwnerAnswer { question: string; answer: string }
export const MAX_QUESTIONS: number;
export const OPTIONS_PER_QUESTION: number;
export function questionsSystem(): string;
export function questionsUser(prompt: string, materialNote?: string): string;
export function parseQuestions(text: string): BriefQuestion[];
export function allAnswered(questions: BriefQuestion[] | undefined, answers: string[] | undefined): boolean;
export function answersFor(questions: BriefQuestion[] | undefined, answers: string[] | undefined): OwnerAnswer[];
export function answersLines(owner: OwnerAnswer[] | undefined): string[];
