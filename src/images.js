// Image generation (BYOK), stock search, and slot insertion.
//
// Three sources, one outcome — a self-hosted image file in the
// project with alt text and dimensions, inserted into the hero or a
// gallery slot:
//   - AI: your provider key, image models for OpenAI/Gemini/OpenRouter
//   - Stock: Openverse (keyless CC search), downloaded + embedded
//   - Upload: the user's own files, downscaled in the browser
//
// Hotlinking is the fallback of last resort (it breaks the generated
// site's CSP and the audit), never the default.

export const IMAGE_CAPABILITIES = {
  openai: {
    kind: 'openai-images',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-image-1',
    models: ['gpt-image-1', 'gpt-image-1-mini', 'dall-e-3'],
  },
  gemini: {
    kind: 'gemini-image',
    label: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash-image',
    models: ['gemini-2.5-flash-image'],
  },
  openrouter: {
    kind: 'openai-images',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash-image',
    models: ['google/gemini-2.5-flash-image', 'openai/gpt-4o-image'],
  },
};

export function imageCapability(providerId) {
  return IMAGE_CAPABILITIES[providerId] ?? null;
}

function friendlyError(status, bodyText) {
  let detail = '';
  try {
    const j = JSON.parse(bodyText);
    detail = j.error?.message ?? j.message ?? '';
  } catch {
    detail = bodyText;
  }
  const err = new Error(`Image provider error ${status}${detail ? `: ${String(detail).slice(0, 240)}` : ''}`);
  err.status = status;
  return err;
}

/**
 * Generate one image with the user's provider key.
 * Returns { base64, mime } or { url }.
 */
export async function generateImage({ providerId, apiKey = '', imageModel = '', prompt, fetchImpl = fetch }) {
  const cap = imageCapability(providerId);
  if (!cap) {
    throw new Error('Image generation is not supported for this provider. Use an OpenAI, Gemini or OpenRouter key here — or the Stock / Upload options, which need no key.');
  }
  const key = String(apiKey ?? '').trim();
  if (!key) throw new Error('Add your API key in AI settings first — image generation uses the same key.');
  const model = String(imageModel ?? '').trim() || cap.defaultModel;
  const text = String(prompt ?? '').trim();
  if (!text) throw new Error('Describe the image first.');

  try {
    if (cap.kind === 'gemini-image') {
      const res = await fetchImpl(`${cap.baseUrl}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text }] }],
          generationConfig: { responseModalities: ['IMAGE'] },
        }),
      });
      if (!res.ok) throw friendlyError(res.status, await res.text());
      const json = await res.json();
      const parts = json.candidates?.[0]?.content?.parts ?? [];
      const imagePart = parts.find((p) => p.inlineData?.data);
      if (!imagePart) throw new Error('The provider returned no image. Try a different prompt or model.');
      return { base64: imagePart.inlineData.data, mime: imagePart.inlineData.mimeType || 'image/png' };
    }

    const body = { model, prompt: text, n: 1, size: '1024x1024' };
    if (model.startsWith('dall-e')) body.response_format = 'b64_json';
    const res = await fetchImpl(`${cap.baseUrl}/images/generations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw friendlyError(res.status, await res.text());
    const json = await res.json();
    const first = json.data?.[0];
    if (first?.b64_json) return { base64: first.b64_json, mime: 'image/png' };
    if (first?.url) return { url: first.url };
    throw new Error('The provider returned no image data. Try a different prompt or model.');
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error(`Could not reach ${cap.label}'s image API from the browser (network or CORS). Check the connection and try again.`);
    }
    throw err;
  }
}

/** Search Openverse (keyless CC image search). Returns normalized results. */
export async function searchStock(query, { fetchImpl = fetch, pageSize = 12 } = {}) {
  const q = String(query ?? '').trim();
  if (!q) throw new Error('Type something to search for.');
  let res;
  try {
    res = await fetchImpl(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=${pageSize}`);
  } catch {
    throw new Error('Stock search could not be reached from the browser (network/CORS).');
  }
  if (!res.ok) throw new Error(`Stock search failed (HTTP ${res.status}).`);
  const json = await res.json();
  // Relevance scoring: title/creator keyword overlap with the query
  // dominates; resolution and permissive licences break ties.
  const qWords = q.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const scored = (json.results ?? [])
    .filter((r) => r.url)
    .map((r) => {
      const item = {
        id: r.id ?? '',
        title: r.title || 'Untitled photo',
        creator: r.creator || 'Unknown',
        license: (r.license || '').toUpperCase(),
        licenseUrl: r.licenseUrl || r.foreign_landing_url || '',
        thumb: r.thumbnail || r.url,
        url: r.url,
        width: r.width ?? null,
        height: r.height ?? null,
      };
      const haystack = `${item.title} ${item.creator}`.toLowerCase();
      item.score = qWords.reduce((s, w) => s + (haystack.includes(w) ? 3 : 0), 0)
        + (item.width >= 1200 ? 1 : 0)
        + (['BY', 'BY-SA', 'CC0', 'BY-NC'].includes(item.license) ? 1 : 0)
        + (item.thumb ? 1 : 0);
      return item;
    })
    .sort((a, b) => b.score - a.score);
  return scored;
}

/** Fit dimensions inside a max box, preserving aspect ratio. */
export function fitDimensions(width, height, max = 800) {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (!w || !h) return { width: max, height: Math.round(max * 0.75) };
  const scale = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

export function slugifyPrompt(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'image';
}

export function dataUriFromBase64(base64, mime = 'image/png') {
  return `data:${mime};base64,${base64}`;
}

function escAttr(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

/**
 * Insert an <img> into the hero slot or the Nth gallery slot of a
 * generated page, replacing the CSS-art placeholder (or a previously
 * inserted image). Returns { ok, html, message? }.
 */
export function insertImageIntoHtml(html, slot, { src, alt = '', width = 800, height = 600 } = {}) {
  const source = String(html ?? '');
  const isHero = slot === 'hero';
  const cls = isHero ? 'hero-art-img' : 'tile-art-img';
  const tag = `<img class="${cls}" src="${escAttr(src)}" alt="${escAttr(alt)}" width="${width}" height="${height}" loading="lazy">`;

  if (isHero) {
    const re = /<img class="hero-art-img[^>]*>|<div class="hero-art[^>]*>[\s\S]*?<\/div>/;
    if (!re.test(source)) {
      return { ok: false, html: source, message: 'No hero slot found on this page — regenerate from a template first.' };
    }
    return { ok: true, html: source.replace(re, tag) };
  }

  const m = /^gallery-(\d+)$/.exec(slot ?? '');
  if (!m) return { ok: false, html: source, message: 'Choose the hero or a gallery slot.' };
  const n = Number(m[1]);
  const re = /<img class="tile-art-img[^>]*>|<div class="tile-art"[^>]*>[\s\S]*?<\/div>/g;
  const matches = [...source.matchAll(re)];
  const target = matches[n - 1];
  if (!target) {
    return {
      ok: false,
      html: source,
      message: `Gallery slot ${n} does not exist here (${matches.length} image slot(s) available). Enable the Gallery section and regenerate.`,
    };
  }
  const out = source.slice(0, target.index) + tag + source.slice(target.index + target[0].length);
  return { ok: true, html: out };
}
