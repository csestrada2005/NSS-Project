/**
 * Direcciones de arte v1 (2026-10-14, Fase 1 · bloque 2a). Fuente:
 * https://claude.ai/artifact/UBGmabGyUur5wy6zmtPC4Y (v4, revisada por Samuel).
 *
 * Lo MEDIBLE es código: `theme` se escribe como bloque `@theme` de Tailwind 4 en
 * el index.css del proyecto (el preview lo inyecta como <style type=
 * "text/tailwindcss">; el publicado lo compila tal cual). Toda la escala de
 * radios y de sombras se redefine, así que `rounded-*` / `shadow-*` siguen a la
 * dirección. Lo NO medible (composición, secciones, prohibidos, material)
 * viaja como reglas al pedido, con la versión fijada del proyecto.
 *
 * Los ids son los que ya usa el brief (`design_direction`) y los kits.
 * Los ejes describen el posicionamiento (bloque 2b); los giros de ejemplo NO
 * están aquí a propósito: la IA no debe recibirlos.
 *
 * Al cambiar una dirección: nueva entrada en `versions` (los proyectos con la
 * versión anterior la siguen recibiendo).
 */
import TASTE_FONTS from '../../data/taste/fonts.js';

const RADII = ['xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', '4xl'];
const radiusScale = (values) => Object.fromEntries(RADII.map((k, i) => [k, values[Math.min(i, values.length - 1)]]));

/** Mono para etiquetas cuando la pareja no trae una (1 peso, subconjunto). */
export const LABEL_MONO = { family: 'JetBrains Mono', weight: 400 };
/** Caracteres de las etiquetas mono: el subconjunto que se carga con `text=`. */
export const MONO_TEXT = 'ABCDEFGHIJKLMNOPQRSTUVWXYZÁÉÍÓÚÜÑ0123456789[]()·—–-.,:;/&+#%↓↑→←';

/**
 * Familias permitidas: Google Fonts con subconjunto latino (ñ, acentos, ¿¡),
 * comprobado a mano al armar el catálogo. La prueba vigila que ninguna pareja
 * use una familia fuera de esta lista.
 */
export const ALLOWED_FAMILIES = new Set([
  'Instrument Serif', 'Instrument Sans', 'Cormorant Garamond', 'Work Sans',
  'Unbounded', 'Manrope', 'Big Shoulders Display', 'Barlow',
  'Young Serif', 'Figtree', 'Lora', 'Rubik',
  'Anton', 'Archivo',
  'Geist', 'Geist Mono', 'Schibsted Grotesk', 'IBM Plex Mono',
  'JetBrains Mono',
  // 6D-4c-1: parejas extra (solo v2)
  'Playfair Display', 'Source Sans 3', 'DM Serif Display', 'DM Sans', 'Syne', 'Outfit', 'Marcellus', 'Lato',
  'Fraunces', 'Nunito Sans', 'Caveat', 'Bebas Neue', 'Montserrat', 'Plus Jakarta Sans', 'Poppins', 'Fredoka', 'Baloo 2', 'Archivo Black', 'Oswald', 'IBM Plex Sans', 'Sora', 'Hanken Grotesk',
]);

export const GLOBAL_NEVER = [
  'The usual hero: centered headline + subtitle + two buttons.',
  'A grid of 3 identical cards with an icon inside a colored circle, or a gallery of identical squares.',
  'rounded-lg + shadow on everything.',
  'Purple-to-blue gradients; cream with terracotta; black with a lone acid green without a brand reason.',
  'Inter or Space Grotesk as the "safe" font (only when the brand\'s own material names it is it allowed).',
  'Emojis as icons or markers.',
  'Everything entering the same way (fade-up 24px in 0.6s) in every section.',
  'Invented testimonials, figures, logos, prices, credits or photographers. If there is no real data, that section is NOT generated.',
  'Claims the client never stated: no service, health/diet/regulatory property, figure, price, guarantee or quality promise ("made with care", "fresh ingredients", "since…"). Say only what the request says; when unsure, write a plain sentence about the offer with NO claim.',
  'Sections nobody asked for.',
];

export const TEXT_NEVER = [
  '"Bienvenidos a…", "soluciones integrales", "calidad y compromiso", "llevamos tu negocio al siguiente nivel", "somos líderes", "tu mejor opción", "expertos en…", "comprometidos con la excelencia" (and their English equivalents).',
  'Headlines that would fit any company. Test: if the competitor could use the same headline, rewrite it with something only this business can say.',
];

export const TYPE_RULES = [
  'Headings carry lang="es" when the site is in Spanish.',
  'A giant headline shrinks until its longest word fits (never "ODON-TOLOGÍA"); hyphenation only as a last resort.',
  'Uppercase headings always use line-height ≥ 0.95 (accents like MÉXICO, ÉXITO must not hit the line above). Mask reveals leave room above the text.',
  'Fonts: the project pair only (2 families + optional mono label font with one weight). Never add another font of your own; the one exception is a decorative font the brand\'s own material names, only for small accents.',
  'Light weights (300) only in large headings, never in small text.',
];

export const PRECEDENCE = 'Precedence: an explicit user request > the brand\'s real identity (its real colors, logo, fonts) > this art direction > defaults. ' +
  'Overrides the user asked for are listed in DESIGN.md under "User overrides"; keep them, never "correct" them back.';

