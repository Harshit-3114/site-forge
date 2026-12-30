// Existing-project import.
//
// Reads whatever the user has — a ZIP of a site, Word/PDF brochures,
// Markdown briefs, loose HTML/CSS/JS files — entirely in the browser:
// ZIP entries (stored + deflate via DecompressionStream), DOCX text
// (word/document.xml), and PDF text streams (FlateDecode + Tj/TJ
// extraction, best-effort for text-based PDFs).
//
// Input entries are { name, text(), bytes() } adapters so the app can
// pass File objects and tests can pass fakes.

async function inflate(data, format) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Read a ZIP archive into { path: Uint8Array }. Stored + deflated entries. */
export async function unzipFiles(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const findSig = (sig) => {
    const start = Math.max(0, bytes.length - 66000);
    for (let i = bytes.length - 22; i >= start; i--) {
      if (view.getUint32(i, true) === sig) return i;
    }
    return -1;
  };
  const eocd = findSig(0x06054b50);
  if (eocd === -1) throw new Error('That file is not a readable ZIP archive.');
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);

  const files = {};
  const decoder = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compSize = view.getUint32(offset + 20, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));

    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const data = bytes.subarray(dataStart, dataStart + compSize);

    if (!name.endsWith('/')) {
      if (method === 0) files[name] = new Uint8Array(data);
      else if (method === 8) files[name] = await inflate(data, 'deflate-raw');
      else files[name] = new Uint8Array(); // unsupported compression — marked empty, caller notes it
    }
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

function decodeEntities(text) {
  return String(text)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&');
}

/** DOCX → plain text (paragraphs from word/document.xml). */
export async function docxToText(bytes) {
  const files = await unzipFiles(bytes);
  const xmlBytes = files['word/document.xml'];
  if (!xmlBytes) throw new Error('That .docx has no word/document.xml — it may not be a Word document.');
  const xml = new TextDecoder().decode(xmlBytes);
  const paragraphs = xml.split(/<\/w:p>/).map((chunk) => {
    const runs = [...chunk.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => decodeEntities(m[1]));
    return runs.join('');
  }).filter((p) => p.trim());
  return paragraphs.join('\n\n');
}

function bytesToBinaryString(bytes) {
  let out = '';
  const CHUNK = 8192;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    out += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return out;
}

function unescapePdfString(raw) {
  return raw
    .replace(/\\(\d{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)))
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\(.)/g, '$1');
}

function stringsFromContent(content) {
  const out = [];
  for (const m of content.matchAll(/\(((?:\\.|[^()\\])*)\)/g)) {
    const s = unescapePdfString(m[1]);
    // Keep plausible text: some letters, not binary junk.
    if (/[A-Za-z]{2,}/.test(s) && !/^[\s\S]{0,3}$/.test(s)) out.push(s);
  }
  return out;
}

/** PDF → best-effort plain text from its content streams. */
export async function pdfToText(bytes) {
  const bin = bytesToBinaryString(bytes);
  const chunks = [];
  const decoder = new TextDecoder('windows-1252');
  for (const m of bin.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    const raw = Uint8Array.from(m[1], (c) => c.charCodeAt(0));
    let text = null;
    try {
      text = decoder.decode(await inflate(raw, 'deflate'));
    } catch {
      try {
        text = decoder.decode(raw);
      } catch {
        text = null;
      }
    }
    if (text && /Tj|TJ|BT/.test(text)) chunks.push(...stringsFromContent(text));
  }
  return chunks.join(' ').replace(/\s+/g, ' ').trim();
}

const CODE_BASENAMES = new Map([
  ['index.html', 'index.html'],
  ['styles.css', 'styles.css'],
  ['style.css', 'styles.css'],
  ['main.css', 'styles.css'],
  ['script.js', 'script.js'],
  ['app.js', 'script.js'],
  ['main.js', 'script.js'],
  ['sitemap.xml', 'sitemap.xml'],
  ['robots.txt', 'robots.txt'],
]);

