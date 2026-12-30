import test from 'node:test';
import assert from 'node:assert/strict';

import { parseCookies, sessionCookie, csrfCookie, clearCookie, csrfValid } from '../server/cookies.mjs';
import { createRateLimiter } from '../server/rateLimit.mjs';
import { AGENTS, ALL_AGENT_IDS, agentInstructions } from '../src/agents.js';
import { buildSystemPrompt } from '../src/instructions.js';
import { adviseStack } from '../src/stackAdvisor.js';
import { contrastRatio, buildImportedPalette } from '../src/styleExtract.js';
import { searchStock } from '../src/images.js';
import { buildSite } from '../src/templates.js';
import { auditSite } from '../src/audit.js';

const jsonRes = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });

// ---------- cookies ----------
test('parseCookies decodes values and tolerates junk', () => {
  const jar = parseCookies('a=1; sf_session=abc%20def; flag; b=2');
  assert.equal(jar.a, '1');
  assert.equal(jar.sf_session, 'abc def');
  assert.equal(jar.b, '2');
});

test('session and CSRF cookies carry the right flags', () => {
  const s = sessionCookie('tok', { secure: true });
  assert.match(s, /^sf_session=tok;/);
  assert.match(s, /HttpOnly/);
  assert.match(s, /SameSite=Lax/);
  assert.match(s, /Secure/);
  const prefixed = sessionCookie('tok', { secure: true, hostPrefix: true });
  assert.match(prefixed, /^__Host-sf_session=/);
  const csrf = csrfCookie('ctok', {});
  assert.ok(!csrf.includes('HttpOnly'), 'CSRF cookie must be JS-readable (double-submit)');
  assert.match(clearCookie('sf_session'), /Max-Age=0/);
});

test('csrfValid requires an exact cookie/header match', () => {
  assert.equal(csrfValid({ sf_csrf: 'abc' }, { 'x-csrf-token': 'abc' }), true);
  assert.equal(csrfValid({ sf_csrf: 'abc' }, { 'x-csrf-token': 'abd' }), false);
  assert.equal(csrfValid({ sf_csrf: 'abc' }, {}), false);
  assert.equal(csrfValid({}, { 'x-csrf-token': 'abc' }), false);
  assert.equal(csrfValid('sf_csrf=abc', { 'x-csrf-token': 'abc' }), true);
});

// ---------- rate limiter ----------
test('in-memory limiter enforces limits and resets after the window', async () => {
  let now = 1000000;
  const limiter = createRateLimiter({ now: () => now });
  assert.equal(limiter.backend, 'memory');
  const r1 = await limiter.check('k', 2, 60);
  const r2 = await limiter.check('k', 2, 60);
  const r3 = await limiter.check('k', 2, 60);
  assert.equal(r1.allowed, true);
  assert.equal(r2.remaining, 0);
  assert.equal(r3.allowed, false);
  now += 61000;
  const r4 = await limiter.check('k', 2, 60);
  assert.equal(r4.allowed, true);
});

test('redis limiter pipelines INCR+PTTL and sets expiry on first hit', async () => {
  const calls = [];
  const responses = [
    [{ result: 1 }, { result: -1 }],
    [{ result: 1 }],
    [{ result: 2 }, { result: 59000 }],
  ];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return jsonRes(responses[calls.length - 1] ?? [{ result: 0 }]);
  };
  const limiter = createRateLimiter({
    redisUrl: 'https://redis.example.com',
    redisToken: 'tok',
    fetchImpl,
    now: () => 1700000000000,
  });
  assert.equal(limiter.backend, 'redis');
  const first = await limiter.check('auth:1.2.3.4', 20, 60);
  assert.equal(first.allowed, true);
  assert.equal(first.backend, 'redis');
  assert.equal(calls.length, 2, 'first hit must set the expiry');
  assert.match(JSON.stringify(calls[1].init.body), /EXPIRE/);
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');
  const second = await limiter.check('auth:1.2.3.4', 20, 60);
  assert.equal(second.remaining, 18);
  assert.equal(calls.length, 3, 'no extra expiry call once the key has a TTL');
});

test('redis failures fall back to the in-memory limiter', async () => {
  const limiter = createRateLimiter({
    redisUrl: 'https://redis.example.com',
    redisToken: 'tok',
    fetchImpl: async () => {
      throw new Error('down');
    },
  });
  const result = await limiter.check('k', 5, 60);
  assert.equal(result.backend, 'memory');
  assert.equal(result.allowed, true);
});

// ---------- agents ----------
test('agent registry is complete and instructions filter correctly', () => {
  assert.deepEqual(ALL_AGENT_IDS, ['planner', 'designer', 'developer', 'security', 'auditor']);
  const only = agentInstructions(['designer']);
  assert.ok(only.includes('Designer'));
  assert.ok(!only.includes('Planner'));
});

test('system prompt composes enabled text agents, auditor stays out of the prompt', () => {
  const withAgents = buildSystemPrompt({ agents: ['planner', 'developer'] });
  assert.ok(withAgents.includes('ACTIVE AGENTS'));
  assert.ok(withAgents.includes('Planner'));
  const auditorOnly = buildSystemPrompt({ agents: ['auditor'] });
  assert.ok(!auditorOnly.includes('ACTIVE AGENTS'), 'auditor is deterministic code, not prompt text');
});