/** @type {Record<string, { label: string, versions: Record<string, object> }>} */
export const DIRECTIONS = {
  'editorial-serif': {
    label: 'Editorial',
    versions: {
      1: {
        axes: { price: 'premium', tone: 'serene, cultured; serious', visitor: 'explore and be convinced', density: 'little text, lots of image or type' },
        fonts: [
          { heading: { family: 'Instrument Serif', weights: [400] }, body: { family: 'Instrument Sans', weights: [400, 600] } },
          { heading: { family: 'Cormorant Garamond', weights: [300, 500] }, body: { family: 'Work Sans', weights: [400] } },
        ],
        theme: {
          radius: radiusScale(['0px']), shadows: false,
          ease: 'cubic-bezier(.16,1,.3,1)', enterMs: 1200, hoverMs: 300,
          display: { size: 'clamp(3rem, 14vw, 14rem)', leading: 0.85, tracking: '-0.02em', uppercase: false },
          textWidth: '60ch',
          // Botones (2c): con texto / sólo ícono. El Button del tema y el revisor los usan.
          buttonRadius: '0px', iconButtonRadius: '9999px',
          // Tratamiento de foto (objetos visuales): filtro + duotono del color de marca (0 = sin duotono).
          photo: { filter: 'brightness(0.82) saturate(0.85) contrast(1.05)', duotone: 0, mood: 'any' },
          // Barra de desplazamiento del sitio (2026-10-15): ancho, color y forma de la dirección.
          scrollbar: { width: '8px', thumb: 'fg', radius: '0px' },
        },
        hero: {
          layout: 'bottom-left-shifted',
          rule: 'Giant headline in 2-3 lines, each shifted right, anchored bottom-left over a photo or video dimmed to 40-60%; mono labels in the corners; never centered.',
        },
        composition: [
          'Asymmetric grid: text in 5 columns, image in 7; never two equal columns.',
          'Tall, airy sections; one large sentence between sections as a "quote".',
        ],
        sections: {
          nav: 'One thin line: brand left, 3-5 text links, no colored button.',
          services: 'Numbered list with a rule between rows: big name, one sentence, no icons in circles.',
          about: 'Large vertical photo + text in a narrow column; one highlighted quote in the serif.',
          testimonials: 'One large quote at a time, name as a mono label. Never a card carousel.',
          pricing: 'Typographic table with rules, no cards. The price in the serif.',
          contact: 'Fields with a bottom line only; the button is underlined text with an arrow.',
          gallery: 'Asymmetric: 3 vertical 4:5 on top; below 1 vertical + 1 panoramic 16:9 spanning two columns, both rows ending flush. No corners. On mobile, a swipe strip.',
          footer: 'Huge brand name cropped at the bottom edge + data in mono.',
        },
        never: ['Cards with border, shadow or rounded corners.', 'Icons inside colored circles.', 'Centered headline with two buttons.', 'More than one accent color.'],
        assets: { needs: 'One strong photo or video for the hero + 3-6 photos.', planB: 'Type-only hero with grain; photos replaced by large quotes and figures.' },
        signature: ['firma/Grain', 'firma/GiantHeadline', 'firma/MonoLabel'],
        // Revisor por dirección (2c): qué se permite en el código del sitio.
        lint: { shadows: false, gradients: true, centeredHeadings: false, pureBW: true },
        // Galería y rejilla de tarjetas (2026-10-18, Samuel): forma de la Galería (kit) y si la
        // rejilla de tarjetas admite UNA tarjeta destacada (sólo con foto real, de 3 a 7 tarjetas).
        grids: { gallery: 'asym', feature: true },
        // Recetas obligatorias (2026-10-15): el clasificador sólo agrega, nunca las quita.
        recipes: ['scroll-reveal-interaction'],
      },
    },
  },
  'dark-cinematic': {
    label: 'Cinematográfica',
    versions: {
      1: {
        axes: { price: 'premium or aspirational', tone: 'intense, cold or electric', visitor: 'see the product in action', density: 'little text; a story told in scenes' },
        fonts: [
          { heading: { family: 'Unbounded', weights: [600] }, body: { family: 'Manrope', weights: [400, 500] } },
          { heading: { family: 'Big Shoulders Display', weights: [700] }, body: { family: 'Barlow', weights: [400, 500] } },
        ],
        theme: {
          radius: radiusScale(['6px', '10px', '12px', '16px', '16px', '20px', '24px', '24px']), shadows: 'glow',
          ease: 'cubic-bezier(.65,0,.35,1)', enterMs: 800, hoverMs: 250,
          display: { size: 'clamp(2.75rem, 8vw, 7.5rem)', leading: 0.95, tracking: '-0.03em', uppercase: false },
          textWidth: '48ch',
          // Botones (2c): con texto / sólo ícono. El Button del tema y el revisor los usan.
          buttonRadius: '9999px', iconButtonRadius: '9999px',
          // Tratamiento de foto (objetos visuales): filtro + duotono del color de marca (0 = sin duotono).
          // R-A (2026-10-15): las fotos ya se eligen oscuras; el filtro no las apaga otra vez.
          photo: { filter: 'brightness(0.9) saturate(0.9) contrast(1.1)', duotone: 0, mood: 'dark' },
          // Barra de desplazamiento del sitio (2026-10-15): ancho, color y forma de la dirección.
          scrollbar: { width: '8px', thumb: 'primary', radius: '9999px' },
        },
        hero: {
          layout: 'center-scene',
          rule: 'Full-screen dark scene: the product (or the core idea) glows at the CENTER, the headline sits low and centered under it, revealed by mask; floating glass nav on top; pill CTA with glow. Nothing overlaps the fixed nav. Skippable intro only on the home page. If the hero is a SEQUENCE of scenes, use ScrollScenes: each scene carries its own title under its own visual; never one headline pinned over every scene.',
        },
        composition: [
          'Desktop only: the hero may advance in 3-5 scroll scenes (with a skip button).',
          'Full-width bands alternating media and text; transitions by mask, not "slide up".',
        ],
        sections: {
          nav: 'Floating glass bar (one single blurred layer) that compacts on scroll; CTA in the accent.',
          services: 'Full-screen bands, one per service, with its image or scene; never a grid of 3 cards.',
          about: 'Manifesto: a huge sentence revealed word by word on a dark background.',
          testimonials: 'Figures or logos in a marquee; one quote at a time with glow.',
          pricing: '2-3 plans; the recommended one with an accent border and glow, the others without background.',
          contact: 'One single glass panel over a scene; fields glow on focus.',
          gallery: 'Full-screen panels following each other on scroll (desktop) with a dark vignette; on mobile, a swipe strip without scenes.',
          footer: 'Dark, the accent as a thin line and a big final CTA.',
        },
        never: ['Pure black or pure white surfaces (unless they are the brand\'s real colors).', 'Several glass/blur layers stacked.', 'Scroll scenes on mobile.', 'Purple-to-blue gradient.'],
        assets: { needs: 'App screens, video, or product photos on a clean background.', planB: 'Scenes made of type and light only (accent gradients, glow).' },
        performance: 'Main content ≤ 2.5s on a mid-range phone on 4G; at most 1 blurred layer at a time; video ≤ 3MB with a poster image.',
        mobile: 'Below 1024px or on touch: no scroll scenes and no custom cursor; stacked sections with simple fades; intro ≤ 1.5s.',
        signature: ['firma/Intro', 'firma/Cursor', 'firma/Grain', 'firma/GiantHeadline', 'firma/MonoLabel'],
        // Revisor por dirección (2c): qué se permite en el código del sitio.
        lint: { shadows: true, gradients: true, centeredHeadings: true, pureBW: false },
        // Galería y rejilla de tarjetas (2026-10-18, Samuel): forma de la Galería (kit) y si la
        // rejilla de tarjetas admite UNA tarjeta destacada (sólo con foto real, de 3 a 7 tarjetas).
        grids: { gallery: 'panels', feature: false },
        // Recetas obligatorias (2026-10-15): el clasificador sólo agrega, nunca las quita.
        recipes: ['high-fidelity-motion-system', 'scroll-reveal-interaction'],
        // Orden de medios DENTRO de escenas (película de producto): ilustración antes que foto de banco.
        mediaOrder: { scene: ['device-frame', 'product-illustration', 'tell', 'icon', 'photo', 'svg-illustration'] },
      },
    },
  },
  'soft-organic': {
    label: 'Orgánica',
    versions: {
      1: {
        axes: { price: 'accessible', tone: 'warm, close; playful without excess', visitor: 'trust and contact calmly', density: 'medium text, lots of photos of people and places' },
        fonts: [
          { heading: { family: 'Young Serif', weights: [400] }, body: { family: 'Figtree', weights: [400, 600] } },
          { heading: { family: 'Lora', weights: [500] }, body: { family: 'Rubik', weights: [400] } },
        ],
        theme: {
          radius: radiusScale(['6px', '10px', '16px', '24px', '24px', '28px', '32px', '40px']), shadows: 'soft',
          ease: 'cubic-bezier(.22,1,.36,1)', enterMs: 700, hoverMs: 300,
          display: { size: 'clamp(2.5rem, 6vw, 5.5rem)', leading: 1.05, tracking: '-0.01em', uppercase: false },
          textWidth: '62ch',
          // Botones (2c): con texto / sólo ícono. El Button del tema y el revisor los usan.
          buttonRadius: '9999px', iconButtonRadius: '9999px',
          // Tratamiento de foto (objetos visuales): filtro + duotono del color de marca (0 = sin duotono).
          photo: { filter: 'saturate(1.05) sepia(0.08)', duotone: 0, mood: 'any' },
          // Barra de desplazamiento del sitio (2026-10-15): ancho, color y forma de la dirección.
          scrollbar: { width: '10px', thumb: 'primary', radius: '9999px' },
        },
        hero: {
          layout: 'split-soft-media',
          rule: 'Text on the left (headline, one line, pill CTA in the primary color); on the right a large photo in a soft rounded shape over a soft color field; never centered over a photo.',
        },
        composition: [
          'Soft color backgrounds per section instead of rules; generous corners.',
          'Elements that "float" slightly on hover; nothing abrupt.',
        ],
        sections: {
          nav: 'Light bar with the CTA as a pill in the primary color.',
          services: 'Blocks with soft color backgrounds and photo, of different sizes; not 3 identical cards.',
          about: 'Real photo of the team or the place + warm first-person text.',
          testimonials: 'With photo or initial in a circle, conversational text.',
          pricing: 'Packages with soft backgrounds, the recommended one filled with the primary color.',
          contact: 'Large rounded fields; map in view; WhatsApp only if the brief has a number.',
          gallery: 'The 3 + (1 + 2) layout with 24px corners and a soft reveal (scale 1.02 → 1, 80ms stagger); on mobile, a strip that auto-advances and pauses on touch.',
          footer: 'Soft color background, clear hours and address.',
        },
        never: ['Cream #F4F1EA with terracotta and a display serif (the AI look) — unless those are the brand\'s real colors.', 'Gray 1px borders around blocks.', 'Stock photos of people smiling at the camera.', 'Square corners mixed with rounded ones.'],
        assets: { needs: 'Warm photos of people or the place (the client\'s, better than stock).', planB: 'Soft shapes and color fields with line icons; stock photos only of places, never "people smiling".' },
        signature: ['firma/Cursor', 'firma/Grain'],
        // Revisor por dirección (2c): qué se permite en el código del sitio.
        lint: { shadows: true, gradients: true, centeredHeadings: true, pureBW: true },
        // Galería y rejilla de tarjetas (2026-10-18, Samuel): forma de la Galería (kit) y si la
        // rejilla de tarjetas admite UNA tarjeta destacada (sólo con foto real, de 3 a 7 tarjetas).
        grids: { gallery: 'asym', feature: true },
        // Recetas obligatorias (2026-10-15): el clasificador sólo agrega, nunca las quita.
        recipes: ['scroll-reveal-interaction'],
      },
    },
  },
  'bold-geometric': {
    label: 'Geométrica',
    versions: {
      1: {
        axes: { price: 'accessible or volume', tone: 'direct, forceful; serious or playful', visitor: 'understand quickly what you offer', density: 'little text, figures and short messages' },
        fonts: [
          { heading: { family: 'Anton', weights: [400] }, body: { family: 'Archivo', weights: [400, 700] } },
          // Pareja B: una sola familia variable en dos papeles (titular condensado + texto).
          { heading: { family: 'Archivo', weights: [800], width: 62 }, body: { family: 'Archivo', weights: [400] } },
        ],
        theme: {
          radius: radiusScale(['0px']), shadows: false,
          ease: 'cubic-bezier(.7,0,.3,1)', enterMs: 300, hoverMs: 150,
          display: { size: 'clamp(3.5rem, 12vw, 12rem)', leading: 0.95, tracking: '-0.01em', uppercase: true },
          textWidth: '40ch',
          // Botones (2c): con texto / sólo ícono. El Button del tema y el revisor los usan.
          buttonRadius: '0px', iconButtonRadius: '0px',
          // Tratamiento de foto (objetos visuales): filtro + duotono del color de marca (0 = sin duotono).
          // R8a (2026-10-28): antes grayscale(1) + duotono .85 en TODA foto (el rojo del producto del cliente salía gris); ahora un tratamiento que no le quita su color.
          photo: { filter: 'saturate(0.7) contrast(1.12)', duotone: 0.3, mood: 'any' },
          // Barra de desplazamiento del sitio (2026-10-15): ancho, color y forma de la dirección.
          scrollbar: { width: '12px', thumb: 'fg', radius: '0px' },
        },
        hero: {
          layout: 'color-block-uppercase',
          rule: 'Solid nav bar; below it a block in the primary color with the uppercase headline almost the full width; the photo as a hard rectangle (no corners) overlapping the block; a marquee strip with the brand at the bottom.',
        },
        composition: [
          'Visible, hard grid; sections as alternating color blocks.',
          'A marquee between sections with the main message.',
        ],
        sections: {
          nav: 'Solid color bar, links in condensed uppercase.',
          services: 'Grid of blocks with a huge number; the block inverts its colors on hover.',
          about: 'Giant figures (only real ones) + short text.',
          testimonials: 'Quote in uppercase inside a color block.',
          pricing: 'Columns with 2px borders, huge condensed price.',
          contact: 'Fields with 2px borders, solid rectangular button.',
          gallery: 'Hard grid of rectangles with 2px gaps; photos in brand-color duotone or black and white.',
          footer: 'Color block with the giant brand name.',
        },
        never: ['Rounded corners or soft shadows.', 'Gradients.', 'Long text in the condensed face (headings only).', 'More than two block colors.'],
        assets: { needs: 'Little: works with type and color.', planB: 'Its natural form; photos only if they are the client\'s.' },
        signature: ['firma/GiantHeadline', 'firma/MonoLabel', 'firma/Cursor'],
        // Revisor por dirección (2c): qué se permite en el código del sitio.
        lint: { shadows: false, gradients: false, centeredHeadings: true, pureBW: true },
        // Galería y rejilla de tarjetas (2026-10-18, Samuel): forma de la Galería (kit) y si la
        // rejilla de tarjetas admite UNA tarjeta destacada (sólo con foto real, de 3 a 7 tarjetas).
        grids: { gallery: 'hard', feature: false },
        // Recetas obligatorias (2026-10-15): el clasificador sólo agrega, nunca las quita.
        recipes: ['scroll-reveal-interaction'],
      },
    },
  },
  'minimal-swiss': {
    label: 'Suiza',
    versions: {
      1: {
        axes: { price: 'premium or professional', tone: 'cold, precise; serious', visitor: 'compare and decide with data', density: 'high text, ordered information' },
        fonts: [
          { heading: { family: 'Geist', weights: [400, 600] }, body: { family: 'Geist', weights: [400, 600] }, mono: { family: 'Geist Mono', weight: 400 } },
          { heading: { family: 'Schibsted Grotesk', weights: [400, 600] }, body: { family: 'Schibsted Grotesk', weights: [400, 600] }, mono: { family: 'IBM Plex Mono', weight: 400 } },
        ],
        theme: {
          radius: radiusScale(['2px']), shadows: false,
          ease: 'cubic-bezier(.2,0,0,1)', enterMs: 0, hoverMs: 150,
          display: { size: 'clamp(2.25rem, 5vw, 4.5rem)', leading: 1.05, tracking: '-0.02em', uppercase: false },
          textWidth: '66ch',
          // Botones (2c): con texto / sólo ícono. El Button del tema y el revisor los usan.
          buttonRadius: '2px', iconButtonRadius: '9999px',
          // Tratamiento de foto (objetos visuales): filtro + duotono del color de marca (0 = sin duotono).
          photo: { filter: 'none', duotone: 0, mood: 'any' },
          // Barra de desplazamiento del sitio (2026-10-15): ancho, color y forma de la dirección.
          scrollbar: { width: '6px', thumb: 'fg', radius: '0px' },
        },
        hero: {
          layout: 'grid-data',
          rule: 'Headline aligned left over 7 of 12 grid columns; key data the project really has (phone, city, hours) in mono in a narrow right column separated by 1px rules — if it has none, no right column: the headline takes more columns and nothing shows a placeholder; nav as one line with a small CTA in the signal color.',
        },
        composition: [
          'Everything aligned to the grid; 1px rules separate; lots of white space.',
          'No entrance animations; only hover transitions.',
        ],
        sections: {
          nav: 'One line with brand, links and a CTA in the signal color.',
          services: 'Table or list in columns with mono headers.',
          about: 'Text in two grid columns + data in mono.',
          testimonials: 'As a list, with role and company in mono.',
          pricing: 'Comparison table with 1px rules.',
          contact: 'Form on the grid, labels above in mono.',
          gallery: 'Photos aligned to the 12-column grid, same proportions per row, captions in mono (place, year).',
          footer: 'Columns of links aligned to the grid.',
        },
        never: ['Centered text.', 'Shadows, gradients or photo backgrounds behind text.', 'Decorative icons.', 'More than one color besides white and ink.'],
        assets: { needs: 'Little: works with type and data.', planB: 'Its natural form.' },
        signature: ['firma/MonoLabel', 'firma/GiantHeadline'],
        // Revisor por dirección (2c): qué se permite en el código del sitio.
        lint: { shadows: false, gradients: false, centeredHeadings: false, pureBW: true },
        // Galería y rejilla de tarjetas (2026-10-18, Samuel): forma de la Galería (kit) y si la
        // rejilla de tarjetas admite UNA tarjeta destacada (sólo con foto real, de 3 a 7 tarjetas).
        grids: { gallery: 'rows', feature: false },
        // Recetas obligatorias (2026-10-15): el clasificador sólo agrega, nunca las quita.
        recipes: [],
      },
    },
  },
  // 6D-4c-2b (2026-10-29): dirección nueva, nace en la v2 (la v1 solo es la fuente de la que el bucle de abajo arma la v2; ningún proyecto la usa).
  // Tono de Priority / Clínica SER: letra pesada + humanista, mucho blanco, ilustración lineal. Copia el TONO, nunca el material de un cliente.
  'warm-institutional': {
    label: 'Institucional cálida',
    versions: {
      1: {
        axes: { price: 'professional or accessible', tone: 'warm, trustworthy; calm and serious', visitor: 'trust the institution and decide', density: 'medium text, lots of white space, line illustration' },
        fonts: [
          { heading: { family: 'Montserrat', weights: [700] }, body: { family: 'Nunito Sans', weights: [400, 600] } },
          { heading: { family: 'Plus Jakarta Sans', weights: [700] }, body: { family: 'Source Sans 3', weights: [400, 600] } },
        ],
        theme: {
          radius: radiusScale(['4px', '8px', '12px']), shadows: false,
          ease: 'cubic-bezier(.22,1,.36,1)', enterMs: 400, hoverMs: 200,
          display: { size: 'clamp(2.25rem, 5vw, 4.5rem)', leading: 1.1, tracking: '-0.01em', uppercase: false },
          textWidth: '64ch',
          buttonRadius: '8px', iconButtonRadius: '8px',
          photo: { filter: 'none', duotone: 0, mood: 'any' },
          scrollbar: { width: '8px', thumb: 'primary', radius: '4px' },
        },
        hero: {
          layout: 'split-soft-media',
          rule: 'Text on the left (heavy headline in 2-3 lines, one calm supporting line, one solid CTA in the primary color); on the right a real photo of the team or the place in a rectangle with medium corners, or a LINE illustration the client supplied — if there is neither, a color field in the brand color with a line icon, never a stock photo of people; lots of white space; never centered over a photo.',
        },
        composition: [
          'Mostly white surfaces; one soft tint of the brand color to separate sections; no heavy borders.',
          'Line illustrations and line icons share one stroke width; they explain, they do not decorate.',
        ],
        sections: {
          nav: 'White bar with the logo, 4-5 links and one solid CTA in the primary color.',
          services: 'Areas as rows or a short list with a line illustration or icon each; not a wall of identical cards.',
          about: 'Real photo of the team or the place + calm first-person-plural text; facts only the client gave.',
          testimonials: 'Short quotes with name and role, no stars.',
          pricing: 'Plain table or packages on white with one highlighted in the brand tint.',
          contact: 'Form beside the data (address, hours, phone), map in view.',
          gallery: 'Photos on a clean grid, same proportions, short captions.',
          footer: 'White or very light tint, columns of links, hours and address.',
        },
        never: ['Photo backgrounds behind text.', 'Gradients and shadows.', 'Stock photos of people smiling at the camera.', 'Dark surfaces (unless they are the brand\'s real colors).', 'More than two brand colors in one section.'],
        assets: { needs: 'Real photos of the team and the place, or line illustrations the client supplied.', planB: 'White space, color fields in the brand tint and line icons; no stock people.' },
        signature: [],
        lint: { shadows: false, gradients: false, centeredHeadings: true, pureBW: true },
        grids: { gallery: 'rows', feature: false },
        recipes: [],
      },
    },
  },
  // 6D-4c-2c (2026-10-29): dirección nueva (nace en la v2, como warm-institutional). Tono de Papachoa: hecha a mano y tierna.
  // Copia el TONO, nunca el material (los pajaritos y dibujos son de ese cliente). Condiciones de Samuel: fondo en el color de la
  // marca (nunca crema con serif), letra manuscrita SOLO en acentos (el rol `font-mono` lo ocupa Caveat), dibujos SOLO si el cliente los subió.
  'handmade-tender': {
    label: 'Hecha a mano y tierna',
    versions: {
      1: {
        axes: { price: 'accessible', tone: 'tender, playful, handmade; warm without being cutesy', visitor: 'feel the care behind it and choose', density: 'medium text, color fields, photos of the product or the maker' },
        fonts: [
          { heading: { family: 'Fredoka', weights: [500] }, body: { family: 'Nunito Sans', weights: [400, 600] }, mono: { family: 'Caveat', weight: 600, full: true } },
          { heading: { family: 'Baloo 2', weights: [600] }, body: { family: 'Figtree', weights: [400, 600] }, mono: { family: 'Caveat', weight: 600, full: true } },
        ],
        theme: {
          radius: radiusScale(['8px', '14px', '22px', '30px', '30px', '36px', '44px', '56px']), shadows: false,
          ease: 'cubic-bezier(.34,1.3,.64,1)', enterMs: 500, hoverMs: 250,
          display: { size: 'clamp(2.5rem, 6vw, 5rem)', leading: 1.05, tracking: '0', uppercase: false },
          textWidth: '60ch',
          buttonRadius: '9999px', iconButtonRadius: '9999px',
          photo: { filter: 'saturate(1.08)', duotone: 0, mood: 'any' },
          scrollbar: { width: '10px', thumb: 'primary', radius: '9999px' },
        },
        hero: {
          layout: 'split-soft-media',
          rule: 'A field in the BRAND color (never cream, never a serif); headline in the rounded sans on the left, one short handwritten note (font-mono, a few words) near the photo or the CTA; on the right the client\'s photo of the product or the maker in a very rounded frame. No drawings, doodles or hand-made illustrations unless the client uploaded them — without them the warmth comes from color, round shapes and the handwritten note.',
        },
        composition: [
          'Each section sits on a field of the brand color or one of its tints; shapes are round and a little uneven in size.',
          'The handwritten font (font-mono) is ONLY for short accents: a note, a label, a price tag, a few words; never a headline, a paragraph or a button.',
        ],
        sections: {
          nav: 'Brand-color bar with the logo, a few links and a pill CTA.',
          services: 'Rounded blocks in brand tints, different sizes, each with the client\'s photo and a short handwritten note; not 3 identical cards.',
          about: 'Photo of the maker or the workshop + warm first-person text; only facts the client gave.',
          testimonials: 'Quotes in rounded bubbles with the first name; the handwritten font only for the name.',
          pricing: 'Round packages in tints, the recommended one filled with the primary color.',
          contact: 'Large rounded fields, a handwritten note beside the button; map in view.',
          gallery: 'Photos in rounded frames of different sizes, short handwritten captions.',
          footer: 'Brand-color field, clear hours and address, a handwritten closing line.',
        },
        never: ['Cream or ivory backgrounds with a serif (the AI "artisan" look) — unless they are the brand\'s real colors.', 'Drawings, doodles, birds, hearts or hand-made illustrations the client did not upload.', 'The handwritten font in headlines, paragraphs or buttons.', 'Gradients and heavy shadows.', 'Square corners.'],
        assets: { needs: 'The client\'s photos of the product or the maker, and any drawings or patterns they made.', planB: 'Color fields in the brand color, round shapes and the handwritten accent; photos only of the product or the place; no drawings.' },
        signature: ['firma/Grain'],
        lint: { shadows: false, gradients: false, centeredHeadings: true, pureBW: true, accentOnly: true, noDrawings: true },
        grids: { gallery: 'asym', feature: true },
        recipes: [],
      },
    },
  },
  // 6D-4c-2d (2026-10-29): dirección nueva (nace en la v2). Tono de Spicy: callejera maximalista. Copia el TONO, nunca el material
  // (los estampados, frases y fotos son del cliente). SOLO se ofrece con material fuerte (2+ fotos de producto; los estampados entran con 6D-5).
  'street-maximalist': {
    label: 'Callejera maximalista',
    versions: {
      1: {
        axes: { price: 'accessible or volume', tone: 'loud, playful, street; saturated and crowded on purpose', visitor: 'feel the vibe and buy', density: 'little text; a collage of product and prints' },
        fonts: [
          { heading: { family: 'Archivo Black', weights: [400] }, body: { family: 'Rubik', weights: [400, 500] } },
          { heading: { family: 'Oswald', weights: [700] }, body: { family: 'Work Sans', weights: [400, 600] } },
        ],
        theme: {
          radius: radiusScale(['0px', '6px', '14px', '24px']), shadows: false,
          ease: 'cubic-bezier(.3,1.4,.5,1)', enterMs: 350, hoverMs: 150,
          display: { size: 'clamp(3rem, 9vw, 8rem)', leading: 0.92, tracking: '-0.01em', uppercase: true },
          textWidth: '52ch',
          buttonRadius: '6px', iconButtonRadius: '6px',
          photo: { filter: 'saturate(1.25) contrast(1.05)', duotone: 0, mood: 'any' },
          scrollbar: { width: '12px', thumb: 'primary', radius: '0px' },
        },
        hero: {
          layout: 'color-block-uppercase',
          rule: 'A saturated field of the brand color; a huge uppercase headline cropped by the edges; the client\'s product photos (and prints, if they supplied them) cut out and overlapped like stickers with small rotations; one marquee strip with a short phrase. Everything visual comes from the client\'s material — never a stock photo or an invented pattern.',
        },
        composition: [
          'Crowded on purpose: overlapping layers, stickers, strips and big type; but ONE focal point per screen.',
          'Saturated colors only, taken from the brand and the client\'s prints; contrast between neighbors stays high.',
        ],
        sections: {
          nav: 'Solid color bar, uppercase links, a sticker-like CTA.',
          services: 'Overlapping blocks in strong colors with the client\'s product photo each; uneven sizes and slight rotations.',
          about: 'Big statement in the brand font + one photo; short.',
          testimonials: 'Quotes on colored stickers, uppercase names.',
          pricing: 'Bold boxes with hard borders; the best deal as a sticker.',
          contact: 'Big fields with hard borders; WhatsApp or the main action first.',
          gallery: 'Collage of the client\'s photos with different sizes and overlaps.',
          footer: 'Saturated color field, big brand name, links in uppercase.',
        },
        never: ['Stock photos or generic illustrations as the main visual.', 'Pastel or muted palettes.', 'Prints, patterns or phrases that belong to another brand.', 'More than three type styles.', 'Symmetric centered layouts with everything aligned.'],
        assets: { needs: 'Strong client material: several product photos and/or prints and patterns.', planB: 'None: this direction is only offered when the client has strong material.', requiresStrongMaterial: true },
        signature: ['firma/GiantHeadline', 'firma/Cursor'],
        lint: { shadows: true, gradients: true, centeredHeadings: true, pureBW: true },
        grids: { gallery: 'hard', feature: false },
        recipes: [],
      },
    },
  },
};

