// B9a «Arreglar SEO»: con la revisión hecha en el servidor (src/utils/seoAudit.js), las instrucciones exactas para el retoque.
// Las direcciones (canonical, og:url, sitemap) las da Wyrd, no el modelo: así no se inventan.
import { robotsTxt, sitemapXml, pageUrl } from '../src/utils/seoAudit.js';

const PAGE_FIX = {
  noindex_home: 'REMOVE the noindex from <meta name="robots"> / <meta name="googlebot"> (delete the tag if noindex was its only value): it hides the WHOLE site from Google.',
  title_missing: 'add a <title>.',
  title_weak: 'the <title> is too short or generic: rewrite it.',
  title_duplicate: 'the <title> repeats on another page: rewrite it so it is unique.',
  desc_missing: 'add <meta name="description">.',
  desc_weak: 'the meta description is too short: rewrite it.',
  desc_duplicate: 'the meta description repeats on another page: rewrite it so it is unique.',
  lang_missing: 'add lang to <html> with the language the page is written in (e.g. "es" or "en").',
  canonical_missing: 'add <link rel="canonical" href="{URL}"> in <head>.',
  canonical_wrong: 'its canonical points to another address: set href to exactly {URL}.',
  share_missing: 'complete the share tags in <head>: og:title (= the <title>), og:description (= the meta description), og:type ("website"), og:url (= {URL} when given) and og:image (absolute URL of the most representative image already on the page; skip og:image if the page has none).',
  twitter_missing: 'add <meta name="twitter:card"> with "summary_large_image" when the page has og:image, otherwise "summary".',
  img_alt: 'N <img> have no alt: add a short alt that says what the image shows, based on its file name and the text around it; alt="" only for purely decorative images (icons, separators).',
  site_name_missing: 'add in <head> <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"<site name as the site writes it>","url":"{BASE}/"}</script> (without "url" when no address is given).',
  // SEO1: la ficha del negocio solo con lo que el sitio ya muestra (el chat de NEBU: teléfono del wa.me, correo, ciudad, Instagram).
  business_missing: 'add the business card for Google: ONE <script type="application/ld+json"> in <head> with "@context":"https://schema.org" and "@graph" (move the WebSite entry into that @graph if it exists; never two JSON-LD blocks). Use the closest schema.org type (LocalBusiness, or a more precise one: Restaurant, BeautySalon, ProfessionalService, Store…) with name, {BIZ_URL} and ONLY what this site already shows: telephone from a tel: or wa.me link written "+<country code> <number>"; email = the main address of a mailto: link (never a cc/bcc); address with only the city (addressLocality) and country (addressCountry, ISO code like "MX") written on the page; sameAs = links to its own social profiles; logo and image = absolute URLs of the logo and the share image, only when an address is given. Omit every field the site does not show. NEVER invent street, postal code, region, opening hours, reviews, ratings or prices. The JSON must be valid.',
};

// Lo de todo el sitio que no depende de la dirección publicada.
const SITE_FIX = {
  notfound_index: '- 404.html: add <meta name="robots" content="noindex"> in <head> (the error page must not appear in Google). Change nothing else in that file.',
};

/**
 * @param {ReturnType<import('../src/utils/seoAudit.js').auditSeo>} audit
 * @returns {string} '' si no hay nada que el retoque pueda arreglar
 */
/** A+: el sitemap nuevo lo escribe Wyrd (580 direcciones no caben en una respuesta del modelo). null = no hace falta o no hay dirección. */
export function seoSitemap(audit) {
  const s = new Set(audit.site);
  if (!audit.base || !(s.has('sitemap_missing') || s.has('sitemap_stale'))) return null;
  return sitemapXml(audit.pages.filter((p) => !p.issues.includes('noindex_page')).map((p) => pageUrl(audit.base, p.path)));
}

const BULK_CANONICAL = 5;   // A+: con más páginas que esto, el canonical equivocado va en UNA instrucción (replace_everywhere) y no página por página

