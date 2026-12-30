// Parsing and applying model output.
//
// The model writes design/content code. The builder keeps custody of
// everything security-critical: generated _headers/vercel.json are
// always overwritten with the canonical versions, and every merged
// file set is re-audited before it reaches the preview.
import { buildSite } from './templates.js';
import { netlifyHeadersFile, vercelHeadersFile } from './security.js';

export const ALLOWED_FILES = [
  'index.html',
  'styles.css',
  'script.js',
  'sitemap.xml',
  'robots.txt',
  'README.md',
  'HOSTING.md',
];
const ALLOWED = new Set(ALLOWED_FILES);

/** Extract and parse the JSON object from a model reply. */
export function extractJson(text) {
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('The provider returned an empty reply.');
  }
  const cleaned = text.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end <= start) {
      throw new Error('The provider did not return the JSON {summary, files} format. Try asking again, or switch model.');
    }
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      throw new Error('The provider returned malformed JSON. Try asking again, or switch to a stronger model.');
    }
  }
}

/**
 * Validate a files object from the model.
 * Returns { files, errors } — bad entries are dropped with a reason,
 * never passed through to disk/preview.
 */
export function validateFiles(input) {
  const files = {};
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { files, errors: ['"files" was not an object'] };
  }
  for (const [rawPath, content] of Object.entries(input)) {
    const path = String(rawPath).replace(/^\.\//, '').replace(/^\//, '');
    if (path === 'server/.env' || path === '.env') {
      errors.push(`rejected "${rawPath}" (secrets files are never accepted from model output)`);
      continue;
    }
    if (path.startsWith('server/')) {
      const rest = path.slice('server/'.length);
      const okExt = /\.(js|mjs|json|sql|py|txt|md)$/.test(path) || rest === '.env.example' || rest === '.gitignore';
      if (!rest || rest.includes('..') || rest.includes('\\') || !okExt) {
        errors.push(`rejected "${rawPath}" (unsafe server path)`);
        continue;
      }
      if (typeof content !== 'string' || !content.trim()) {
        errors.push(`dropped "${path}" (empty or not text)`);
        continue;
      }
      files[path] = content;
      continue;
    } else if (path.startsWith('.github/workflows/') && /\.(yml|yaml)$/.test(path) && !path.includes('..')) {
      if (typeof content !== 'string' || !content.trim()) {
        errors.push(`dropped "${path}" (empty or not text)`);
        continue;
      }
      files[path] = content;
      continue;
    } else if (path.includes('..') || path.includes('/') || path.includes('\\')) {
      errors.push(`rejected "${rawPath}" (paths must be plain file names)`);
      continue;
    }
    if (path === '_headers' || path === 'vercel.json') {
      errors.push(`dropped "${path}" (security headers are injected by the builder)`);
      continue;
    }
    if (!ALLOWED.has(path)) {
      errors.push(`rejected "${path}" (not an allowed file)`);
      continue;
    }
    if (typeof content !== 'string' || !content.trim()) {
      errors.push(`dropped "${path}" (empty or not text)`);
      continue;
    }
    files[path] = content;
  }
  return { files, errors };
}

/**
 * Parse a full model reply into { summary, files, errors }.
 * Throws on unparseable output.
 */
export function parseModelReply(text) {
  const data = extractJson(text);
  const { files, errors } = validateFiles(data.files);
  if (Object.keys(files).length === 0) {
    throw new Error('The provider returned no usable files. Try asking again.');
  }
  return {
    summary: typeof data.summary === 'string' ? data.summary.trim() : '',
    files,
    errors,
  };
}

/**
 * Merge model files onto the current project files, over safe
 * defaults, then force the canonical security headers.
 */
export function mergeGenerated(currentFiles, incomingFiles) {
  const defaults = buildSite({});
  const merged = { ...defaults, ...(currentFiles ?? {}), ...incomingFiles };
  merged._headers = netlifyHeadersFile();
  merged['vercel.json'] = vercelHeadersFile();
  // Keep the original file order for a stable file tree.
  const ordered = {};
  for (const name of ['index.html', 'styles.css', 'script.js', '_headers', 'vercel.json', 'sitemap.xml', 'robots.txt', 'README.md']) {
    if (merged[name] !== undefined) ordered[name] = merged[name];
  }
  return ordered;
}