// 6D-4b-2 (2026-10-28): versión 2. Misma identidad que la 1 (letras, tema, portada, reglas de lint), pero ya NO dicta la forma de cada sección:
// conserva solo el menú y el pie (identidad de la dirección) y a cambio trae el ORDEN DE PREFERENCIA entre las formas de la caja común
// (src/utils/sectionForms.js). Los proyectos existentes quedan en `@1` con su texto de secciones intacto.
const SECTION_PREFS = {
  'editorial-serif': ['numbered_list', 'photo_text', 'big_quote', 'big_phrase', 'table', 'timeline', 'steps_inline', 'bands', 'gallery', 'plans', 'accordion', 'map_data', 'form', 'tool', 'logo_strip', 'uneven_blocks', 'equal_cards'],
  'dark-cinematic': ['bands', 'big_phrase', 'steps_inline', 'gallery', 'photo_text', 'big_quote', 'logo_strip', 'plans', 'timeline', 'map_data', 'form', 'tool', 'accordion', 'table', 'numbered_list', 'uneven_blocks', 'equal_cards'],
  'soft-organic': ['uneven_blocks', 'photo_text', 'steps_inline', 'gallery', 'big_quote', 'plans', 'bands', 'equal_cards', 'map_data', 'form', 'accordion', 'timeline', 'big_phrase', 'numbered_list', 'table', 'tool', 'logo_strip'],
  'bold-geometric': ['equal_cards', 'numbered_list', 'big_phrase', 'bands', 'table', 'plans', 'steps_inline', 'big_quote', 'logo_strip', 'uneven_blocks', 'timeline', 'form', 'map_data', 'accordion', 'gallery', 'photo_text', 'tool'],
  'street-maximalist': ['bands', 'big_phrase', 'logo_strip', 'equal_cards', 'gallery', 'uneven_blocks', 'plans', 'steps_inline', 'numbered_list', 'big_quote', 'photo_text', 'table', 'form', 'map_data', 'timeline', 'accordion', 'tool'],
  'handmade-tender': ['uneven_blocks', 'photo_text', 'steps_inline', 'gallery', 'big_quote', 'plans', 'bands', 'equal_cards', 'map_data', 'form', 'accordion', 'timeline', 'big_phrase', 'numbered_list', 'table', 'tool', 'logo_strip'],
  'warm-institutional': ['photo_text', 'steps_inline', 'equal_cards', 'plans', 'accordion', 'numbered_list', 'big_quote', 'map_data', 'form', 'timeline', 'table', 'gallery', 'bands', 'logo_strip', 'tool', 'big_phrase', 'uneven_blocks'],
  'minimal-swiss': ['table', 'numbered_list', 'steps_inline', 'timeline', 'photo_text', 'plans', 'accordion', 'map_data', 'form', 'tool', 'big_phrase', 'big_quote', 'equal_cards', 'bands', 'logo_strip', 'gallery', 'uneven_blocks'],
};
const NO_ROUNDED = new Set(['editorial-serif', 'bold-geometric']);
// 6D-4c-1: la v2 suma parejas de letras (las 2 de la v1 siguen en los índices 0 y 1: los proyectos guardados no cambian).
// Un titular distinto por dirección; máximo 3 pesos por pareja (lo vigila directions.test.js).
const W = (family, weights) => ({ family, weights });
const EXTRA_FONTS = {
  'editorial-serif': [
    { heading: W('Playfair Display', [500]), body: W('Source Sans 3', [400, 600]) },
    { heading: W('DM Serif Display', [400]), body: W('DM Sans', [400, 500]) },
  ],
  'dark-cinematic': [
    { heading: W('Syne', [700]), body: W('Outfit', [400]) },
    { heading: W('Marcellus', [400]), body: W('Lato', [300, 400]) },
  ],
  'soft-organic': [
    { heading: W('Fraunces', [500]), body: W('Nunito Sans', [400, 600]) },
    { heading: W('Caveat', [600]), body: W('Lato', [400, 700]) },
  ],
  'bold-geometric': [
    { heading: W('Bebas Neue', [400]), body: W('Rubik', [400, 500]) },
    { heading: W('Poppins', [700]), body: W('Nunito Sans', [400]) },
    { heading: W('Outfit', [700]), body: W('Source Sans 3', [400]) },
  ],
  'warm-institutional': [
    { heading: W('Figtree', [700]), body: W('Lato', [400, 700]) },
  ],
  'minimal-swiss': [
    { heading: W('IBM Plex Sans', [400, 600]), body: W('IBM Plex Sans', [400, 600]), mono: { family: 'IBM Plex Mono', weight: 400 } },
    { heading: W('Sora', [600]), body: W('Source Sans 3', [400]) },
    { heading: W('Hanken Grotesk', [400, 600]), body: W('Hanken Grotesk', [400, 600]) },
  ],
};
// 6D-L1: las parejas de Google Fonts de Taste Skill (ya filtradas por latino en scripts/importTaste.mjs) se suman a la MISMA lista,
// con el mismo filtro que las nuestras: titular único por dirección, máximo 3 pesos, sin Inter/Space Grotesk, sin repetir pareja.
const TASTE_CLASS_TO_DIRECTION = {
  'grotesk-tight': 'minimal-swiss', 'grotesk-light': 'minimal-swiss',
  'condensed-heavy': 'street-maximalist', 'extended-heavy': 'bold-geometric', 'heavy-black': 'bold-geometric',
  geometric: 'warm-institutional', 'serif-display': 'dark-cinematic', 'serif-light-large': 'dark-cinematic',
  'serif-text': 'soft-organic', slab: 'warm-institutional',
};
function addTasteFonts() {
  const taken = new Set();
  const pairKeys = new Set();
  const all = [...Object.values(DIRECTIONS).flatMap((d) => d.versions[1].fonts), ...Object.values(EXTRA_FONTS).flat()];
  for (const p of all) { taken.add(p.heading.family); pairKeys.add(`${p.heading.family}|${p.body.family}`); }
  for (const t of TASTE_FONTS) {
    const id = TASTE_CLASS_TO_DIRECTION[t.class];
    const h = t.heading.family, b = t.body.family;
    if (!id || taken.has(h) || pairKeys.has(`${h}|${b}`) || /^(Inter|Space Grotesk)$/.test(h + b)) continue;
    const hw = t.heading.weights.slice(0, 2);
    const used = new Set(h === b ? hw : []);
    const bw = [];
    for (const w of t.body.weights) { if (bw.length === 0 || used.has(w) || used.size + (h === b ? 0 : bw.length) < 3) { bw.push(w); used.add(w); } }
    const total = h === b ? new Set([...hw, ...bw]).size : hw.length + bw.length;
    if (total > 3) bw.length = Math.max(1, 3 - (h === b ? 0 : hw.length));
    taken.add(h); pairKeys.add(`${h}|${b}`);
    ALLOWED_FAMILIES.add(h); ALLOWED_FAMILIES.add(b);
    (EXTRA_FONTS[id] ??= []).push({ heading: W(h, hw), body: W(b, bw) });
  }
}
addTasteFonts();
for (const [id, d] of Object.entries(DIRECTIONS)) {
  const { sections, ...rest } = d.versions[1];
  // 6D-4b-3: sus prohibidos de esquinas redondeadas pasan de texto a regla del revisor (solo v2; los @1 no cambian).
  const lint = NO_ROUNDED.has(id) ? { ...rest.lint, rounded: false } : rest.lint;
  d.versions[2] = { ...rest, lint, fonts: [...rest.fonts, ...(EXTRA_FONTS[id] ?? [])], chrome: { nav: sections.nav, footer: sections.footer }, sectionPrefs: SECTION_PREFS[id] };
}