export function seoFixText(audit) {
  const { base } = audit;
  const lines = [];
  const wrongCanon = audit.pages.filter((p) => p.url && p.issues.includes('canonical_wrong'));
  const bulk = wrongCanon.length > BULK_CANONICAL;
  if (bulk) lines.push(`- ${wrongCanon.length} pages have a canonical pointing to another address. Each page's canonical href, and its og:url when it has one, must be exactly ${base}/{url_path} (its own address). Do it with replace_everywhere (regex true, ext "html", "new" using {url_path}): one call for the canonical tags, one for og:url. Then view_file two pages to confirm.`);
  for (const p of audit.pages) {
    const todo = p.issues.filter((k) => PAGE_FIX[k] && !(bulk && k === 'canonical_wrong')).map((k) => PAGE_FIX[k].replaceAll('{BIZ_URL}', base ? `url "${base}/"` : 'no url (the site is not published yet)').replaceAll('{URL}', p.url ?? '').replaceAll('{BASE}', base ?? '').replace(/^N /, `${p.imgs} `));
    if (todo.length) lines.push(`- ${p.path}${p.url ? ` (URL ${p.url})` : ''}:\n${todo.map((x) => `  - ${x}`).join('\n')}`);
  }
  const s = new Set(audit.site);
  for (const k of s) if (SITE_FIX[k]) lines.push(SITE_FIX[k]);
  if (base) {
    const urls = audit.pages.filter((p) => !p.issues.includes('noindex_page')).map((p) => pageUrl(base, p.path));
    if (s.has('robots_missing')) lines.push(`- Create robots.txt with exactly:\n${robotsTxt(base)}`);
    if (s.has('robots_blocks_all')) lines.push(`- robots.txt blocks the WHOLE site for every search engine: replace its content with exactly:\n${robotsTxt(base)}`);
    if (s.has('robots_no_sitemap')) lines.push(`- robots.txt: keep what it has and add the line "Sitemap: ${base}/sitemap.xml" at the end.`);
    if (s.has('sitemap_missing') || s.has('sitemap_stale')) lines.push(`- sitemap.xml: Wyrd already wrote it with the ${urls.length} page addresses. Do not touch it; mark it ✅.`);
  } else {
    if (s.has('robots_missing')) lines.push('- Create robots.txt with exactly:\nUser-agent: *\nAllow: /\n');
    if (s.has('robots_blocks_all')) lines.push('- robots.txt blocks the WHOLE site for every search engine: replace its content with exactly:\nUser-agent: *\nAllow: /\n');
  }
  if (!lines.length) return '';
  return `SEO FIX. The user pressed «Arreglar SEO». Wyrd already checked the site against Google's guidelines; fix ONLY this list:
${lines.join('\n')}

Rules:
- Change only the <head> tags and alt attributes listed, plus robots.txt and sitemap.xml when listed. Never change visible text, design, scripts or anything that is already correct. Never delete a file.
- Never invent a fact (phone, email, address, hours, prices, reviews, names): every value you write must already be on the site; if it is not, leave that field out.
- Write in the language of each page. Titles: specific and unique; the home page names the business and what it does; other pages "<page topic> | <site name>" using the separator and name the site already uses. Descriptions: one or two natural sentences, unique per page, saying what the visitor finds there (facts like products, place or price when the page has them). No keyword lists, no repeated words, no made-up facts: use only what the page says.
- og:title and og:description use the same text as the new <title> and meta description.
- Use the addresses given here exactly; never invent other ones.${base ? '' : '\n- The site is not published yet: skip canonical, og:url and sitemap (they are added after publishing) and say so in the summary.'}
- In the summary (user's language) list every item of this list with ✅ (done) or ❌ (not done, and why in a few words), one short line each.`;
}