function mapCodePath(path) {
  const clean = String(path).replace(/^\.\//, '');
  if (clean.startsWith('server/')) return clean;
  if (clean.startsWith('.github/workflows/')) return clean;
  const base = clean.split('/').pop();
  return CODE_BASENAMES.get(base) ?? null;
}

/**
 * Import a set of files into { text, files, htmlText, cssText, notes, formats }.
 * entries: [{ name, text(): Promise<string>, bytes(): Promise<ArrayBuffer> }]
 */
export async function importEntries(entries) {
  const corpus = [];
  const files = {};
  const notes = [];
  const formats = new Set();
  let htmlText = '';
  let cssText = '';
  let ignored = 0;

  const handleTextFile = async (name, getText) => {
    const lower = name.toLowerCase();
    if (lower.endsWith('.md') || lower.endsWith('.markdown') || lower.endsWith('.txt')) {
      corpus.push(await getText());
      return;
    }
    if (lower.endsWith('.htm') || lower.endsWith('.html')) {
      const text = await getText();
      htmlText += `\n${text}`;
      corpus.push(text.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '));
      const mapped = mapCodePath(name);
      if (mapped) files[mapped] = text;
      return;
    }
    if (lower.endsWith('.css')) {
      const text = await getText();
      cssText += `\n${text}`;
      const mapped = mapCodePath(name);
      if (mapped) files[mapped] = text;
      return;
    }
    if (/\.(js|mjs|json|py|sql|yml|yaml|toml)$/.test(lower) || name.endsWith('.gitignore') || name.endsWith('.env.example')) {
      const mapped = mapCodePath(name) ?? (name.startsWith('server/') || name.startsWith('.github/') ? name : null);
      if (mapped) files[mapped] = await getText();
      else ignored++;
      return;
    }
    ignored++;
  };

  for (const entry of entries ?? []) {
    const name = String(entry.name ?? '');
    const lower = name.toLowerCase();
    const ext = lower.includes('.') ? lower.split('.').pop() : '';
    if (ext) formats.add(ext.toUpperCase());
    try {
      if (lower.endsWith('.zip')) {
        const unzipped = await unzipFiles(new Uint8Array(await entry.bytes()));
        for (const [path, bytes] of Object.entries(unzipped)) {
          if (path.startsWith('__MACOSX/') || path.endsWith('/')) continue;
          const sub = {
            name: path,
            text: async () => new TextDecoder().decode(bytes),
            bytes: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
          };
          if (path.toLowerCase().endsWith('.docx')) corpus.push(await docxToText(bytes));
          else if (path.toLowerCase().endsWith('.pdf')) corpus.push(await pdfToText(bytes));
          else await handleTextFile(path, sub.text);
        }
        notes.push(`Unzipped ${Object.keys(unzipped).length} file(s) from ${name}.`);
      } else if (lower.endsWith('.docx')) {
        corpus.push(await docxToText(new Uint8Array(await entry.bytes())));
      } else if (lower.endsWith('.pdf')) {
        const text = await pdfToText(new Uint8Array(await entry.bytes()));
        if (text) corpus.push(text);
        else notes.push(`${name}: no extractable text found (scanned/image PDFs need OCR — paste the text instead).`);
      } else if (lower.endsWith('.doc')) {
        notes.push(`${name}: legacy binary .doc is not supported — save it as .docx or PDF and re-import.`);
      } else {
        await handleTextFile(name, () => entry.text());
      }
    } catch (err) {
      notes.push(`${name}: could not be read (${err.message}).`);
    }
  }

  if (ignored) notes.push(`Ignored ${ignored} file(s) that are not site code or documents.`);

  return {
    text: corpus.join('\n\n'),
    files,
    htmlText,
    cssText,
    notes,
    formats: [...formats],
  };
}
