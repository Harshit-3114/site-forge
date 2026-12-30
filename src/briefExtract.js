// Brief extraction from imported documents.
//
// Turns a brochure / brief / existing page into the fields the
// builder needs — business name, tagline, description, email, city —
// with conservative heuristics. Everything returned is also shown to
// the user in chat, so a wrong guess is easy to correct.

export function decodeBasicEntities(text) {
  return String(text)
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

export function stripHtml(html) {
  return decodeBasicEntities(String(html ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
}

const TITLE_STOPWORDS = new Set([
  'about', 'about us', 'services', 'products', 'contact', 'menu', 'gallery', 'home', 'welcome', 'overview',
]);

function firstLongParagraph(text) {
  const paras = String(text).split(/\n{2,}/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
  return paras.find((p) => p.length >= 120) ?? paras.find((p) => p.length >= 60) ?? paras[0] ?? '';
}

function aboutParagraph(text) {
  const m = /(?:^|\n)#{0,3}\s*about(?: us)?\s*\n([\s\S]{0,1200})/i.exec(text);
  if (!m) return null;
  const para = m[1].split(/\n{2,}/).map((p) => p.replace(/\s+/g, ' ').trim()).find((p) => p.length >= 60);
  return para ?? null;
}

function jsonLdFacts(html) {
  const facts = {};
  const m = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/i.exec(html);
  if (!m) return facts;
  try {
    const data = JSON.parse(m[1]);
    const item = Array.isArray(data) ? data[0] : data;
    if (item?.name) facts.businessName = String(item.name);
    if (item?.slogan) facts.tagline = String(item.slogan);
    if (item?.email) facts.email = String(item.email);
    if (item?.address?.addressLocality) facts.city = String(item.address.addressLocality);
    if (item?.description) facts.description = String(item.description);
  } catch {
    // malformed JSON-LD — ignore
  }
  return facts;
}

/**
 * Extract builder brief fields from document text (and optionally
 * the source HTML, for <title>/JSON-LD facts).
 */
export function extractBriefFromText(text = '', { html = '' } = {}) {
  const source = html ? stripHtml(html) : String(text);
  const plain = String(text || source);
  const brief = {};

  const ld = html ? jsonLdFacts(html) : {};

  const h1 = /^#\s+(.+)$/m.exec(plain) ?? /^#\s+(.+)$/m.exec(source);
  const title = /<title>([^<]+)<\/title>/i.exec(html)?.[1]?.trim();
  const named = /(?:company|brand|business)(?:\s+name)?\s*[:\-–]\s*([^\n]{2,60})/i.exec(plain);
  brief.businessName = ld.businessName
    || h1?.[1]?.trim()
    || title?.split(/[|–—-]/)[0]?.trim()
    || named?.[1]?.trim()
    || undefined;

  const h2s = [...plain.matchAll(/^#{1,3}\s+(.+)$/gm)]
    .map((m) => m[1].trim())
    .filter((t) => !TITLE_STOPWORDS.has(t.toLowerCase()) && t !== brief.businessName);
  brief.tagline = ld.tagline
    || (h2s[0] && h2s[0].length >= 8 && h2s[0].length <= 110 ? h2s[0] : undefined);

  const about = aboutParagraph(plain) ?? aboutParagraph(source);
  const description = ld.description || about || firstLongParagraph(plain) || firstLongParagraph(source);
  if (description) brief.description = description.slice(0, 600);

  const email = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.exec(`${html}\n${plain}`);
  brief.email = ld.email || email?.[0] || undefined;

  const cityMatch = /\b(?:based|located|situated|headquartered) in ([A-Z][A-Za-z]+(?: [A-Z][A-Za-z]+){0,2})/.exec(plain)
    ?? /\bserving ([A-Z][A-Za-z]+(?: [A-Z][A-Za-z]+){0,2})/.exec(plain);
  brief.city = ld.city || cityMatch?.[1]?.trim() || undefined;

  for (const key of Object.keys(brief)) {
    if (!brief[key]) delete brief[key];
  }
  return brief;
}
