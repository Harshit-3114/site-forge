// Design DNA extraction.
//
// Given a website URL (best-effort fetch) or pasted page source/CSS,
// extract its typography and colour palette and turn them into a
// SiteForge palette the generator can build with. Pure text analysis
// — no rendering, no browser APIs — so it is fully testable.
//
// Honest constraint: fetching arbitrary sites from the browser is
// subject to CORS. Many sites block it, which is why the "paste page
// source" path exists and always works.

export function hostFromUrl(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '') || 'custom site';
  } catch {
    return 'custom site';
  }
}

function toHex(r, g, b) {
  const p = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${p(r)}${p(g)}${p(b)}`;
}

export function normalizeHex(raw) {
  const h = String(raw).toLowerCase();
  if (!/^#[0-9a-f]+$/.test(h)) return null;
  if (h.length === 4) return `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}`;
  if (h.length === 7) return h;
  if (h.length === 9) return h.slice(0, 7);
  return null;
}

/** Frequency-ranked colours found in a blob of HTML/CSS text. */
export function extractColors(text) {
  const counts = new Map();
  const add = (hex) => {
    if (hex) counts.set(hex, (counts.get(hex) || 0) + 1);
  };
  for (const m of String(text ?? '').matchAll(/#([0-9a-f]{3,8})\b/gi)) {
    const hex = normalizeHex(`#${m[1]}`);
    if (hex) add(hex);
  }
  for (const m of String(text ?? '').matchAll(/rgba?\(\s*(\d{1,3})[,\s]+(\d{1,3})[,\s]+(\d{1,3})/gi)) {
    add(toHex(Number(m[1]), Number(m[2]), Number(m[3])));
  }
  return [...counts.entries()]
    .map(([hex, count]) => ({ hex, count }))
    .sort((a, b) => b.count - a.count);
}

export function hexToHsl(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return { h, s, l };
}

function shade(hex, fraction) {
  // fraction >0 lightens toward white, <0 darkens toward black.
  const n = parseInt(hex.slice(1), 16);
  const t = fraction > 0 ? 255 : 0;
  const p = Math.abs(fraction);
  const mix = (c) => Math.round(c + (t - c) * p);
  return toHex(mix((n >> 16) & 255), mix((n >> 8) & 255), mix(n & 255));
}

/**
 * Pick background / ink / accent roles out of ranked colours.
 * Accent = most saturated frequent colour; background = lightest
 * frequent; ink = darkest frequent.
 */
export function pickPaletteColors(ranked) {
  const pool = ranked.slice(0, 24).map((c) => ({ ...c, ...hexToHsl(c.hex) }));
  if (!pool.length) return null;
  const byLightnessDesc = [...pool].sort((a, b) => b.l - a.l || b.count - a.count);
  const byLightnessAsc = [...pool].sort((a, b) => a.l - b.l || b.count - a.count);
  const saturationScore = (c) => c.s * Math.log10(c.count + 1) * (c.l > 0.12 && c.l < 0.85 ? 1 : 0.3);
  const accents = [...pool].sort((a, b) => saturationScore(b) - saturationScore(a));
  const accent = accents[0];
  const accent2 = accents.find((c) => Math.abs(c.h - accent.h) > 35 && c.hex !== accent.hex) ?? accent;
  const bg = byLightnessDesc[0];
  const ink = byLightnessAsc[0];
  const surface = shade(bg.hex, bg.l > 0.5 ? -0.05 : 0.06);
  const muted = pool.find((c) => c.s < 0.25 && Math.abs(c.l - ink.l) > 0.15 && Math.abs(c.l - bg.l) > 0.15)?.hex
    ?? shade(ink.hex, ink.l > 0.5 ? -0.25 : 0.35);
  return {
    bg: bg.hex,
    surface,
    surface2: shade(surface, bg.l > 0.5 ? -0.06 : 0.07),
    ink: ink.hex,
    muted,
    accent: accent.hex,
    accent2: accent2.hex,
  };
}

const SERIF_NAMES = ['georgia', 'playfair', 'fraunces', 'merriweather', 'lora', 'garamond', 'times', 'palatino', 'libre baskerville', 'source serif', 'pt serif', 'georgia'];
const MONO_NAMES = ['mono', 'consolas', 'courier', 'jetbrains', 'fira code', 'source code', 'space mono'];

