/** Type surface for src/utils/questionQueue.js (2026-10-18). */
export interface Question { id: string; text: string; action: string; short: string }
export function questionsText(questions: Question[] | undefined): string;
export function resolveAnswers(message: string, questions: Question[] | undefined): {
  answers: { id: string; yes: boolean }[];
  ambiguous: boolean;
  onlyAnswers: boolean;
};
export function nextQueue(open: Question[] | undefined, answeredIds: string[], fresh: Question[]): Question[];
