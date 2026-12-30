import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { buildSite, inlineForPreview, INDUSTRIES } from '../src/templates.js';
import { auditSite } from '../src/audit.js';
import { PALETTES, rootTokens } from '../src/tokens.js';
import { contentSecurityPolicy, netlifyHeadersFile, vercelHeadersFile } from '../src/security.js';
import { createZip, crc32 } from '../src/zip.js';

function briefFor(industry, overrides = {}) {
  return {
    businessName: 'The Copper Crust',
    tagline: 'Sourdough, pastries and cakes baked at dawn',
    description: 'A neighbourhood bakery baking slow-fermented sourdough, seasonal pastries and celebration cakes to order, every morning.',
    city: 'Jaipur',
    email: 'hello@coppercrust.example',
    industry,
    paletteId: 'editorial',
    seed: 1,
    sections: { services: true, gallery: true, testimonials: true, pricing: true, faq: true, contact: true },
    ...overrides,
  };
}

const failedIds = (files) => auditSite(files).failed.map((c) => c.id);

test('buildSite produces the full deployable file set', () => {
  const files = buildSite(briefFor('local'));
  assert.deepEqual(Object.keys(files), [
    'index.html',
    'styles.css',
    'script.js',
    '_headers',
    'vercel.json',
    'sitemap.xml',
    'robots.txt',
    'README.md',
  ]);
  assert.ok(files['index.html'].startsWith('<!DOCTYPE html>'));
  assert.ok(files['index.html'].includes('The Copper Crust'));
  assert.ok(files['index.html'].includes('Sourdough, pastries'));
  assert.ok(files['index.html'].includes('Jaipur'));
  assert.ok(files['script.js'].includes('company_website'));
  assert.ok(files['robots.txt'].includes('Sitemap:'));
  assert.ok(files['sitemap.xml'].includes('<urlset'));
});

test('every industry template passes its own audit at 100/100', () => {
  for (const industry of Object.keys(INDUSTRIES)) {
    const files = buildSite(briefFor(industry));
    const audit = auditSite(files);
    assert.equal(audit.score, 100, `${industry} scored ${audit.score}: ${audit.failed.map((f) => f.id).join(', ')}`);
    assert.equal(audit.failed.length, 0);
  }
});

test('every palette produces valid tokens and a clean audit', () => {
  for (const [id, palette] of Object.entries(PALETTES)) {
    const tokens = rootTokens(palette);
    assert.ok(tokens.includes(`--accent: ${palette.accent};`), `${id} accent token`);
    assert.ok(tokens.includes(`color-scheme: ${palette.mode};`), `${id} colour scheme`);
    const files = buildSite(briefFor('local', { paletteId: id }));
    assert.equal(auditSite(files).score, 100, `${id} palette`);
  }
});

test('sections toggle removes the pricing section entirely', () => {
  const withPricing = buildSite(briefFor('local'))['index.html'];
  const without = buildSite(briefFor('local', {
    sections: { services: true, gallery: true, testimonials: true, pricing: false, faq: true, contact: true },
  }))['index.html'];
  assert.ok(withPricing.includes('id="pricing"'));
  assert.ok(!without.includes('id="pricing"'));
  assert.ok(!without.includes('#pricing'));
});

test('buildSite is deterministic for the same brief and seed', () => {
  const a = buildSite(briefFor('agency'));
  const b = buildSite(briefFor('agency'));
  assert.deepEqual(a, b);
});

test('user text is HTML-escaped in the generated page', () => {
  const files = buildSite(briefFor('local', { businessName: '<script>alert(1)</script>', tagline: '"><img src=x onerror=alert(1)>' }));
  const html = files['index.html'];
  // No raw injected markup anywhere — including inside JSON-LD.
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(!html.includes('<img src=x onerror'));
  assert.ok(!html.includes('</script>"'));
  // The escaped forms are present instead.
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('&lt;img'));
});

test('security files carry a strict CSP and the standard headers', () => {
  const csp = contentSecurityPolicy();
  assert.ok(csp.includes("script-src 'self'"));
  assert.ok(csp.includes("frame-ancestors 'none'"));
  assert.ok(!csp.includes('unsafe-inline'), 'CSP must never allow inline script/style');
  assert.ok(!csp.includes('unsafe-eval'));

  const netlify = netlifyHeadersFile();
  assert.ok(netlify.startsWith('/*'));
  assert.match(netlify, /Strict-Transport-Security: max-age=63072000/);
  assert.match(netlify, /X-Content-Type-Options: nosniff/);

  const vercel = JSON.parse(vercelHeadersFile());
  assert.equal(vercel.headers.length, 1);
  assert.equal(vercel.headers[0].source, '/(.*)');
  const keys = vercel.headers[0].headers.map((h) => h.key);
  assert.ok(keys.includes('Content-Security-Policy'));
  assert.ok(keys.includes('X-Frame-Options'));
});

