import test from 'node:test';
import assert from 'node:assert/strict';

import { extractColors, extractFonts, buildImportedPalette, normalizeHex } from '../src/styleExtract.js';
import { validateJs, validateCss, validateJson, validateHtml, validateFile } from '../src/validate.js';
import { adviseHosting, deployWorkflow, hostingPlanMd } from '../src/hosting.js';
import { repoToRawUrl, parseSkillMarkdown, fetchSkill } from '../src/skills.js';
import { testConnector, parseRpcBody, describeConnectorResult } from '../src/mcp.js';
import { importEntries, docxToText, pdfToText } from '../src/importer.js';
import { extractBriefFromText, stripHtml } from '../src/briefExtract.js';
import { createZip } from '../src/zip.js';
import { buildSite } from '../src/templates.js';
import { PALETTES } from '../src/tokens.js';
import { validateFiles } from '../src/llm.js';
import { adviseStack } from '../src/stackAdvisor.js';

const SAMPLE_CSS = `
body { font-family: 'Inter', sans-serif; color: #1a1a1a; background: #ffffff; }
h1 { font-family: 'Playfair Display', serif; color: #b2492b; }
a { color: #b2492b; }
.btn { background: #b2492b; color: #ffffff; }
.card { background: #f5efe6; border-color: #d8c9a8; }
footer { background: #1a1a1a; color: #f5efe6; }
`;

test('extractColors ranks by frequency and normalizes hex', () => {
  const ranked = extractColors(SAMPLE_CSS);
  assert.equal(ranked[0].hex, '#b2492b');
  assert.equal(normalizeHex('#abc'), '#aabbcc');
  assert.equal(normalizeHex('#aabbccdd'), '#aabbcc');
  assert.equal(normalizeHex('#xyz'), null);
});

test('buildImportedPalette picks accent, fonts and mode from a stylesheet', () => {
  const { palette, fonts } = buildImportedPalette({
    url: 'https://www.example.com/menu',
    html: `<html><head><link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700&family=Inter:wght@400&display=swap" rel="stylesheet"><style>${SAMPLE_CSS}</style></head></html>`,
    css: SAMPLE_CSS,
  });
  assert.equal(palette.accent, '#b2492b');
  assert.equal(palette.mode, 'light');
  assert.equal(fonts.display, 'Playfair Display');
  assert.equal(fonts.body, 'Inter');
  assert.ok(palette.display.includes('Playfair Display'));
  assert.equal(palette.label, 'Imported · example.com');
});

test('extractFonts falls back to Google families', () => {
  const fonts = extractFonts('<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,700&family=Archivo&display=swap">', '');
  assert.ok(fonts.families.includes('Fraunces'));
});

test('validateJs catches syntax errors without running code', () => {
  assert.equal(validateJs('const x = 1;').ok, true);
  const bad = validateJs('const x = ;');
  assert.equal(bad.ok, false);
  assert.match(bad.error, /Unexpected/);
});

test('validateCss reports unclosed and unexpected braces with lines', () => {
  assert.equal(validateCss('a { color: red; }').ok, true);
  const unclosed = validateCss('a {\n  color: red;\n');
  assert.equal(unclosed.ok, false);
  assert.equal(unclosed.line, 1);
  const extra = validateCss('a { color: red; } }');
  assert.equal(extra.ok, false);
  assert.match(extra.error, /Unexpected/);
});

test('validateJson maps the error position to a line', () => {
  assert.equal(validateJson('{"a":1}').ok, true);
  const bad = validateJson('{\n  "a": }');
  assert.equal(bad.ok, false);
  assert.ok(bad.line >= 1);
});

test('validateHtml catches mismatched tags and duplicate ids', () => {
  assert.equal(validateHtml('<!DOCTYPE html><html lang="en"><body><main></main></body></html>').ok, true);
  const mismatch = validateHtml('<!DOCTYPE html><html><body><div><p>hi</div></body></html>');
  assert.equal(mismatch.ok, false);
  const dup = validateHtml('<!DOCTYPE html><html><body><p id="x">1</p><p id="x">2</p></body></html>');
  assert.equal(dup.ok, true);
  assert.ok(dup.warnings.some((w) => w.message.includes('Duplicate id')));
});

test('validateFile dispatches by extension and defers Python to CI', () => {
  assert.equal(validateFile('app.js', 'const x=1;').ok, true);
  assert.equal(validateFile('main.py', 'x = 1').ok, true);
  assert.match(validateFile('main.py', 'x = 1').note, /CI/);
  assert.equal(validateFile('data.json', '{bad').ok, false);
});

