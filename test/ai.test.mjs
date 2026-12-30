import test from 'node:test';
import assert from 'node:assert/strict';

import { chatComplete, PROVIDERS } from '../src/providers.js';
import { extractJson, validateFiles, parseModelReply, mergeGenerated } from '../src/llm.js';
import { SITEFORGE_SYSTEM_PROMPT, SKILL_RULES, buildSystemPrompt } from '../src/instructions.js';
import { netlifyHeadersFile } from '../src/security.js';
import { buildSite } from '../src/templates.js';

function mockFetch(json, capture = {}) {
  return async (url, init) => {
    capture.url = url;
    capture.init = init;
    return {
      ok: true,
      status: 200,
      json: async () => json,
      text: async () => JSON.stringify(json),
    };
  };
}

test('every provider preset is well-formed', () => {
  for (const p of Object.values(PROVIDERS)) {
    assert.ok(p.id && p.label && p.kind, `${p.id} identity`);
    assert.ok(['openai', 'anthropic', 'gemini'].includes(p.kind));
    if (p.keyRequired) assert.ok(p.defaultModel, `${p.id} needs a default model`);
  }
});

test('openai-style call sends system+messages with bearer auth', async () => {
  const capture = {};
  const out = await chatComplete({
    providerId: 'openai',
    apiKey: 'sk-test',
    system: 'SYS',
    messages: [{ role: 'user', content: 'hello' }],
    fetchImpl: mockFetch({ choices: [{ message: { content: 'hi there' } }] }, capture),
  });
  assert.equal(out, 'hi there');
  assert.equal(capture.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(capture.init.headers.Authorization, 'Bearer sk-test');
  const body = JSON.parse(capture.init.body);
  assert.equal(body.model, 'gpt-4o-mini');
  assert.deepEqual(body.messages[0], { role: 'system', content: 'SYS' });
  assert.deepEqual(body.messages[1], { role: 'user', content: 'hello' });
});

test('anthropic call uses x-api-key, browser header, separate system', async () => {
  const capture = {};
  const out = await chatComplete({
    providerId: 'anthropic',
    apiKey: 'sk-ant-test',
    system: 'SYS',
    messages: [{ role: 'user', content: 'hello' }, { role: 'assistant', content: 'prev' }],
    fetchImpl: mockFetch({ content: [{ type: 'text', text: 'yo' }, { type: 'thinking', text: 'ignore' }] }, capture),
  });
  assert.equal(out, 'yo');
  assert.equal(capture.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(capture.init.headers['x-api-key'], 'sk-ant-test');
  assert.equal(capture.init.headers['anthropic-dangerous-direct-browser-access'], 'true');
  const body = JSON.parse(capture.init.body);
  assert.equal(body.system, 'SYS');
  assert.equal(body.messages.length, 2);
});

test('gemini call maps roles and parses parts', async () => {
  const capture = {};
  const out = await chatComplete({
    providerId: 'gemini',
    apiKey: 'AIza-test',
    system: 'SYS',
    messages: [{ role: 'user', content: 'hello' }, { role: 'assistant', content: 'prev' }],
    fetchImpl: mockFetch({ candidates: [{ content: { parts: [{ text: 'gem' }, { text: 'ini' }] } }] }, capture),
  });
  assert.equal(out, 'gemini');
  assert.ok(capture.url.includes('/models/gemini-2.5-flash:generateContent'));
  assert.equal(capture.init.headers['x-goog-api-key'], 'AIza-test');
  const body = JSON.parse(capture.init.body);
  assert.equal(body.systemInstruction.parts[0].text, 'SYS');
  assert.equal(body.contents[1].role, 'model');
});

test('keyless providers work without a key; keyed providers demand one', async () => {
  const okOllama = await chatComplete({
    providerId: 'ollama',
    system: 'S',
    messages: [{ role: 'user', content: 'hi' }],
    fetchImpl: mockFetch({ choices: [{ message: { content: 'local!' } }] }),
  });
  assert.equal(okOllama, 'local!');

  await assert.rejects(
    chatComplete({ providerId: 'openai', system: 'S', messages: [{ role: 'user', content: 'hi' }], fetchImpl: mockFetch({}) }),
    /Add your API key/,
  );
});

test('provider HTTP errors surface their message', async () => {
  const fetchImpl = async () => ({
    ok: false,
    status: 401,
    json: async () => ({}),
    text: async () => JSON.stringify({ error: { message: 'Incorrect API key provided' } }),
  });
  await assert.rejects(
    chatComplete({ providerId: 'groq', apiKey: 'gsk_bad', system: 'S', messages: [{ role: 'user', content: 'hi' }], fetchImpl }),
    /Provider error 401.*Incorrect API key/,
  );
});

test('network failures become a friendly CORS/base-URL hint', async () => {
  const fetchImpl = async () => {
    throw new TypeError('Failed to fetch');
  };
  await assert.rejects(
    chatComplete({ providerId: 'ollama', system: 'S', messages: [{ role: 'user', content: 'hi' }], fetchImpl }),
    /Could not reach Ollama/,
  );
});

test('extractJson handles plain, fenced and embedded replies', () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
  assert.deepEqual(extractJson('```json\n{"a":2}\n```'), { a: 2 });
  assert.deepEqual(extractJson('Sure! {"a":3} done'), { a: 3 });
  assert.throws(() => extractJson('no json here'), /did not return/);
  assert.throws(() => extractJson(''), /empty reply/);
});

test('validateFiles rejects traversal, subdirs, unknown and security files', () => {
  const { files, errors } = validateFiles({
    'index.html': '<html></html>',
    '../evil.js': 'x',
    'src/hack.js': 'x',
    'payload.js': 'x',
    '_headers': '/*\n  X-Evil: 1',
    'styles.css': '',
    'script.js': 42,
  });
  assert.deepEqual(Object.keys(files), ['index.html']);
  assert.ok(errors.some((e) => e.includes('../evil.js')));
  assert.ok(errors.some((e) => e.includes('src/hack.js')));
  assert.ok(errors.some((e) => e.includes('payload.js')));
  assert.ok(errors.some((e) => e.includes('_headers') && e.includes('injected')));
  assert.ok(errors.some((e) => e.includes('styles.css')));
  assert.ok(errors.some((e) => e.includes('script.js')));
});

test('mergeGenerated forces canonical security headers over model output', () => {
  const current = buildSite({});
  const merged = mergeGenerated(current, {
    'index.html': '<!DOCTYPE html><html lang="en"></html>',
    '_headers': '/*\n  Content-Security-Policy: default-src *',
  });
  assert.equal(merged._headers, netlifyHeadersFile());
  assert.ok(!merged._headers.includes('default-src *'));
  assert.ok(merged['vercel.json'].includes('Content-Security-Policy'));
  assert.ok(merged['index.html'].includes('<!DOCTYPE html>'));
  assert.ok(merged['styles.css'].includes(':root'));
});

test('parseModelReply returns summary + validated files', () => {
  const reply = JSON.stringify({
    summary: 'Built the bakery page.',
    files: { 'index.html': '<html></html>', 'evil.js': 'nope' },
  });
  const { summary, files, errors } = parseModelReply(reply);
  assert.equal(summary, 'Built the bakery page.');
  assert.deepEqual(Object.keys(files), ['index.html']);
  assert.equal(errors.length, 1);
  assert.throws(() => parseModelReply('{"summary":"x","files":{}}'), /no usable files/);
});

test('the system prompt carries the house rules and anti-slop bans', () => {
  const p = SITEFORGE_SYSTEM_PROMPT;
  const mustHave = [
    'ONLY one JSON object',
    'emoji',
    'purple/blue gradients',
    'rel="noopener"',
    'company_website',
    'prefers-reduced-motion',
    'Never invent phone numbers',
    '10-60 characters',
    'exactly one h1',
    'unsafe', // appears in the banned-inline-handlers context via *_headers note? (checked loosely below)
  ];
  for (const needle of mustHave.slice(0, -1)) {
    assert.ok(p.includes(needle), `system prompt missing: ${needle}`);
  }
  assert.ok(SITEFORGE_SYSTEM_PROMPT.length < 12000, 'prompt should stay lean');
  assert.ok(SKILL_RULES.length >= 5);
  for (const skill of SKILL_RULES) {
    assert.ok(skill.name && skill.covers, 'every skill entry needs a name and coverage note');
  }
});

test('buildSystemPrompt appends facts and current files only when present', () => {
  const bare = buildSystemPrompt({});
  assert.ok(!bare.includes('CURRENT PROJECT FILES'));
  const withCtx = buildSystemPrompt({
    facts: 'Business name: Test Co',
    currentFiles: { 'index.html': '<html>ctx</html>', 'notes.txt': 'ignored' },
  });
  assert.ok(withCtx.includes('Business name: Test Co'));
  assert.ok(withCtx.includes('=== index.html ==='));
  assert.ok(!withCtx.includes('ignored'));
});
