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
export function seoFixText(audit) {
  const { base } = audit;
  const lines = [];
  for (const p of audit.pages) {
    const todo = p.issues.filter((k) => PAGE_FIX[k]).map((k) => PAGE_FIX[k].replaceAll('{BIZ_URL}', base ? `url "${base}/"` : 'no url (the site is not published yet)').replaceAll('{URL}', p.url ?? '').replaceAll('{BASE}', base ?? '').replace(/^N /, `${p.imgs} `));
    if (todo.length) lines.push(`- ${p.path}${p.url ? ` (URL ${p.url})` : ''}:\n${todo.map((x) => `  - ${x}`).join('\n')}`);
  }
  const s = new Set(audit.site);
  for (const k of s) if (SITE_FIX[k]) lines.push(SITE_FIX[k]);
  if (base) {
    const urls = audit.pages.filter((p) => !p.issues.includes('noindex_page')).map((p) => pageUrl(base, p.path));
    if (s.has('robots_missing')) lines.push(`- Create robots.txt with exactly:\n${robotsTxt(base)}`);
    if (s.has('robots_blocks_all')) lines.push(`- robots.txt blocks the WHOLE site for every search engine: replace its content with exactly:\n${robotsTxt(base)}`);
    if (s.has('robots_no_sitemap')) lines.push(`- robots.txt: keep what it has and add the line "Sitemap: ${base}/sitemap.xml" at the end.`);
    if (s.has('sitemap_missing') || s.has('sitemap_stale')) lines.push(`- ${s.has('sitemap_missing') ? 'Create' : 'Replace the content of'} sitemap.xml with exactly:\n${sitemapXml(urls)}`);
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