test('hosting advisor: $0 static recommends Cloudflare Pages, no backend layer', () => {
  const h = adviseHosting({ budget: '0', needsBackend: false });
  assert.ok(h.recommendations[0].service.includes('Cloudflare'));
  assert.ok(!h.recommendations.some((r) => r.layer === 'Backend'));
  assert.equal(h.deployTool, 'pages');
});

test('hosting advisor: small budget backend recommends Fly + managed Postgres', () => {
  const h = adviseHosting({ budget: '5', needsBackend: true, database: 'postgresql' });
  const services = h.recommendations.map((r) => r.service).join(' ');
  assert.match(services, /Fly\.io/);
  assert.match(services, /Neon/);
  assert.equal(h.deployTool, 'fly');
});

test('deploy workflows: Pages for static, test+deploy for backend', () => {
  const staticAdvice = adviseStack({ text: 'photographer portfolio', dataNeeds: 'auto' });
  const staticHosting = adviseHosting({ needsBackend: false });
  const wf = deployWorkflow(staticAdvice, staticHosting);
  assert.ok(wf.includes('configure-pages'));
  assert.ok(wf.includes('deploy-pages'));

  const backendAdvice = adviseStack({ text: '', dataNeeds: 'accounts' });
  const backendHosting = adviseHosting({ budget: '5', needsBackend: true, database: 'postgresql' });
  const bwf = deployWorkflow(backendAdvice, backendHosting);
  assert.ok(bwf.includes('setup-node'));
  assert.ok(bwf.includes('node --check'));
  assert.ok(bwf.includes('FLY_API_TOKEN'));
  assert.ok(bwf.includes('secrets.'));
});

test('hosting plan markdown carries secrets, steps and the stack judgement', () => {
  const advice = adviseStack({ text: '', dataNeeds: 'accounts' });
  const hosting = adviseHosting({ budget: '5', needsBackend: true, database: 'postgresql' });
  const md = hostingPlanMd({ projectName: 'Test Co', advice, hosting });
  assert.ok(md.includes('JWT_SECRET'));
  assert.ok(md.includes('PostgreSQL'));
  assert.ok(md.includes('Argon2id'));
  assert.match(md, /Estimated running cost/);
});

test('repoToRawUrl handles repo, blob, tree and raw URLs', () => {
  assert.equal(
    repoToRawUrl('https://github.com/owner/repo'),
    'https://raw.githubusercontent.com/owner/repo/HEAD/SKILL.md',
  );
  assert.equal(
    repoToRawUrl('https://github.com/o/r/blob/main/skills/x/SKILL.md'),
    'https://raw.githubusercontent.com/o/r/main/skills/x/SKILL.md',
  );
  assert.equal(
    repoToRawUrl('https://raw.githubusercontent.com/o/r/main/SKILL.md'),
    'https://raw.githubusercontent.com/o/r/main/SKILL.md',
  );
  assert.throws(() => repoToRawUrl('https://example.com/nope'), /GitHub URL/);
});

test('parseSkillMarkdown reads frontmatter name and description', () => {
  const md = '---\nname: taste-rules\ndescription: Anti-slop design rules\n---\n# Taste\nDo the thing.';
  const parsed = parseSkillMarkdown(md, 'fallback');
  assert.equal(parsed.name, 'taste-rules');
  assert.equal(parsed.description, 'Anti-slop design rules');
});

test('fetchSkill fetches, parses, and reports 404s plainly', async () => {
  const md = '---\nname: demo-skill\ndescription: Demo\n---\n# Demo\nBody.';
  const okFetch = async () => ({ ok: true, status: 200, text: async () => md });
  const skill = await fetchSkill('https://github.com/o/demo-skill', okFetch);
  assert.equal(skill.name, 'demo-skill');
  const notFound = async () => ({ ok: false, status: 404, text: async () => 'Not Found' });
  await assert.rejects(fetchSkill('https://github.com/o/missing', notFound), /returned 404/);
});

test('testConnector handshakes and lists tools (mocked)', async () => {
  const bodies = [];
  const fetchImpl = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    const isInit = bodies.length === 1;
    const payload = isInit
      ? { jsonrpc: '2.0', id: 1, result: { protocolVersion: '2024-11-05', serverInfo: { name: 'files-mcp', version: '1.2' } } }
      : { jsonrpc: '2.0', id: 2, result: { tools: [{ name: 'read_file' }, { name: 'write_file' }] } };
    return { ok: true, status: 200, text: async () => JSON.stringify(payload) };
  };
  const result = await testConnector('https://mcp.example.com/mcp', fetchImpl);
  assert.equal(result.serverInfo.name, 'files-mcp');
  assert.deepEqual(result.tools, ['read_file', 'write_file']);
  assert.equal(bodies[0].method, 'initialize');
  assert.match(describeConnectorResult(result), /read_file/);
});

