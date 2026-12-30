import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { adviseStack, adviceSummary } from '../src/stackAdvisor.js';
import { buildSite } from '../src/templates.js';
import { backendFiles } from '../src/backend.js';
import { auditSite } from '../src/audit.js';
import { validateFiles } from '../src/llm.js';

function brief(overrides = {}) {
  return {
    businessName: 'Test Co',
    tagline: 'Reliable service, honest prices',
    description: 'A reliable local service with fair pricing and careful work on every job, every time.',
    city: 'Jaipur',
    email: 'hello@testco.example',
    industry: 'local',
    paletteId: 'editorial',
    seed: 1,
    sections: { services: true, gallery: true, testimonials: true, pricing: false, faq: true, contact: true },
    ...overrides,
  };
}

test('advisor: forced static always wins', () => {
  const a = adviseStack({ text: 'login shop dashboard blog', dataNeeds: 'static' });
  assert.equal(a.needsBackend, false);
  assert.equal(a.database, null);
});

test('advisor: accounts -> Express + PostgreSQL with auth', () => {
  const a = adviseStack({ text: '', dataNeeds: 'accounts' });
  assert.equal(a.backend, 'express');
  assert.equal(a.database, 'postgresql');
  assert.equal(a.auth, true);
});

test('advisor: plain local bookings -> SQLite, no auth', () => {
  const a = adviseStack({ text: 'yoga studio, book a class or an appointment', dataNeeds: 'auto' });
  assert.equal(a.needsBackend, true);
  assert.equal(a.database, 'sqlite');
  assert.equal(a.resource, 'bookings');
  assert.equal(a.auth, false);
});

test('advisor: commerce words -> orders on PostgreSQL', () => {
  const a = adviseStack({ text: 'cake shop with online ordering, checkout and payment', dataNeeds: 'auto' });
  assert.equal(a.resource, 'orders');
  assert.equal(a.database, 'postgresql');
  assert.equal(a.commerce, true);
});

test('advisor: blog/CMS content -> MongoDB posts on Express', () => {
  const a = adviseStack({ text: 'a blog to publish posts and articles', dataNeeds: 'auto' });
  assert.equal(a.database, 'mongodb');
  assert.equal(a.resource, 'posts');
  assert.equal(a.backend, 'express');
});

test('advisor: AI/data brief -> FastAPI', () => {
  const a = adviseStack({ text: 'machine learning predictions dashboard with login', dataNeeds: 'auto' });
  assert.equal(a.backend, 'fastapi');
  assert.equal(a.database, 'postgresql');
  assert.equal(a.auth, true);
});

test('advisor: plain portfolio text stays static', () => {
  const a = adviseStack({ text: 'photographer portfolio with selected work', dataNeeds: 'auto', industry: 'portfolio' });
  assert.equal(a.needsBackend, false);
  assert.match(adviceSummary(a), /Static site only/);
});

test('buildSite with accounts adds a complete backend and passes the audit', () => {
  const files = buildSite(brief({ dataNeeds: 'accounts' }));
  for (const name of [
    'server/package.json',
    'server/src/app.js',
    'server/src/auth.js',
    'server/src/db.js',
    'server/src/routes/resource.js',
    'server/schema.sql',
    'server/.env.example',
    'server/README.md',
    '.gitignore',
  ]) {
    assert.ok(files[name], `missing ${name}`);
  }
  assert.ok(!('server/.env' in files), 'a real .env must never be generated');
  assert.ok(files['index.html'].includes('data-auth-form="login"'));
  assert.ok(files['index.html'].includes('data-auth-form="register"'));
  assert.ok(files['script.js'].includes('/api/auth/'));
  assert.equal(auditSite(files).score, 100);
  assert.ok(files['README.md'].includes('Backend & database'));
});

