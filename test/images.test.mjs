import test from 'node:test';
import assert from 'node:assert/strict';

import {
  generateImage, searchStock, insertImageIntoHtml, fitDimensions, slugifyPrompt, imageCapability,
} from '../src/images.js';
import { buildSite } from '../src/templates.js';
import { auditSite } from '../src/audit.js';

const jsonRes = (body, { ok = true, status = 200 } = {}) => ({
  ok,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
});

test('imageCapability covers OpenAI, Gemini and OpenRouter only', () => {
  assert.ok(imageCapability('openai'));
  assert.ok(imageCapability('gemini'));
  assert.ok(imageCapability('openrouter'));
  assert.equal(imageCapability('anthropic'), null);
  assert.equal(imageCapability('groq'), null);
  assert.equal(imageCapability('ollama'), null);
});

test('generateImage via OpenAI sends prompt+model and returns base64', async () => {
  const seen = {};
  const fetchImpl = async (url, init) => {
    seen.url = url;
    seen.init = init;
    return jsonRes({ data: [{ b64_json: 'QUJD' }] });
  };
  const out = await generateImage({ providerId: 'openai', apiKey: 'sk-x', prompt: 'a bakery', fetchImpl });
  assert.equal(out.base64, 'QUJD');
  assert.ok(seen.url.endsWith('/images/generations'));
  assert.equal(seen.init.headers.Authorization, 'Bearer sk-x');
  const body = JSON.parse(seen.init.body);
  assert.equal(body.model, 'gpt-image-1');
  assert.equal(body.prompt, 'a bakery');
});

test('generateImage via Gemini reads inlineData', async () => {
  const seen = {};
  const fetchImpl = async (url, init) => {
    seen.url = url;
    seen.init = init;
    return jsonRes({ candidates: [{ content: { parts: [{ inlineData: { data: 'R0VNIQ==', mimeType: 'image/png' } }] } }] });
  };
  const out = await generateImage({ providerId: 'gemini', apiKey: 'AIza-x', prompt: 'a cat', fetchImpl });
  assert.equal(out.base64, 'R0VNIQ==');
  assert.ok(seen.url.includes('/models/gemini-2.5-flash-image:generateContent'));
  assert.equal(seen.init.headers['x-goog-api-key'], 'AIza-x');
});

test('generateImage refuses unsupported providers and missing keys', async () => {
  await assert.rejects(
    generateImage({ providerId: 'anthropic', apiKey: 'k', prompt: 'x', fetchImpl: async () => jsonRes({}) }),
    /not supported for this provider/,
  );
  await assert.rejects(
    generateImage({ providerId: 'openai', apiKey: '', prompt: 'x', fetchImpl: async () => jsonRes({}) }),
    /Add your API key/,
  );
});

test('searchStock normalizes Openverse results', async () => {
  const fetchImpl = async (url) => {
    assert.ok(url.includes('api.openverse.org'));
    assert.ok(url.includes('q=coffee'));
    return jsonRes({
      results: [{
        id: '1',
        title: 'Coffee cup',
        creator: 'Jane Doe',
        license: 'by',
        licenseUrl: 'https://example.org/cc-by',
        thumbnail: 'https://img.example/thumb.jpg',
        url: 'https://img.example/full.jpg',
        width: 1000,
        height: 800,
      }],
    });
  };
  const results = await searchStock('coffee', { fetchImpl });
  assert.equal(results.length, 1);
  assert.equal(results[0].creator, 'Jane Doe');
  assert.equal(results[0].license, 'BY');
  assert.equal(results[0].thumb, 'https://img.example/thumb.jpg');
});

test('fitDimensions caps the long edge and preserves aspect', () => {
  assert.deepEqual(fitDimensions(1600, 800, 800), { width: 800, height: 400 });
  assert.deepEqual(fitDimensions(400, 300, 800), { width: 400, height: 300 });
  assert.deepEqual(fitDimensions(0, 0, 800), { width: 800, height: 600 });
});

test('insertImageIntoHtml swaps the hero placeholder for an img', () => {
  const files = buildSite({ businessName: 'Img Test Co', industry: 'local', dataNeeds: 'static' });
  const res = insertImageIntoHtml(files['index.html'], 'hero', { src: 'assets/hero.jpg', alt: 'Bakery counter' });
  assert.equal(res.ok, true);
  assert.ok(res.html.includes('<img class="hero-art-img" src="assets/hero.jpg" alt="Bakery counter" width="800" height="600" loading="lazy">'));
  assert.ok(!res.html.includes('class="hero-art reveal"'));
});

test('insertImageIntoHtml swaps the Nth gallery tile and escapes attributes', () => {
  const files = buildSite({ businessName: 'Img Test Co', industry: 'local', dataNeeds: 'static' });
  const res = insertImageIntoHtml(files['index.html'], 'gallery-2', { src: 'assets/g.jpg', alt: 'A "quoted" alt' });
  assert.equal(res.ok, true);
  assert.ok(res.html.includes('alt="A &quot;quoted&quot; alt"'));
  const tiles = [...res.html.matchAll(/tile-art-img/g)].length;
  assert.equal(tiles, 1);
});

test('insertImageIntoHtml reports missing slots honestly', () => {
  const noGallery = buildSite({
    businessName: 'No Gallery Co',
    industry: 'local',
    dataNeeds: 'static',
    sections: { services: true, gallery: false, testimonials: false, pricing: false, faq: false, contact: true },
  });
  const res = insertImageIntoHtml(noGallery['index.html'], 'gallery-1', { src: 'x.jpg', alt: 'x' });
  assert.equal(res.ok, false);
  assert.match(res.message, /does not exist/);
});

test('inserted images keep the audit at 100 (alt + dimensions, self-hosted)', () => {
  const files = buildSite({ businessName: 'Audit Img Co', industry: 'local', dataNeeds: 'static' });
  const hero = insertImageIntoHtml(files['index.html'], 'hero', { src: 'assets/hero.jpg', alt: 'Hero photo' });
  const gal = insertImageIntoHtml(hero.html, 'gallery-1', { src: 'assets/g1.jpg', alt: 'Gallery photo' });
  const audit = auditSite({ ...files, 'index.html': gal.html });
  assert.equal(audit.score, 100, `failures: ${audit.failed.map((f) => f.id).join(', ')}`);
});

test('slugifyPrompt makes short safe names', () => {
  assert.equal(slugifyPrompt('A Sunlit Bakery Counter!'), 'a-sunlit-bakery-counter');
  assert.equal(slugifyPrompt('!!!'), 'image');
});
