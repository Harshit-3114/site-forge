// SiteForge full server: static builder + accounts + project sync.
//
// Zero dependencies (Node stdlib only). Hardening applied throughout:
//   - scrypt password hashing (per-user salt, timing-safe verify,
//     dummy-hash verify for unknown users to blunt enumeration)
//   - opaque session tokens (hashed at rest) in httpOnly cookies,
//     idle + absolute expiry, per-session revoke controls
//   - double-submit CSRF tokens on every mutating API call, plus an
//     Origin allowlist check as defence in depth
//   - rate limiting (Redis via Upstash REST when configured,
//     in-memory fallback) on auth endpoints and the API as a whole
//   - login lockout after repeated failures, generic auth errors
//   - security headers on every response (CSP, HSTS, nosniff...)
//   - append-only audit log (data/audit.log), no secrets ever logged
//
// Run:  node server/app-server.mjs        (or start-full.bat)
// Env:  PORT (4173), SITEFORGE_DATA (data/store.json),
//       NODE_ENV=production (Secure cookies),
//       UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN (shared rate limits),
//       CORS_ORIGIN (single explicit cross-origin allowlist entry)
import { createServer } from 'node:http';
import { randomBytes, scryptSync, timingSafeEqual, createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, appendFileSync, mkdirSync, renameSync, existsSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  SESSION_COOKIE, CSRF_COOKIE, parseCookies, sessionCookie, csrfCookie, clearCookie, csrfValid,
} from './cookies.mjs';
import { createRateLimiter, rateLimitHeaders } from './rateLimit.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_FILE = process.env.SITEFORGE_DATA || join(ROOT, 'data', 'store.json');
const AUDIT_FILE = join(dirname(DATA_FILE), 'audit.log');
const PORT = Number(process.env.PORT || 4173);
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const IDLE_TTL_MS = 24 * 60 * 60 * 1000;
const COOKIE_HOST_PREFIX = process.env.COOKIE_HOST_PREFIX === '1';

const limiter = createRateLimiter({
  redisUrl: process.env.UPSTASH_REDIS_REST_URL || '',
  redisToken: process.env.UPSTASH_REDIS_REST_TOKEN || '',
});

// ---------- store ----------
function loadStore() {
  try {
    if (existsSync(DATA_FILE)) {
      const parsed = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
      return {
        users: parsed.users ?? [],
        sessions: parsed.sessions ?? {},
        projects: parsed.projects ?? [],
        security: parsed.security ?? {},
      };
    }
  } catch {
    // corrupted store — start fresh rather than crash
  }
  return { users: [], sessions: {}, projects: [], security: {} };
}
const store = loadStore();

