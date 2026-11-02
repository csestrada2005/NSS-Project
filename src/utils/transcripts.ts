// Transcripts de videollamadas (CRM). Puro: qué archivos se aceptan. El navegador no siempre da el tipo (.vtt y .md llegan
// a menudo vacíos o como application/octet-stream), así que se decide por tipo y, si no sirve, por la extensión.

export const TRANSCRIPT_MAX_BYTES = 10 * 1024 * 1024;
export const TRANSCRIPT_TYPES = ['application/pdf', 'text/plain', 'text/markdown', 'text/vtt'] as const;
export const TRANSCRIPT_ACCEPT = '.pdf,.txt,.md,.markdown,.vtt,application/pdf,text/plain,text/markdown,text/vtt';

const BY_EXTENSION: Record<string, (typeof TRANSCRIPT_TYPES)[number]> = {
  pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', markdown: 'text/markdown', vtt: 'text/vtt',
};

/** El tipo aceptado de un archivo, o null si no se acepta o pesa demasiado. */
export function transcriptMime(file: { name: string; type: string; size: number }): (typeof TRANSCRIPT_TYPES)[number] | null {
  if (file.size <= 0 || file.size > TRANSCRIPT_MAX_BYTES) return null;
  if ((TRANSCRIPT_TYPES as readonly string[]).includes(file.type)) return file.type as (typeof TRANSCRIPT_TYPES)[number];
  const generic = file.type === '' || file.type === 'application/octet-stream';
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  return generic ? BY_EXTENSION[ext] ?? null : null;
}