test('audit catches a missing title', () => {
  const files = buildSite(briefFor('local'));
  files['index.html'] = files['index.html'].replace(/<title>.*<\/title>/, '');
  assert.ok(failedIds(files).includes('title'));
  assert.ok(auditSite(files).score < 100);
});

test('audit catches a missing CSP', () => {
  const files = buildSite(briefFor('local'));
  files._headers = files._headers.replace(/Content-Security-Policy:.*\n/, '');
  files['vercel.json'] = '{"headers":[]}';
  assert.ok(failedIds(files).includes('csp'));
});

test('audit catches target=_blank without rel=noopener', () => {
  const files = buildSite(briefFor('local'));
  files['index.html'] = files['index.html'].replace('</body>', '<a href="https://example.org" target="_blank">x</a></body>');
  assert.ok(failedIds(files).includes('noopener'));
});

test('audit catches inline event handlers and javascript: hrefs', () => {
  const files = buildSite(briefFor('local'));
  files['index.html'] = files['index.html'].replace('</body>', '<button onclick="steal()">x</button><a href="javascript:steal()">y</a></body>');
  const ids = failedIds(files);
  assert.ok(ids.includes('no-inline-handlers'));
  assert.ok(ids.includes('no-js-hrefs'));
});

test('audit catches broken JSON-LD and a missing honeypot', () => {
  const files = buildSite(briefFor('local'));
  files['index.html'] = files['index.html'].replace(/\{[\s\S]*?\}/, '{not json');
  files['index.html'] = files['index.html'].replace(/name="company_website"/, 'name="website"');
  const ids = failedIds(files);
  assert.ok(ids.includes('json-ld'));
  assert.ok(ids.includes('honeypot'));
});

test('audit catches skipped heading levels and unlabelled inputs', () => {
  const files = buildSite(briefFor('local'));
  // h1 (hero) straight to h4 (services title) skips two levels.
  files['index.html'] = files['index.html'].replace('<h2 id="services-title">', '<h4 id="services-title">');
  files['index.html'] = files['index.html'].replace('<label for="f-email">', '<label>');
  const ids = failedIds(files);
  assert.ok(ids.includes('heading-order'));
  assert.ok(ids.includes('form-labels'));
});

test('inlineForPreview inlines CSS and JS, leaving no external references', () => {
  const files = buildSite(briefFor('local'));
  const preview = inlineForPreview(files);
  assert.ok(preview.includes('<style>'));
  assert.ok(preview.includes('[data-nav-toggle]'));
  assert.ok(!preview.includes('href="styles.css"'));
  assert.ok(!preview.includes('src="script.js"'));
  assert.ok(preview.includes(PALETTES.editorial.accent));
});

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('createZip emits a structurally valid archive', () => {
  const bytes = createZip({ 'a.txt': 'hello', 'dir/b.txt': 'world' }, new Date(2026, 0, 15, 12, 0, 0));
  assert.equal(bytes[0], 0x50); // P
  assert.equal(bytes[1], 0x4b); // K
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);

  const text = new TextDecoder().decode(bytes);
  assert.ok(text.includes('a.txt'));
  assert.ok(text.includes('dir/b.txt'));
  assert.ok(text.includes('hello'));

  // EOCD record sits at the very end; entry count lives at offset +10.
  const eocd = bytes.length - 22;
  assert.equal(bytes[eocd], 0x50);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(view.getUint32(eocd, true), 0x06054b50);
  assert.equal(view.getUint16(eocd + 10, true), 2);
});

test('builder shell keeps inactive panes hidden', () => {
  // Regression guard: the pane display rules (display:grid) must not
  // override the hidden attribute, or Preview/Code/Audit stack on
  // top of each other instead of swapping.
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important/);
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="pane-code" hidden'));
  assert.ok(html.includes('id="pane-audit" hidden'));
  assert.ok(!html.includes('id="pane-preview" hidden'));
});

test('generated index.html is complete and self-consistent', () => {
  const html = buildSite(briefFor('saas'))['index.html'];
  for (const needle of ['<main id="main">', 'skip-link', 'property="og:title"', 'application/ld+json', 'data-contact-form', 'name="company_website"', 'data-year']) {
    assert.ok(html.includes(needle), `missing ${needle}`);
  }
  assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
});