test('parseRpcBody handles SSE-framed responses', () => {
  const parsed = parseRpcBody('event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"ok":true}}\n\n');
  assert.deepEqual(parsed.result, { ok: true });
});

test('docxToText extracts paragraphs from a stored-entry docx', async () => {
  const xml = '<?xml version="1.0"?><w:document><w:body>'
    + '<w:p><w:r><w:t>Spice Route Kitchen</w:t></w:r></w:p>'
    + '<w:p><w:r><w:t>Slow food, fast city.</w:t></w:r></w:p>'
    + '</w:body></w:document>';
  const bytes = createZip({ 'word/document.xml': xml });
  const text = await docxToText(bytes);
  assert.ok(text.includes('Spice Route Kitchen'));
  assert.ok(text.includes('Slow food, fast city.'));
});

test('pdfToText extracts Tj strings from a content stream', async () => {
  const pdf = `%PDF-1.4\n1 0 obj << /Length 60 >> stream\nBT /F1 24 Tf (Hello Bakery World) Tj ET\nendstream endobj\n`;
  const text = await pdfToText(new TextEncoder().encode(pdf));
  assert.ok(text.includes('Hello Bakery World'));
});

test('importEntries maps a zipped site and collects its brief text', async () => {
  const zip = createZip({
    'index.html': '<!DOCTYPE html><html lang="en"><head><title>Cafe Aroma</title></head><body><h1>Cafe Aroma</h1></body></html>',
    'styles.css': 'body { color: #333333; font-family: Georgia, serif; }',
    'README.md': '# Cafe Aroma\n\n## Coffee, slow mornings\n\nA cosy cafe in Pune serving single-origin coffee and fresh bakes since 2019. Email hello@cafearoma.example.',
  });
  const result = await importEntries([{
    name: 'cafe-site.zip',
    text: async () => '',
    bytes: async () => zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength),
  }]);
  assert.ok(result.files['index.html'].includes('Cafe Aroma'));
  assert.equal(result.files['styles.css'].includes('#333333'), true);
  assert.ok(result.text.includes('cosy cafe in Pune'));
  assert.ok(result.formats.includes('ZIP'));
});

test('extractBriefFromText pulls name, tagline, description, email and city', () => {
  const md = '# Spice Route\n\n## Slow food, fast city\n\nSpice Route is a family-run kitchen based in Kochi serving coastal Kerala classics with a modern touch. Write to hello@spiceroot.example for bookings.';
  const brief = extractBriefFromText(md);
  assert.equal(brief.businessName, 'Spice Route');
  assert.equal(brief.tagline, 'Slow food, fast city');
  assert.ok(brief.description.includes('family-run kitchen'));
  assert.equal(brief.email, 'hello@spiceroot.example');
  assert.equal(brief.city, 'Kochi');
});

test('stripHtml removes scripts, styles and tags', () => {
  const text = stripHtml('<html><head><style>x{}</style><script>evil()</script></head><body><h1>Title</h1><p>Body &amp; soul</p></body></html>');
  assert.ok(text.includes('Title'));
  assert.ok(text.includes('Body & soul'));
  assert.ok(!text.includes('evil'));
});

test('buildSite honours a custom palette override (imported DNA)', () => {
  const files = buildSite({
    businessName: 'DNA Test',
    industry: 'local',
    paletteId: 'industrial',
    palette: { ...PALETTES.editorial, accent: '#123456', label: 'Imported · test' },
    sections: { services: true, gallery: false, testimonials: false, pricing: false, faq: false, contact: true },
  });
  assert.ok(files['styles.css'].includes('--accent: #123456'));
});

test('validateFiles accepts workflow files and HOSTING.md from models', () => {
  const { files, errors } = validateFiles({
    '.github/workflows/deploy.yml': 'name: Deploy\n',
    'HOSTING.md': '# Hosting\n',
    'index.html': '<html></html>',
    '.github/workflows/../../evil.yml': 'x',
  });
  assert.ok(files['.github/workflows/deploy.yml']);
  assert.ok(files['HOSTING.md']);
  assert.ok(errors.some((e) => e.includes('evil')));
});