/** Map a font family name to a usable CSS stack in this environment. */
export function fontStack(family) {
  const name = String(family ?? '').trim();
  if (!name) return '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  const lower = name.toLowerCase();
  const quoted = /[\s-]/.test(name) ? `"${name}"` : name;
  if (SERIF_NAMES.some((s) => lower.includes(s))) return `${quoted}, Georgia, "Times New Roman", serif`;
  if (MONO_NAMES.some((s) => lower.includes(s))) return `${quoted}, Consolas, "Liberation Mono", monospace`;
  return `${quoted}, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
}

function firstFamily(stack) {
  const first = String(stack).split(',')[0].trim().replace(/^["']|["']$/g, '');
  return first || null;
}

/**
 * Extract display/body font families from HTML + CSS text.
 * Display = the stack used on h1-h3/hero selectors (else first
 * Google Font), body = the stack on body/html/:root (else most
 * frequent overall).
 */
export function extractFonts(html = '', css = '') {
  const text = `${html}\n${css}`;
  const googleFamilies = [];
  for (const m of text.matchAll(/fonts\.googleapis\.com\/css2?\?family=([^&"'\s]+)/gi)) {
    for (const fam of m[1].split('|')) {
      const name = decodeURIComponent(fam.replace(/\+/g, ' ')).split(':')[0].trim();
      if (name) googleFamilies.push(name);
    }
  }

  const stacks = { display: new Map(), body: new Map(), all: new Map() };
  const bump = (map, name) => {
    if (name) map.set(name, (map.get(name) || 0) + 1);
  };
  for (const m of text.matchAll(/([^{}]+)\{[^}]*font-family\s*:\s*([^;}]+)/gi)) {
    const selector = m[1].toLowerCase();
    const family = firstFamily(m[2]);
    if (!family) continue;
    bump(stacks.all, family);
    if (/\bh[123]\b|hero|display|title|headline/.test(selector)) bump(stacks.display, family);
    if (/\bbody\b|html|:root/.test(selector)) bump(stacks.body, family);
  }
  const top = (map) => [...map.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  const display = top(stacks.display) ?? googleFamilies[0] ?? null;
  const body = top(stacks.body) ?? top(stacks.all) ?? googleFamilies[1] ?? null;
  return { display, body, families: [...new Set(googleFamilies)] };
}

/** WCAG contrast ratio between two hex colours (1–21). */
export function contrastRatio(hexA, hexB) {
  const lum = (hex) => {
    const norm = normalizeHex(hex) ?? hex;
    const channels = [1, 3, 5].map((i) => {
      const c = parseInt(norm.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  };
  const l1 = lum(hexA);
  const l2 = lum(hexB);
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

/** Build a full SiteForge palette object from extracted design DNA. */
export function buildImportedPalette({ url = '', html = '', css = '' } = {}) {
  const host = hostFromUrl(url);
  const ranked = extractColors(`${html}\n${css}`);
  const colors = pickPaletteColors(ranked);
  if (!colors) throw new Error('No colours found in that source yet — paste the page HTML or its CSS and try again.');
  const fonts = extractFonts(html, css);
  const warnings = [];
  const accentContrast = contrastRatio(colors.accent, colors.bg);
  if (accentContrast < 3) {
    warnings.push(`Accent contrast on the background is low (${accentContrast.toFixed(1)}:1) — buttons and links may be hard to see.`);
  }
  const inkContrast = contrastRatio(colors.ink, colors.bg);
  if (inkContrast < 4.5) {
    warnings.push(`Body text contrast is low (${inkContrast.toFixed(1)}:1; WCAG AA needs 4.5:1).`);
  }
  const { l } = hexToHsl(colors.accent);
  const mode = hexToHsl(colors.bg).l < 0.35 ? 'dark' : 'light';
  return {
    palette: {
      label: `Imported · ${host}`,
      mode,
      ...colors,
      accentInk: l > 0.6 ? '#141414' : '#ffffff',
      line: mode === 'dark' ? 'rgba(255, 255, 255, 0.16)' : 'rgba(16, 16, 16, 0.16)',
      display: fontStack(fonts.display),
      body: fontStack(fonts.body),
    },
    fonts,
    host,
    warnings,
    topColors: ranked.slice(0, 5),
  };
}
