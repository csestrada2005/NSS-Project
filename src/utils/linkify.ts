// Convierte el texto de un mensaje en trozos de texto y enlaces (CRM bloque 3b). Sólo http(s): nada de javascript:, data: ni
// otros esquemas, y el texto nunca se interpreta como HTML (React lo escapa al pintar los trozos).

export type Piece = { type: 'text'; text: string } | { type: 'link'; text: string; href: string };

const URL_RE = /https?:\/\/[^\s<>"']+/gi;
// Signos que casi siempre son de la frase y no de la dirección ("mira https://x.com/a.").
const TRAILING = /[.,;:!?)\]}]+$/;

export function linkify(text: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const start = m.index ?? 0;
    const trail = m[0].match(TRAILING)?.[0] ?? '';
    const url = trail ? m[0].slice(0, -trail.length) : m[0];
    if (start > last) out.push({ type: 'text', text: text.slice(last, start) });
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') out.push({ type: 'link', text: url, href: parsed.href });
      else out.push({ type: 'text', text: url });
    } catch {
      out.push({ type: 'text', text: url });
    }
    if (trail) out.push({ type: 'text', text: trail });
    last = start + m[0].length;
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) });
  return out.length ? out : [{ type: 'text', text }];
}