function saveStore() {
  mkdirSync(dirname(DATA_FILE), { recursive: true });
  const tmp = `${DATA_FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(store, null, 2));
  renameSync(tmp, DATA_FILE);
}

function audit(event, req, userId = null, meta = {}) {
  try {
    mkdirSync(dirname(AUDIT_FILE), { recursive: true });
    appendFileSync(AUDIT_FILE, `${JSON.stringify({
      ts: new Date().toISOString(),
      event,
      userId,
      ip: req?.socket?.remoteAddress ?? null,
      userAgent: String(req?.headers?.['user-agent'] ?? '').slice(0, 200) || null,
      ...meta,
    })}\n`);
  } catch {
    // audit logging must never break request handling
  }
}

// ---------- password hashing (scrypt) ----------
function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString('base64')}$${hash.toString('base64')}`;
}
function verifyPassword(password, stored) {
  try {
    const [, N, r, p, saltB64, hashB64] = String(stored).split('$');
    const expected = Buffer.from(hashB64, 'base64');
    const actual = scryptSync(String(password), Buffer.from(saltB64, 'base64'), expected.length, {
      N: Number(N), r: Number(r), p: Number(p),
    });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
// Verified against when the account does not exist, so login timing
// does not reveal whether an email is registered.
const DUMMY_HASH = hashPassword(randomBytes(18).toString('base64url'));

const COMMON_PASSWORDS = new Set([
  'password123', 'qwerty12345', 'letmein1234', 'admin12345', 'welcome1234',
  'changeme123', '1234567890', 'iloveyou123', 'password1234', 'qwertyuiop',
  '1111111111', '123456789a', 'siteforge1', 'default123',
]);

function passwordPolicyError(password, email) {
  const pw = String(password ?? '');
  if (pw.length < 10) return 'Password must be at least 10 characters.';
  if (pw.length > 128) return 'Password is too long.';
  if (COMMON_PASSWORDS.has(pw.toLowerCase())) return 'That password is too common — choose something less guessable.';
  const local = String(email ?? '').split('@')[0]?.toLowerCase();
  if (local && local.length >= 3 && pw.toLowerCase().includes(local)) {
    return 'Password must not contain your email name.';
  }
  return null;
}

// ---------- sessions ----------
function tokenHash(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}
function createSession(req, userId) {
  const token = randomBytes(32).toString('base64url');
  store.sessions[tokenHash(token)] = {
    userId,
    createdAt: Date.now(),
    lastSeenAt: Date.now(),
    expiresAt: Date.now() + SESSION_TTL_MS,
    ip: req?.socket?.remoteAddress ?? null,
    userAgent: String(req?.headers?.['user-agent'] ?? '').slice(0, 200) || null,
  };
  return token;
}
function currentSession(req) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE]
    ?? parseCookies(req.headers.cookie)[`__Host-${SESSION_COOKIE}`];
  if (!token) return null;
  const hash = tokenHash(token);
  const session = store.sessions[hash];
  if (!session) return null;
  const now = Date.now();
  if (session.expiresAt < now || now - session.lastSeenAt > IDLE_TTL_MS) {
    delete store.sessions[hash];
    return null;
  }
  if (now - session.lastSeenAt > 60000) {
    session.lastSeenAt = now;
    saveStore();
  }
  return { hash, ...session };
}
function sessionUser(req) {
  const session = currentSession(req);
  if (!session) return null;
  return store.users.find((u) => u.id === session.userId) ?? null;
}
function isSecureRequest(req) {
  return process.env.NODE_ENV === 'production' || req.headers['x-forwarded-proto'] === 'https';
}
function setAuthCookies(req, res, token) {
  const secure = isSecureRequest(req);
  const csrf = randomBytes(32).toString('base64url');
  res.setHeader('Set-Cookie', [
    sessionCookie(token, { secure, hostPrefix: COOKIE_HOST_PREFIX }),
    csrfCookie(csrf, { secure, hostPrefix: COOKIE_HOST_PREFIX }),
  ]);
}
function clearAuthCookies(res) {
  res.setHeader('Set-Cookie', [
    clearCookie(SESSION_COOKIE, { hostPrefix: COOKIE_HOST_PREFIX }),
    clearCookie(CSRF_COOKIE, { hostPrefix: COOKIE_HOST_PREFIX }),
    clearCookie(`__Host-${SESSION_COOKIE}`, {}),
    clearCookie(`__Host-${CSRF_COOKIE}`, {}),
  ]);
}
function revokeUserSessions(userId, exceptHash = null) {
  for (const [hash, s] of Object.entries(store.sessions)) {
    if (s.userId === userId && hash !== exceptHash) delete store.sessions[hash];
  }
}

// Drop expired/idle sessions at boot and hourly.
function pruneSessions() {
  const now = Date.now();
  let changed = false;
  for (const [hash, s] of Object.entries(store.sessions)) {
    if (s.expiresAt < now || now - s.lastSeenAt > IDLE_TTL_MS) {
      delete store.sessions[hash];
      changed = true;
    }
  }
  if (changed) saveStore();
}
pruneSessions();
const pruneTimer = setInterval(pruneSessions, 60 * 60 * 1000);
pruneTimer.unref?.();

