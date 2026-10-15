/**
 * Página 404 del sitio generado (2026-10-15, N-C de Samuel): sin IA y sin
 * pasos extra. Usa los tokens del tema (src/theme.css), así sigue la dirección
 * de arte sola, y el texto va en el idioma del brief. Vive dentro del Layout
 * (menú y pie del sitio): la ruta "*" de la plantilla ya está bajo él.
 */

const TEXTS = {
  es: { title: 'Esta página no existe', body: 'Puede que el enlace esté mal escrito o que la página ya no esté aquí.', back: 'Volver al inicio' },
  en: { title: 'This page does not exist', body: 'The link may be mistyped, or the page is no longer here.', back: 'Back to home' },
};

/** 'es' o 'en' a partir de textos del brief (o del pedido). Sin señales claras: 'es'. */
export function detectLanguage(text) {
  const s = ` ${String(text ?? '').toLowerCase()} `;
  const es = (s.match(/[ñ¿¡áéíóú]| (el|la|los|las|de|del|que|para|con|una|tu|sin|y) /g) ?? []).length;
  const en = (s.match(/ (the|and|for|with|your|our|you|to|of|without) /g) ?? []).length;
  return en > es ? 'en' : 'es';
}

/** Contenido de src/pages/NotFound.tsx. */
export function notFoundPage(lang = 'es') {
  const t = TEXTS[lang] ?? TEXTS.es;
  return `import { Link } from "react-router-dom";

// Generada por Wyrd (sin IA) con los tokens del tema: sigue la dirección de arte.
const NotFound = () => {
  return (
    <section className="min-h-[70vh] flex flex-col items-center justify-center px-6 py-24 text-center">
      <p className="font-mono text-xs uppercase tracking-[0.25em] text-[hsl(var(--brand-muted))]">404</p>
      <h1 className="mt-4 font-display text-[clamp(2.5rem,8vw,5.5rem)] leading-[0.95] text-[hsl(var(--brand-fg))]">
        ${t.title}
      </h1>
      <p className="mt-4 max-w-md text-[hsl(var(--brand-muted))]">${t.body}</p>
      <Link
        to="/"
        className="mt-8 inline-block rounded-[var(--radius-button)] px-6 py-3 font-medium bg-[hsl(var(--brand-primary))] text-[hsl(var(--brand-on-primary))] transition-opacity hover:opacity-90"
      >
        ${t.back}
      </Link>
    </section>
  );
};

export default NotFound;
`;
}
