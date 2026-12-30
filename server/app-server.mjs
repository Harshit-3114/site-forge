// SiteForge full server: the static builder + accounts + project sync.
//
// Zero dependencies (Node stdlib only):
//   - passwords hashed with scrypt (per-user salt, timing-safe verify)
//   - sessions are opaque tokens in httpOnly cookies (hashed at rest)
//   - per-user project storage (one JSON blob per project)
//   - static file serving for the builder app itself
//
// Run:  node server/app-server.mjs        (or start-full.bat)
// Env:  PORT (4173), SITEFORGE_DATA (data/store.json),
//       NODE_ENV=production (enables Secure cookies)
import { createServer } from 'node:http';
import { randomBytes, scryptSync, timingSafeEqual, createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync } from 'node:fs';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_FILE = process.env.SITEFORGE_DATA || join(ROOT, 'data', 'store.json');
const PORT = Number(process.env.PORT || 4173);
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// ---------- store ----------
function loadStore() {
  try {
    if (existsSync(DATA_FILE)) {
      const parsed = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
      return { users: parsed.users ?? [], sessions: parsed.sessions ?? {}, projects: parsed.projects ?? [] };
    }
  } catch {
    // corrupted store — start fresh rather than crash
  }
  return { users: [], sessions: {}, projects: [] };
}
const store = loadStore();

function saveStore() {
  mkdirSync(dirname(DATA_FILE), { recursive: true });
  const tmp = `${DATA_FILE}.tmp`;
  writeFileSync(tmp, JSON.stringify(store, null, 2));
  renameSync(tmp, DATA_FILE);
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

// ---------- sessions ----------
function tokenHash(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}
function createSession(userId) {
  const token = randomBytes(32).toString('base64url');
  store.sessions[tokenHash(token)] = { userId, expiresAt: Date.now() + SESSION_TTL_MS };
  return token;
}
function cookieToken(req) {
  const header = req.headers.cookie ?? '';
  for (const part of header.split(';')) {
    const [k, v] = part.trim().split('=');
    if (k === 'sf_session') return v;
  }
  return null;
}
function sessionUser(req) {
  const token = cookieToken(req);
  if (!token) return null;
  const session = store.sessions[tokenHash(token)];
  if (!session || session.expiresAt < Date.now()) return null;
  return store.users.find((u) => u.id === session.userId) ?? null;
}
function isSecureRequest(req) {
  return process.env.NODE_ENV === 'production' || req.headers['x-forwarded-proto'] === 'https';
}
function setSessionCookie(req, res, token) {
  const secure = isSecureRequest(req) ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sf_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_MS / 1000}${secure}`);
}

// ---------- helpers ----------
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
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

// Rate limit: max attempts per IP per 15 minutes on auth endpoints.
const attempts = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const list = (attempts.get(ip) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  attempts.set(ip, list);
  return list.length > 20;
}

function publicUserOf(req) {
  const user = sessionUser(req);
  return user ? publicUser(user) : null;
}

// ---------- API ----------
async function handleApi(req, res, pathname) {
  const url = new URL(req.url, 'http://localhost');
  const origin = process.env.CORS_ORIGIN;
  if (origin && req.headers.origin === origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  if (pathname === '/api/health') return sendJson(res, 200, { ok: true, auth: true });

  if (pathname === '/api/auth/register' && req.method === 'POST') {
    if (rateLimited(req.socket.remoteAddress ?? 'unknown')) return sendJson(res, 429, { error: 'Too many attempts. Try again later.' });
    let body;
    try { body = await readJson(req, 16 * 1024); } catch (e) { return sendJson(res, 400, { error: e.message }); }
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    const name = String(body.name ?? '').trim().slice(0, 80);
    if (!EMAIL_RE.test(email)) return sendJson(res, 400, { error: 'Enter a valid email address.' });
    if (password.length < 10) return sendJson(res, 400, { error: 'Password must be at least 10 characters.' });
    if (store.users.some((u) => u.email === email)) {
      return sendJson(res, 409, { error: 'An account with this email already exists.' });
    }
    const user = { id: randomUUID(), email, name, passwordHash: hashPassword(password), createdAt: Date.now() };
    store.users.push(user);
    const token = createSession(user.id);
    saveStore();
    setSessionCookie(req, res, token);
    return sendJson(res, 201, { user: publicUser(user) });
  }

  if (pathname === '/api/auth/login' && req.method === 'POST') {
    if (rateLimited(req.socket.remoteAddress ?? 'unknown')) return sendJson(res, 429, { error: 'Too many attempts. Try again later.' });
    let body;
    try { body = await readJson(req, 16 * 1024); } catch (e) { return sendJson(res, 400, { error: e.message }); }
    const email = String(body.email ?? '').trim().toLowerCase();
    const user = store.users.find((u) => u.email === email);
    const ok = user ? verifyPassword(String(body.password ?? ''), user.passwordHash) : false;
    if (!ok) return sendJson(res, 401, { error: 'Invalid email or password.' });
    const token = createSession(user.id);
    saveStore();
    setSessionCookie(req, res, token);
    return sendJson(res, 200, { user: publicUser(user) });
  }

  if (pathname === '/api/auth/logout' && req.method === 'POST') {
    const token = cookieToken(req);
    if (token) delete store.sessions[tokenHash(token)];
    saveStore();
    res.setHeader('Set-Cookie', 'sf_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/me' && req.method === 'GET') {
    const user = publicUserOf(req);
    if (!user) return sendJson(res, 401, { error: 'Not signed in.' });
    return sendJson(res, 200, { user });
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
  let path = decodeURIComponent(pathname);
  if (path === '/') path = '/index.html';
  const filePath = join(ROOT, normalize(path).replace(/^(\.\.[/\\])+/, ''));
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    return res.end('Forbidden');
  }
  try {
    const { readFile } = await import('node:fs/promises');
    const body = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] ?? 'application/octet-stream' });
    return res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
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