// ---------- login lockout ----------
const LOCK_WINDOW_MS = 15 * 60 * 1000;
const LOCK_THRESHOLD = 10;
const LOCK_DURATION_MS = 15 * 60 * 1000;
function lockState(email) {
  store.security[email] ??= { fails: [], lockedUntil: 0 };
  return store.security[email];
}
function isLocked(email) {
  return (lockState(email).lockedUntil ?? 0) > Date.now();
}
function recordFailure(req, email) {
  const state = lockState(email);
  const now = Date.now();
  state.fails = state.fails.filter((t) => now - t < LOCK_WINDOW_MS);
  state.fails.push(now);
  if (state.fails.length >= LOCK_THRESHOLD) {
    state.lockedUntil = now + LOCK_DURATION_MS;
    audit('auth.lockout', req, null, { email });
  }
  saveStore();
}

// ---------- security headers ----------
const APP_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "font-src 'self'",
  "connect-src 'self' https://api.openverse.org https://api.github.com https://raw.githubusercontent.com https://generativelanguage.googleapis.com https://api.openai.com https://api.anthropic.com https://api.groq.com https://openrouter.ai http://localhost:11434",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function securityHeaders() {
  return {
    'Content-Security-Policy': APP_CSP,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  };
}

// ---------- helpers ----------
function sendJson(res, status, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...securityHeaders(),
    ...extraHeaders,
  });
  res.end(body);
}
async function readJson(req, limit = 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error(`Body too large (max ${Math.round(limit / 1024)} KB).`);
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name });
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// Origin check (defence in depth alongside CSRF): a mutating request
// whose Origin host differs from Host is rejected, unless CORS_ORIGIN
// explicitly allowlists that origin.
function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const allowed = process.env.CORS_ORIGIN;
  if (allowed && origin === allowed) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

async function applyRateLimit(req, res, key, limit, windowSec) {
  const result = await limiter.check(key, limit, windowSec);
  if (!result.allowed) {
    const retryAfter = Math.max(1, Math.ceil((new Date(result.resetAt).getTime() - Date.now()) / 1000));
    sendJson(res, 429, { error: 'Too many requests. Slow down a little.' }, {
      ...rateLimitHeaders(result),
      'Retry-After': String(retryAfter),
    });
    audit('ratelimit.exceeded', req, null, { key: key.split(':')[0] });
    return false;
  }
  return result;
}