// ---------- intelligence: advisor confidence ----------
test('advisor auto mode reports weighted scores and confidence', () => {
  const commerce = adviseStack({ text: 'online shop with checkout and payment', dataNeeds: 'auto' });
  assert.ok(commerce.scores.commerce > 0);
  assert.ok(commerce.confidence >= 60, `confidence was ${commerce.confidence}`);
  assert.ok(commerce.reasons.some((r) => r.includes('confidence')));

  const plain = adviseStack({ text: 'photographer portfolio', dataNeeds: 'auto' });
  assert.equal(plain.needsBackend, false);
  assert.equal(plain.scores.commerce, 0);
  assert.equal(plain.confidence, 100);
});

// ---------- intelligence: palette contrast ----------
test('contrastRatio follows WCAG (21:1 black/white, 1:1 same colour)', () => {
  assert.ok(Math.abs(contrastRatio('#000000', '#ffffff') - 21) < 0.6);
  assert.equal(contrastRatio('#808080', '#808080'), 1);
  assert.ok(contrastRatio('#b2492b', '#ffffff') > 4.5);
});

test('buildImportedPalette surfaces contrast warnings', () => {
  const { warnings } = buildImportedPalette({
    url: 'https://lowcontrast.example/',
    html: '<style>body{background:#fdf6ec;color:#e8dcc8} h1{color:#f2e3c6} a{color:#e8dcc8}</style>',
    css: 'body{background:#fdf6ec;color:#e8dcc8} h1{color:#f2e3c6}',
  });
  assert.ok(Array.isArray(warnings));
  assert.ok(warnings.length >= 1, 'near-invisible text on near-white must warn');
});

// ---------- intelligence: stock relevance ----------
test('searchStock ranks by relevance score (query match beats API order)', async () => {
  const fetchImpl = async () => jsonRes({
    results: [
      { id: 'a', title: 'Misty mountains at dawn', creator: 'Ann', license: 'nc', thumbnail: 'https://img.example/a.jpg', url: 'https://img.example/a-full.jpg', width: 800, height: 600 },
      { id: 'b', title: 'Coffee beans closeup', creator: 'Bob', license: 'by', thumbnail: 'https://img.example/b.jpg', url: 'https://img.example/b-full.jpg', width: 2000, height: 1200 },
    ],
  });
  const results = await searchStock('coffee', { fetchImpl });
  assert.equal(results[0].id, 'b');
  assert.ok(results[0].score > results[1].score);
});

// ---------- personas (user-flow acceptance fixtures) ----------
function personaBrief(overrides = {}) {
  return {
    businessName: 'Persona Co',
    tagline: 'Solid work, honestly priced',
    description: 'A dependable small business with careful work, fair prices and friendly service on every job.',
    city: 'Pune',
    email: 'hello@personaco.example',
    industry: 'local',
    paletteId: 'editorial',
    seed: 1,
    sections: { services: true, gallery: true, testimonials: true, pricing: false, faq: true, contact: true },
    ...overrides,
  };
}

test('persona: freelancer agency gets accounts on PostgreSQL', () => {
  const files = buildSite(personaBrief({
    industry: 'agency',
    description: 'Agency client portal with login and dashboards for our clients to track deliverables.',
  }));
  assert.ok(files['server/src/auth.js'], 'agency persona needs the auth backend');
  assert.ok(files['server/schema.sql'].includes('CREATE TABLE IF NOT EXISTS users'));
  assert.equal(auditSite(files).score, 100);
});

test('persona: local bakery gets SQLite bookings, audit-clean', () => {
  const files = buildSite(personaBrief({
    businessName: 'Bakery Persona',
    description: 'Neighbourhood bakery where customers book a table and appointment a day ahead.',
  }));
  assert.ok(files['server/src/db.js'].includes('better-sqlite3'), 'bookings persona should land on SQLite');
  assert.ok(files['server/package.json'].includes('better-sqlite3'));
  assert.equal(auditSite(files).score, 100);
});

test('persona: student portfolio stays static and fast', () => {
  const files = buildSite(personaBrief({
    industry: 'portfolio',
    businessName: 'Student Persona',
    description: 'Photographer portfolio with selected work and contact details for shoots.',
    dataNeeds: 'auto',
  }));
  assert.ok(!Object.keys(files).some((k) => k.startsWith('server/')));
  assert.equal(auditSite(files).score, 100);
});

test('persona: SaaS founder gets FastAPI + PostgreSQL accounts', () => {
  const files = buildSite(personaBrief({
    industry: 'saas',
    businessName: 'SaaS Persona',
    description: 'Machine learning predictions dashboard with login for paying teams and analytics.',
  }));
  assert.ok(files['server/app/main.py'], 'AI/data persona should get FastAPI');
  assert.ok(files['server/requirements.txt'].includes('psycopg'));
  assert.equal(auditSite(files).score, 100);
});