export const CURRENT_VERSION = 2;

/** Alto del menú fijo: el Header lo usa y lo que va arriba en la portada lo respeta (2c). */
export const HEADER_H = '4.5rem';

/**
 * Revisor por dirección (2c, 2026-10-15): reglas para TODAS las direcciones.
 * Las de cada dirección viven en `versions[n].lint`.
 */
export const GLOBAL_LINT = {
  forbiddenFonts: ['Inter', 'Space Grotesk'],
  emojis: true,
  paletteClasses: true,
  handColors: true,
  headerTop: true,
  divDrawings: 'warn',
  // Objetos visuales (2026-10-15): toda foto con BrandPhoto; DeviceFrame sólo con capturas del cliente.
  photoTreatment: true,
  deviceFrameScreenshots: true,
  // 2026-10-15 (check de Parkeame c3eb58e4): formularios que fingen enviar y escenas en capa fija.
  fakeForms: true,
  sceneFixedLayer: true,
  // Ilustración de producto: estilizada (sin datos que parezcan reales) y sólo con funciones del cliente.
  simulatedData: true,
  illustrationFeatures: true,
  // 2026-10-15 (check de Parkeame 19a1655f): fotos apagadas con opacidad y visuales
  // del hero tan altos que empujan el título fuera de la pantalla.
  fadedPhotos: true,
  heroFit: true,
  // K2 (2026-10-16): datos del negocio reales o pendientes — pendientes a mano,
  // valores de ejemplo, enlaces de contacto a mano, corchetes en MonoLabel y
  // indicadores de scroll.
  siteFacts: true,
  // 2026-10-16 (Pan de Casa): indicador de scroll por construcción (rebote,
  // flecha/chevron hacia abajo, texto "scroll") y velo en el hero con foto.
  noScrollHint: true,
  photoVeil: true,
};

