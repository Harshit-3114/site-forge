// GitHub API client (browser-direct, personal access token).
//
// SiteForge is a static app with no server, so "connect GitHub"
// means the user pastes a fine-grained PAT — the same bring-your-own
// credential pattern as the LLM keys. The token lives only in
// localStorage and is sent only to api.github.com. (True OAuth
// sign-in needs a confidential client secret and therefore a tiny
// serverless worker; that is on the roadmap, not faked here.)
//
// Needed token permissions: Metadata: Read, Contents: Read & write
// (and Pages via the repo admin API for publish).

const API = 'https://api.github.com';
export const PUSH_ORDER = [
  'index.html',
  'styles.css',
  'script.js',
  '_headers',
  'vercel.json',
  'sitemap.xml',
  'robots.txt',
  'README.md',
];

function headers(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

export async function ghRequest(token, method, path, body, fetchImpl = fetch) {
  const res = await fetchImpl(`${API}${path}`, {
    method,
    headers: { ...headers(token), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return null;
  if (!res.ok) {
    let detail = '';
    try {
      const j = await res.json();
      detail = j.message ?? '';
    } catch {
      detail = '';
    }
    const err = new Error(`GitHub ${res.status}${detail ? `: ${detail}` : ''}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export function ghGetUser(token, fetchImpl = fetch) {
  return ghRequest(token, 'GET', '/user', undefined, fetchImpl);
}

export function ghCreateRepo(token, { name, description = '', privateRepo = false }, fetchImpl = fetch) {
  return ghRequest(token, 'POST', '/user/repos', { name, description, private: privateRepo, auto_init: false }, fetchImpl);
}

/** sha of a file on a branch, or null when it (or the repo) does not exist. */
export async function ghGetSha(token, owner, repo, path, branch, fetchImpl = fetch) {
  try {
    const json = await ghRequest(token, 'GET', `/repos/${owner}/${repo}/contents/${path}?ref=${branch}`, undefined, fetchImpl);
    return json?.sha ?? null;
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
}

function b64encode(text) {
  const bytes = new TextEncoder().encode(String(text));
  let binary = '';
  const CHUNK = 8192;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function b64decode(b64) {
  const binary = atob(String(b64).replace(/\n/g, ''));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function ghPutFile(token, owner, repo, path, content, message, sha, branch, fetchImpl = fetch) {
  const body = { message, content: b64encode(content), branch };
  if (sha) body.sha = sha;
  return ghRequest(token, 'PUT', `/repos/${owner}/${repo}/contents/${path}`, body, fetchImpl);
}

/**
 * Push a whole file map, one Contents-API commit per file (the simple,
 * robust path for a browser client). Creates nothing — callers create
 * the repo first when needed. Returns the paths pushed.
 */
export async function ghPushFiles(token, owner, repo, files, message, branch = 'main', fetchImpl = fetch) {
  const pushed = [];
  const ordered = [
    ...PUSH_ORDER.filter((p) => files[p] !== undefined),
    ...Object.keys(files).filter((p) => !PUSH_ORDER.includes(p)).sort(),
  ];
  for (const path of ordered) {
    const sha = await ghGetSha(token, owner, repo, path, branch, fetchImpl);
    await ghPutFile(token, owner, repo, path, files[path], `${message} (${path})`, sha, branch, fetchImpl);
    pushed.push(path);
  }
  return pushed;
}

export async function ghListCommits(token, owner, repo, branch = 'main', limit = 15, fetchImpl = fetch) {
  const json = await ghRequest(token, 'GET', `/repos/${owner}/${repo}/commits?sha=${branch}&per_page=${limit}`, undefined, fetchImpl);
  return (json ?? []).map((c) => ({
    sha: c.sha,
    message: String(c.commit?.message ?? '').split('\n')[0],
    date: c.commit?.committer?.date ?? c.commit?.author?.date ?? '',
  }));
}

/** One file's text at a ref, or null when absent at that ref. */
export async function ghGetFileAtRef(token, owner, repo, path, ref, fetchImpl = fetch) {
  try {
    const json = await ghRequest(token, 'GET', `/repos/${owner}/${repo}/contents/${path}?ref=${ref}`, undefined, fetchImpl);
    if (!json || json.type !== 'file') return null;
    return b64decode(json.content ?? '');
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
}

/** Fetch every known site file that exists at a ref. */
export async function ghFilesAtRef(token, owner, repo, ref, fetchImpl = fetch) {
  const files = {};
  for (const path of PUSH_ORDER) {
    const content = await ghGetFileAtRef(token, owner, repo, path, ref, fetchImpl);
    if (content !== null) files[path] = content;
  }
  return files;
}

export function ghEnablePages(token, owner, repo, branch = 'main', fetchImpl = fetch) {
  return ghRequest(token, 'POST', `/repos/${owner}/${repo}/pages`, { source: { branch, path: '/' } }, fetchImpl);
}

/** Public URL of a Pages site for owner/repo (handles the user-site repo). */
export function pagesUrl(owner, repo) {
  const host = `${owner}.github.io`;
  return repo.toLowerCase() === `${owner.toLowerCase()}.github.io`
    ? `https://${host}/`
    : `https://${host}/${repo}/`;
}
