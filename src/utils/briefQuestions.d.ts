/** Type surface for src/utils/briefQuestions.js (6D-2, 2026-10-28; P2a, 2026-10-29). */
export interface BriefQuestion {
  id: string;
  q: string;
  /** 3 respuestas para «elegir»; vacío para «dato». */
  options: string[];
  /** 'data' = campo libre + «No tengo / no mostrar». Sin `kind` = elegir (como antes de P2a). */
  kind?: 'data';
  /** Una línea: qué define la respuesta en el sitio. */
  why?: string;
  /** La pregunta que más cambia el sitio; si la hay, va primero. */
  key?: true;
  /** Pregunta fija «¿A dónde llega el formulario?» (Bloque 3). */
  formDest?: true;
  /** Pregunta fija «¿fotos de Unsplash?» (sin fotos del cliente). */
  stock?: true;
  /** Pregunta fija «¿Dónde se guardan las citas?» (agenda dudosa). */
  agendaStore?: true;
}
export interface OwnerAnswer { question: string; answer: string; formDest?: true; stock?: true; agendaStore?: true }
export const MAX_QUESTIONS: number;
export const OPTIONS_PER_QUESTION: number;
export const MATERIAL_CHARS: number;
export const NO_DATA: string;
export function questionsSystem(): string;
export function questionsUser(prompt: string, materialNote?: string): string;
export function parseQuestions(text: string): BriefQuestion[];
export function answeredByMaterial(question: string, materialNote: string | undefined | null): boolean;
export function allAnswered(questions: BriefQuestion[] | undefined, answers: string[] | undefined): boolean;
export function answersFor(questions: BriefQuestion[] | undefined, answers: string[] | undefined): OwnerAnswer[];
export function answersLines(owner: OwnerAnswer[] | undefined): string[];