/**
 * Rasgos fuertes de cada dirección (2b, 2026-10-14): dos propuestas deben
 * diferir en al menos 2 de los 4. Con 1 solo eje, editorial + suiza pasaban
 * (serif/sans) aunque las dos son claras, sobrias y rectas.
 */
/**
 * Precios con los que encaja cada dirección (2b, ajuste de Samuel 2026-10-15):
 * el encaje va primero y la distinción después.
 */
export const FITS_PRICE = {
  'editorial-serif': ['premium'],
  'dark-cinematic': ['premium'],
  'soft-organic': ['accessible'],
  'bold-geometric': ['accessible'],
  'minimal-swiss': ['premium'],
  'warm-institutional': ['premium', 'accessible'],
  'handmade-tender': ['accessible'],
  'street-maximalist': ['accessible'],
};

export const TRAITS = {
  'editorial-serif': { dark: false, serif: true, rounded: false, loud: false },
  'dark-cinematic': { dark: true, serif: false, rounded: true, loud: true },
  'soft-organic': { dark: false, serif: true, rounded: true, loud: false },
  'bold-geometric': { dark: false, serif: false, rounded: false, loud: true },
  'minimal-swiss': { dark: false, serif: false, rounded: false, loud: false },
  'warm-institutional': { dark: false, serif: false, rounded: true, loud: false },
  'handmade-tender': { dark: false, serif: false, rounded: true, loud: false },
  'street-maximalist': { dark: false, serif: false, rounded: false, loud: true },
};