// SEO2 «Revisión a fondo»: informe como el del chat de NEBU (2026-12-08). Solo lee (el servidor fuerza el modo Chat); aplicar es otro mensaje.
export const SEO_REVIEW_MAX_CHARS = 9000;   // el informe es más largo que una respuesta normal (4000)

/**
 * @param {{ audit: ReturnType<import('../src/utils/seoAudit.js').auditSeo>, images: { path: string, bytes: number, width?: number|null }[], perf?: { title: string, display?: string|null }[] | null }} facts
 */
export function seoReviewText({ audit, images, perf }) {
  const kb = (n) => `${Math.round(n / 1024)} KB`;
  const found = [...audit.site.map((k) => `site: ${k}`), ...audit.pages.map((p) => `${p.path}: ${p.issues.join(', ') || 'ok'}${p.words !== undefined ? ` (visible words in the HTML before JavaScript runs: ${p.words})` : ''}`)];
  const imgs = [...images].sort((a, b) => b.bytes - a.bytes).slice(0, 40).map((i) => `${i.path} ${kb(i.bytes)}${i.width ? ` ${i.width}px wide` : ''}`);
  return `SEO REVIEW. The user pressed «Revisión a fondo» in the SEO tab. Read the whole site (view_file / search_files for what is not above) and reply with ONE answer: a review like a senior SEO consultant would write. You cannot change anything now.

What Wyrd already measured (facts, do not contradict them):
- Free SEO check: ${found.join(' | ')}
- Site address: ${audit.base ?? 'not published yet'}
- Images (size${images.some((i) => i.width) ? ', width' : ''}): ${imgs.join('; ') || 'none'}
- Last speed test (Google PageSpeed): ${perf?.length ? perf.slice(0, 15).map((p) => `${p.title}${p.display ? ` (${p.display})` : ''}`).join('; ') : 'none yet'}

Format (user's language, plain words for a non-technical owner; no headings, no emojis except ✅/❌; bold area names; short lines):
1. Verdict: two or three sentences. What is fine, and the main reason the site will or will not be found on Google.
2. One block per area, in this order: **Metadatos**, **Estructura y contenido**, **Imágenes**, **Rendimiento**, **Archivos técnicos** (translate the names if the user writes in English). In each: what is fine (one line) and what fails, with the concrete file, number or tag (e.g. "buho.webp pesa 180 KB y mide 1185 px, pero se ve a 44 px").
3. **Lo que haría, en orden**: a numbered list of concrete actions, most important first.
4. **Esto lo decides tú**: what changes visible text, the title's words, tracking or anything that trades one thing for another. Say the cost of each choice.
5. Last line: offer to apply the numbered points ("Si quieres que aplique los puntos 1 a N, dímelo").

What to look for beyond the free check:
- Does the home <title> say what the business does and where, with words people would search? If you propose a new title, say it is a proposal and that nobody checked how many people search those words.
- Is the main content (services, what they do, for whom, where) written in the HTML, or only created by JavaScript, or hidden (font-size: 0, display: none, off-screen)? Is there enough visible text to rank for anything?
- Business card (JSON-LD): type and fields; never ask to add data the site does not show.
- Images used much smaller than their file (compare the width above with how CSS shows them), images loaded late from CSS that should be preloaded, missing width/height.
- Animations that never stop (requestAnimationFrame or intervals without pausing off-screen or on a hidden tab), heavy third-party scripts in <head> (tracking pixels: moving them is the owner's choice, it can lose data).
- Logos of clients or links that should be links; one page per service or niche when the site offers several (that is where most search traffic comes from).

Never recommend what Wyrd already does by itself: creating sitemap.xml or robots.txt, adding canonical/og:url/sitemap after publishing, hiding .md files (Wyrd never publishes them), counting visits. Never invent search volumes, rankings or numbers you did not measure. Do not repeat a point in two areas.
The answer may be up to ${SEO_REVIEW_MAX_CHARS} characters; use what it needs, not more. End with answer { text }.`;
}
