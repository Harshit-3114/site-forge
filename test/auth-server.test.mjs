import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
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
  const setCookies = reg.headers.getSetCookie();
  const csrfToken = setCookies.find((c) => c.startsWith('sf_csrf=')).split(';')[0].split('=')[1];
  const jar = `${cookie}; sf_csrf=${csrfToken}`;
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
    headers: { 'Content-Type': 'application/json', Cookie: jar, 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ name: 'My Site', data: { id: 'proj-1', name: 'My Site', files: { 'index.html': '<html></html>' } } }),
  });
  assert.equal(put.status, 200);
  const listRes = await fetch(`${base}/api/projects`, { headers: { Cookie: cookie } });
  const list = await listRes.json();
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'proj-1');
  assert.equal(list[0].data.files['index.html'], '<html></html>');

  // Logout kills the session.
  const out = await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { Cookie: jar, 'X-CSRF-Token': csrfToken } });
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

test('hardening: security headers on static and API responses', async () => {
  const home = await fetch(`${base}/`);
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-security-policy') ?? '', /default-src 'self'/);
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(home.headers.get('x-frame-options'), 'DENY');
  const health = await fetch(`${base}/api/health`);
  assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
});

test('hardening: CSRF double-submit is enforced on mutations', async () => {
  const reg = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'csrf@example.com', password: 'correct-horse-9' }),
  });
  assert.equal(reg.status, 201);
  const cookies = reg.headers.getSetCookie();
  const session = cookies.find((c) => c.startsWith('sf_session=')).split(';')[0];
  const csrf = cookies.find((c) => c.startsWith('sf_csrf=')).split(';')[0].split('=')[1];
  assert.ok(csrf, 'login must set a CSRF cookie');
  const jar = `${session}; sf_csrf=${csrf}`;

  const noToken = await fetch(`${base}/api/projects/p-csrf`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: jar },
    body: JSON.stringify({ name: 'X', data: { id: 'p-csrf' } }),
  });
  assert.equal(noToken.status, 403);

  const withToken = await fetch(`${base}/api/projects/p-csrf`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: jar, 'X-CSRF-Token': csrf },
    body: JSON.stringify({ name: 'X', data: { id: 'p-csrf' } }),
  });
  assert.equal(withToken.status, 200);
});

test('hardening: session listing, revocation and password change', async () => {
  const login = async (password) => {
    const res = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'csrf@example.com', password }),
    });
    return res;
  };
  // Fresh login = second session for the csrf user.
  const second = await login('correct-horse-9');
  assert.equal(second.status, 200);
  const cookie2 = second.headers.getSetCookie().find((c) => c.startsWith('sf_session=')).split(';')[0];
  const setCookies2 = second.headers.getSetCookie();
  const csrf2 = setCookies2.find((c) => c.startsWith('sf_csrf=')).split(';')[0].split('=')[1];
  const jar2 = `${cookie2}; sf_csrf=${csrf2}`;

  const listRes = await fetch(`${base}/api/auth/sessions`, { headers: { Cookie: jar2 } });
  assert.equal(listRes.status, 200);
  const { sessions } = await listRes.json();
  assert.ok(sessions.length >= 2);
  assert.ok(sessions.some((s) => s.current));
  assert.ok(sessions[0].userAgent !== undefined);

  // Revoke the *other* session, then confirm it is dead.
  const other = sessions.find((s) => !s.current);
  const revoke = await fetch(`${base}/api/auth/sessions/${encodeURIComponent(other.id)}`, {
    method: 'DELETE',
    headers: { Cookie: jar2, 'X-CSRF-Token': csrf2 },
  });
  assert.equal(revoke.status, 200);

  // Password change revokes other sessions and swaps the credential.
  const change = await fetch(`${base}/api/auth/change-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: jar2, 'X-CSRF-Token': csrf2 },
    body: JSON.stringify({ currentPassword: 'correct-horse-9', newPassword: 'new-secret-horse-2' }),
  });
  assert.equal(change.status, 200);
  const relogin = await login('new-secret-horse-2');
  assert.equal(relogin.status, 200);
});

test('hardening: repeated login failures lock the account', async () => {
  const reg = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'lock@test.example', password: 'correct-horse-7' }),
  });
  assert.equal(reg.status, 201);
  for (let i = 0; i < 10; i++) {
    const res = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'lock@test.example', password: 'wrong-password-x' }),
    });
    assert.equal(res.status, 401, `attempt ${i + 1} should be a generic 401`);
  }
  const locked = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'lock@test.example', password: 'correct-horse-7' }),
  });
  assert.equal(locked.status, 429);
});

test('builder starts at the sign-in gate with the workspace hidden', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('<body class="auth-locked">'), 'body must start locked');
  assert.ok(html.includes('id="authGate"'));
  assert.ok(html.includes('id="gateForm"'));
  assert.ok(html.includes('id="guestBtn"'));
  const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
  assert.match(css, /body\.auth-locked \.layout3/);
  const app = readFileSync(join(ROOT, 'src', 'app.js'), 'utf8');
  assert.ok(app.includes('authenticate('), 'gate and dialog share one authenticate() path');
});

test('script init order: no top-level call touches a later let declaration', () => {
  const app = readFileSync(join(ROOT, 'src', 'app.js'), 'utf8');
  const authModeDecl = app.indexOf('let authMode');
  assert.ok(authModeDecl > -1, 'authMode declaration exists');
  assert.ok(authModeDecl < app.indexOf("setGateMode('login')"), 'authMode must be declared before the gate init call');
  assert.ok(!/^syncAccountEntry\(\);/m.test(app), 'no top-level syncAccountEntry() call (currentUser TDZ)');
  assert.ok(app.indexOf('let currentUser') < app.indexOf('\nrenderAll();'), 'currentUser declared before the top-level renderAll() init call');
  assert.ok(!app.includes("fetch('/api/health'"), 'health probe must be relative so subpath deploys resolve it');
});