// ---------- API ----------
async function handleApi(req, res, pathname) {
  const origin = process.env.CORS_ORIGIN;
  if (origin && req.headers.origin === origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
    res.writeHead(204, securityHeaders());
    return res.end();
  }

  const ip = req.socket.remoteAddress ?? 'unknown';
  if (pathname === '/api/health') return sendJson(res, 200, { ok: true, auth: true });

  // Global API rate limit.
  const globalLimit = await applyRateLimit(req, res, `api:${ip}`, 300, 60);
  if (!globalLimit) return undefined;

  const isMutating = MUTATING.has(req.method);
  const isAuthBootstrap = pathname === '/api/auth/login' || pathname === '/api/auth/register';

  if (isMutating) {
    if (!originAllowed(req)) {
      audit('csrf.origin_rejected', req, null, { path: pathname });
      return sendJson(res, 403, { error: 'Cross-origin request rejected.' });
    }
    const contentType = req.headers['content-type'] ?? '';
    if (!isAuthBootstrap && Number(req.headers['content-length'] ?? 0) > 0 && !contentType.includes('application/json')) {
      return sendJson(res, 415, { error: 'Content-Type must be application/json.' });
    }
    if (!isAuthBootstrap && !csrfValid(parseCookies(req.headers.cookie), req.headers)) {
      audit('csrf.token_rejected', req, null, { path: pathname });
      return sendJson(res, 403, { error: 'CSRF validation failed. Reload the page and try again.' });
    }
  }

  const authLimiterHeaders = async () => {
    const r = await applyRateLimit(req, res, `auth:${ip}`, 20, 900);
    return r;
  };

  if (pathname === '/api/auth/register' && req.method === 'POST') {
    const limited = await authLimiterHeaders();
    if (!limited) return undefined;
    let body;
    try { body = await readJson(req, 16 * 1024); } catch (e) { return sendJson(res, 400, { error: e.message }); }
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    const name = String(body.name ?? '').trim().slice(0, 80);
    if (!EMAIL_RE.test(email)) return sendJson(res, 400, { error: 'Enter a valid email address.' });
    const policyError = passwordPolicyError(password, email);
    if (policyError) return sendJson(res, 400, { error: policyError });
    if (store.users.some((u) => u.email === email)) {
      return sendJson(res, 409, { error: 'An account with this email already exists.' });
    }
    const user = { id: randomUUID(), email, name, passwordHash: hashPassword(password), createdAt: Date.now() };
    store.users.push(user);
    const token = createSession(req, user.id);
    saveStore();
    setAuthCookies(req, res, token);
    audit('auth.register', req, user.id, { email });
    return sendJson(res, 201, { user: publicUser(user) }, rateLimitHeaders(limited));
  }

  if (pathname === '/api/auth/login' && req.method === 'POST') {
    const limited = await authLimiterHeaders();
    if (!limited) return undefined;
    let body;
    try { body = await readJson(req, 16 * 1024); } catch (e) { return sendJson(res, 400, { error: e.message }); }
    const email = String(body.email ?? '').trim().toLowerCase();
    if (isLocked(email)) {
      audit('auth.login.locked', req, null, { email });
      return sendJson(res, 429, { error: 'Too many failed attempts. Try again in a few minutes.' }, rateLimitHeaders(limited));
    }
    const user = store.users.find((u) => u.email === email);
    const ok = verifyPassword(String(body.password ?? ''), user ? user.passwordHash : DUMMY_HASH);
    if (!user || !ok) {
      recordFailure(req, email);
      audit('auth.login.failed', req, null, { email });
      return sendJson(res, 401, { error: 'Invalid email or password.' }, rateLimitHeaders(limited));
    }
    const state = lockState(email);
    state.fails = [];
    state.lockedUntil = 0;
    const token = createSession(req, user.id);
    saveStore();
    setAuthCookies(req, res, token);
    audit('auth.login.success', req, user.id, { email });
    return sendJson(res, 200, { user: publicUser(user) }, rateLimitHeaders(limited));
  }

  if (pathname === '/api/auth/logout' && req.method === 'POST') {
    const session = currentSession(req);
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (session && token) delete store.sessions[session.hash];
    saveStore();
    clearAuthCookies(res);
    if (session) audit('auth.logout', req, session.userId);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/auth/change-password' && req.method === 'POST') {
    const user = sessionUser(req);
    if (!user) return sendJson(res, 401, { error: 'Not signed in.' });
    let body;
    try { body = await readJson(req, 16 * 1024); } catch (e) { return sendJson(res, 400, { error: e.message }); }
    if (!verifyPassword(String(body.currentPassword ?? ''), user.passwordHash)) {
      return sendJson(res, 401, { error: 'Current password is incorrect.' });
    }
    const policyError = passwordPolicyError(String(body.newPassword ?? ''), user.email);
    if (policyError) return sendJson(res, 400, { error: policyError });
    user.passwordHash = hashPassword(String(body.newPassword));
    const current = currentSession(req);
    revokeUserSessions(user.id, current?.hash ?? null);
    saveStore();
    audit('auth.password.changed', req, user.id);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/auth/sessions' && req.method === 'GET') {
    const user = sessionUser(req);
    if (!user) return sendJson(res, 401, { error: 'Not signed in.' });
    const current = currentSession(req);
    const mine = Object.entries(store.sessions)
      .filter(([, s]) => s.userId === user.id)
      .map(([hash, s]) => ({
        id: hash,
        current: hash === current?.hash,
        createdAt: s.createdAt,
        lastSeenAt: s.lastSeenAt,
        expiresAt: s.expiresAt,
        ip: s.ip,
        userAgent: s.userAgent,
      }))
      .sort((a, b) => b.createdAt - a.createdAt);
    return sendJson(res, 200, { sessions: mine });
  }

  const revokeMatch = /^\/api\/auth\/sessions\/([^/]+)$/.exec(pathname);
  if (revokeMatch && req.method === 'DELETE') {
    const user = sessionUser(req);
    if (!user) return sendJson(res, 401, { error: 'Not signed in.' });
    const id = decodeURIComponent(revokeMatch[1]);
    const target = store.sessions[id];
    if (target && target.userId === user.id) {
      delete store.sessions[id];
      saveStore();
      audit('auth.session.revoked', req, user.id);
      return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 404, { error: 'Session not found.' });
  }

  if (pathname === '/api/auth/sessions/revoke-others' && req.method === 'POST') {
    const user = sessionUser(req);
    if (!user) return sendJson(res, 401, { error: 'Not signed in.' });
    const current = currentSession(req);
    revokeUserSessions(user.id, current?.hash ?? null);
    saveStore();
    audit('auth.sessions.revoke_others', req, user.id);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/me' && req.method === 'GET') {
    const user = sessionUser(req);
    if (!user) return sendJson(res, 401, { error: 'Not signed in.' });
    return sendJson(res, 200, { user: publicUser(user) });
  }

  if (pathname.startsWith('/api/projects')) {
    const user = sessionUser(req);
    if (!user) return sendJson(res, 401, { error: 'Not signed in.' });
    const idMatch = /^\/api\/projects\/([^/]+)$/.exec(pathname);
    if (pathname === '/api/projects' && req.method === 'GET') {
      const mine = store.projects
        .filter((p) => p.userId === user.id)
        .map((p) => ({ id: p.id, name: p.name, data: p.data, updatedAt: p.updatedAt }));
      return sendJson(res, 200, mine);
    }
    if (idMatch && req.method === 'PUT') {
      let body;
      try { body = await readJson(req, 10 * 1024 * 1024); } catch (e) { return sendJson(res, 400, { error: e.message }); }
      const id = decodeURIComponent(idMatch[1]);
      const existing = store.projects.find((p) => p.id === id && p.userId === user.id);
      const record = { id, userId: user.id, name: String(body.name ?? 'Untitled'), data: body.data ?? {}, updatedAt: Date.now() };
      if (existing) Object.assign(existing, record);
      else store.projects.push(record);
      saveStore();
      return sendJson(res, 200, { ok: true, id });
    }
    if (idMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(idMatch[1]);
      store.projects = store.projects.filter((p) => !(p.id === id && p.userId === user.id));
      saveStore();
      return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 404, { error: 'Not found.' });
  }

  return sendJson(res, 404, { error: 'Not found.' });
}

// ---------- static files ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
};

async function serveStatic(req, res, pathname) {
  let path;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    return res.end('Bad request');
  }
  if (path === '/') path = '/index.html';
  const filePath = join(ROOT, normalize(path).replace(/^(\.\.[/\\])+/, ''));
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    return res.end('Forbidden');
  }
  // Never serve credential stores or logs as static files.
  if (filePath.endsWith('store.json') || filePath.endsWith('audit.log')) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Not found');
  }
  try {
    const { readFile } = await import('node:fs/promises');
    const body = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream',
      ...securityHeaders(),
    });
    return res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...securityHeaders() });
    return res.end('Not found');
  }
}

export function startServer(port = PORT) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url.pathname);
      return await serveStatic(req, res, url.pathname);
    } catch (err) {
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { error: 'Something went wrong.' });
      return undefined;
    }
  });
  server.listen(port, () => {
    const actual = server.address().port;
    console.log(`SiteForge full server (with accounts) at http://localhost:${actual}`);
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer();
}

// Exported for the admin reset CLI (server/reset-password.mjs).
export { store, saveStore, hashPassword, verifyPassword, DATA_FILE };
