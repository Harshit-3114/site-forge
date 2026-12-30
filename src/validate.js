// In-browser compiler checks for the code editor.
//
// Real per-language diagnostics without a server: JS is parse-checked
// with the Function constructor (never executed), CSS is checked for
// balanced blocks/parens with line numbers, JSON via JSON.parse with
// position mapping, HTML via a tag-balance scan. Python files are
// reported as checked in CI (py_compile) — there is no honest way to
// compile Python in a plain browser page without a large WASM build.

function lineCol(text, index) {
  const before = String(text).slice(0, index);
  const line = before.split('\n').length;
  const col = index - before.lastIndexOf('\n');
  return { line, col };
}

export function validateJs(code) {
  try {
    // Parse only — the Function constructor compiles but does not run.
    new Function(code);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message || 'Syntax error in JavaScript.' };
  }
}

function blankPreserving(text, regex) {
  return text.replace(regex, (m) => m.replace(/[^\n]/g, ' '));
}

export function validateCss(code) {
  let text = blankPreserving(String(code), /\/\*[\s\S]*?\*\//g);
  text = blankPreserving(text, /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g);
  const pairs = { '{': '}', '(': ')', '[': ']' };
  const closers = new Set(Object.values(pairs));
  const stack = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (pairs[ch]) {
      stack.push({ ch, index: i });
    } else if (closers.has(ch)) {
      const open = stack.pop();
      const expected = Object.keys(pairs).find((k) => pairs[k] === ch);
      if (!open || open.ch !== expected) {
        const { line, col } = lineCol(text, i);
        return { ok: false, error: `Unexpected "${ch}" — no matching "${expected}".`, line, col };
      }
    }
  }
  if (stack.length) {
    const open = stack[0];
    const { line, col } = lineCol(text, open.index);
    return { ok: false, error: `Unclosed "${open.ch}" opened here — the block never closes.`, line, col };
  }
  return { ok: true };
}

export function validateJson(code) {
  try {
    JSON.parse(code);
    return { ok: true };
  } catch (err) {
    const msg = err.message || 'Invalid JSON.';
    const posMatch = /position\s+(\d+)/i.exec(msg);
    if (posMatch) {
      const { line, col } = lineCol(code, Number(posMatch[1]));
      return { ok: false, error: msg, line, col };
    }
    // Fallback: locate the offending token named in the message.
    const tokenMatch = /'([^']{1,20})'/.exec(msg);
    if (tokenMatch) {
      const idx = code.indexOf(tokenMatch[1]);
      if (idx !== -1) {
        const { line, col } = lineCol(code, idx);
        return { ok: false, error: msg, line, col };
      }
    }
    return { ok: false, error: msg };
  }
}

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

export function validateHtml(code) {
  const text = String(code);
  const warnings = [];
  if (!/^\s*<!doctype html>/i.test(text)) {
    warnings.push({ line: 1, message: 'Missing <!DOCTYPE html> as the first line.' });
  }
  const seenIds = new Map();
  for (const m of text.matchAll(/id="([^"]+)"/gi)) {
    if (seenIds.has(m[1])) {
      warnings.push({ ...lineCol(text, m.index), message: `Duplicate id "${m[1]}" (first used on line ${lineCol(text, seenIds.get(m[1])).line}).` });
    } else {
      seenIds.set(m[1], m.index);
    }
  }

  const stack = [];
  const tagRe = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
  for (const m of text.matchAll(tagRe)) {
    const full = m[0];
    if (full.startsWith('<!--') || /^<!doctype/i.test(full)) continue;
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    const selfClosing = /\/\s*>$/.test(full) || VOID_TAGS.has(tag);
    if (closing) {
      const open = stack.pop();
      if (!open || open.tag !== tag) {
        const { line, col } = lineCol(text, m.index);
        return {
          ok: false,
          error: open
            ? `Closing </${tag}> on line ${line} does not match <${open.tag}> opened on line ${open.line}.`
            : `Closing </${tag}> with no matching opening tag.`,
          line,
          col,
          warnings,
        };
      }
    } else if (!selfClosing) {
      stack.push({ tag, index: m.index, line: lineCol(text, m.index).line });
    }
  }
  if (stack.length) {
    const open = stack[0];
    return { ok: false, error: `<${open.tag}> opened on line ${open.line} is never closed.`, line: open.line, warnings };
  }
  return { ok: true, warnings };
}

const SKIPPED = new Set(['md', 'txt', 'yml', 'yaml', 'sql', 'example', 'gitignore']);

/** Validate one file by extension. Returns { ok, error?, line?, col?, warnings?, note? }. */
export function validateFile(name, content) {
  const lower = String(name).toLowerCase();
  const base = lower.split('/').pop();
  const ext = base.includes('.') ? base.split('.').pop() : '';
  const code = String(content ?? '');
  if (ext === 'js' || ext === 'mjs') return validateJs(code);
  if (ext === 'css') return validateCss(code);
  if (ext === 'json') return validateJson(code);
  if (ext === 'html' || ext === 'htm') return validateHtml(code);
  if (ext === 'py') return { ok: true, note: 'Python is syntax-checked in CI (py_compile), not in the browser.' };
  if (SKIPPED.has(ext) || base === '.gitignore' || base === '.env.example') {
    return { ok: true, note: 'No syntax check for this file type.' };
  }
  return { ok: true, note: 'No syntax check for this file type.' };
}

/** Validate every checkable file in a project map. Returns diagnostics for failures (plus notes). */
export function validateProject(files) {
  const results = [];
  for (const [name, content] of Object.entries(files ?? {})) {
    const result = validateFile(name, content);
    results.push({ file: name, ...result });
  }
  return results;
}