test('generated Node backend hashes with Argon2id and keeps secrets server-side', () => {
  const advice = adviseStack({ text: '', dataNeeds: 'accounts' });
  const files = backendFiles(advice);
  const all = Object.values(files).join('\n');
  assert.ok(all.includes('argon2id'), 'Argon2id hashing required');
  assert.ok(all.includes('httpOnly: true'), 'sessions must be httpOnly cookies');
  assert.ok(all.includes('process.env.JWT_SECRET'), 'JWT secret from env only');
  assert.ok(all.includes('$1'), 'parameterized queries required');
  assert.ok(!all.includes('createHash'), 'no createHash password hashing');
  assert.ok(!/md5|sha1/i.test(all.replace(/\s+/g, ' ')) || all.includes('never MD5'), 'no weak hashes');
  const pkg = JSON.parse(files['server/package.json']);
  assert.ok(pkg.dependencies.argon2, 'argon2 dependency declared');
  assert.ok(pkg.dependencies.pg, 'pg driver declared for PostgreSQL');
  assert.ok(files['server/.env.example'].includes('replace-with-at-least-32-random-characters'));
  assert.ok(files['server/.gitignore'].includes('.env'));
  assert.ok(files['server/schema.sql'].includes('password_hash TEXT NOT NULL'));
  assert.ok(!files['server/schema.sql'].includes('password TEXT'), 'no plaintext password column');
});

test('generated Node backend files pass node --check', () => {
  const advice = adviseStack({ text: '', dataNeeds: 'accounts' });
  const files = backendFiles(advice);
  const dir = mkdtempSync(join(tmpdir(), 'siteforge-node-'));
  try {
    for (const [name, content] of Object.entries(files)) {
      if (!name.endsWith('.js')) continue;
      const target = join(dir, name);
      mkdirSync(join(target, '..'), { recursive: true });
      writeFileSync(target, content);
      const res = spawnSync(process.execPath, ['--check', target], { encoding: 'utf8' });
      assert.equal(res.status, 0, `${name} failed node --check: ${res.stderr}`);
    }
    // The generated frontend script must also parse.
    const siteFiles = buildSite(brief({ dataNeeds: 'accounts' }));
    const scriptPath = join(dir, 'script.js');
    writeFileSync(scriptPath, siteFiles['script.js']);
    const res = spawnSync(process.execPath, ['--check', scriptPath], { encoding: 'utf8' });
    assert.equal(res.status, 0, `script.js failed node --check: ${res.stderr}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('FastAPI variant generates a compiling Python app with Argon2id auth', () => {
  const files = buildSite(brief({
    dataNeeds: 'accounts',
    description: 'Machine learning predictions and analytics dashboard with user login for paying teams.',
  }));
  const main = files['server/app/main.py'];
  assert.ok(main, 'FastAPI main.py expected');
  assert.ok(main.includes('PasswordHash.recommended()'));
  assert.ok(main.includes('httponly=True'));
  assert.ok(main.includes('os.environ.get("JWT_SECRET"'));
  assert.ok(main.includes('/api/auth/register'));
  assert.ok(files['server/requirements.txt'].includes('fastapi'));
  assert.ok(files['server/requirements.txt'].includes('pwdlib[argon2]'));

  const dir = mkdtempSync(join(tmpdir(), 'siteforge-py-'));
  try {
    const target = join(dir, 'main.py');
    writeFileSync(target, main);
    let checked = false;
    for (const cmd of ['python3', 'python']) {
      const res = spawnSync(cmd, ['-m', 'py_compile', target], { encoding: 'utf8' });
      if (res.error?.code === 'ENOENT') continue;
      assert.equal(res.status, 0, `py_compile failed: ${res.stderr}`);
      checked = true;
      break;
    }
    assert.ok(checked, 'a Python interpreter is required to syntax-check the generated app');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('validateFiles accepts safe server paths and rejects secrets files', () => {
  const { files, errors } = validateFiles({
    'server/src/app.js': 'const x = 1;',
    'server/app/main.py': 'x = 1',
    'server/.env.example': 'JWT_SECRET=',
    'server/.env': 'JWT_SECRET=real-secret',
    '.env': 'JWT_SECRET=real-secret',
    'server/../evil.js': 'x',
  });
  assert.deepEqual(Object.keys(files).sort(), ['server/.env.example', 'server/app/main.py', 'server/src/app.js']);
  assert.ok(errors.some((e) => e.includes('server/.env') && e.includes('secrets')));
  assert.ok(errors.some((e) => e.includes('.env') && e.includes('secrets')));
  assert.ok(errors.some((e) => e.includes('unsafe server path')));
});

test('static sites stay backend-free by default', () => {
  const files = buildSite(brief());
  assert.ok(!Object.keys(files).some((k) => k.startsWith('server/')));
  assert.ok(!files['index.html'].includes('data-auth-form'));
});
