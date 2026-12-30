import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

let child;
let base;
let tmpDir;

async function waitForPort(proc, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start in time')), timeoutMs);
    let buffer = '';
    proc.stdout.on('data', (chunk) => {
      buffer += chunk.toString();
      const m = /localhost:(\d+)/.exec(buffer);
      if (m) {
        clearTimeout(timer);
        resolve(Number(m[1]));
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited early with code ${code}: ${buffer}`));
    });
  });
}

test.before(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'siteforge-auth-'));
  child = spawn(process.execPath, ['server/app-server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: '0', SITEFORGE_DATA: join(tmpDir, 'store.json') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const port = await waitForPort(child);
  base = `http://127.0.0.1:${port}`;
});

test.after(() => {
  if (child && !child.killed) child.kill();
  if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
});

function cookieFrom(res) {
  const header = res.headers.get('set-cookie') ?? '';
  return header.split(';')[0];
}

test('full server: health advertises auth', async () => {
  const res = await fetch(`${base}/api/health`);
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.auth, true);
});

test('full server: register, session, projects sync, logout', async () => {
  // Short password rejected.
  const short = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'a@example.com', password: 'short' }),
  });
  assert.equal(short.status, 400);

  // Register creates the account and sets an httpOnly session cookie.
  const reg = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Test User', email: 'User@Example.com', password: 'correct-horse-1' }),
  });
  assert.equal(reg.status, 201);
  const regBody = await reg.json();
  assert.equal(regBody.user.email, 'user@example.com');
  const cookie = cookieFrom(reg);
  assert.match(cookie, /^sf_session=/);
  const setCookie = reg.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Lax/);

  // Duplicate registration conflicts.
  const dup = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'user@example.com', password: 'correct-horse-1' }),
  });
  assert.equal(dup.status, 409);

  // /api/me without and with the session cookie.
  const anon = await fetch(`${base}/api/me`);
  assert.equal(anon.status, 401);
  const me = await fetch(`${base}/api/me`, { headers: { Cookie: cookie } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.email, 'user@example.com');

  // Wrong password: generic error, no enumeration.
  const wrong = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'user@example.com', password: 'wrong-password-1' }),
  });
  assert.equal(wrong.status, 401);
  assert.equal((await wrong.json()).error, 'Invalid email or password.');

  // Projects require auth, then round-trip.
  const noAuthList = await fetch(`${base}/api/projects`);
  assert.equal(noAuthList.status, 401);
  const put = await fetch(`${base}/api/projects/proj-1`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ name: 'My Site', data: { id: 'proj-1', name: 'My Site', files: { 'index.html': '<html></html>' } } }),
  });
  assert.equal(put.status, 200);
  const listRes = await fetch(`${base}/api/projects`, { headers: { Cookie: cookie } });
  const list = await listRes.json();
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'proj-1');
  assert.equal(list[0].data.files['index.html'], '<html></html>');

  // Logout kills the session.
  const out = await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { Cookie: cookie } });
  assert.equal(out.status, 200);
  const meAfter = await fetch(`${base}/api/me`, { headers: { Cookie: cookie } });
  assert.equal(meAfter.status, 401);
});

test('full server: login works after registration with a fresh cookie', async () => {
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'user@example.com', password: 'correct-horse-1' }),
  });
  assert.equal(login.status, 200);
  const cookie = cookieFrom(login);
  const projects = await (await fetch(`${base}/api/projects`, { headers: { Cookie: cookie } })).json();
  assert.equal(projects.length, 1);
  assert.equal(projects[0].id, 'proj-1');
});
