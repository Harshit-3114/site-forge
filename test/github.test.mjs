import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { addSnapshot, cloneFiles } from '../src/versions.js';
import {
  ghRequest, ghGetUser, ghCreateRepo, ghGetSha, ghPushFiles,
  ghListCommits, ghFilesAtRef, ghEnablePages, pagesUrl,
} from '../src/github.js';

const jsonRes = (body, { ok = true, status = 200 } = {}) => ({
  ok,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
});

test('addSnapshot caps at 20 and deduplicates identical consecutive files', () => {
  let versions = [];
  for (let i = 0; i < 25; i++) {
    versions = addSnapshot(versions, { 'index.html': `<html>${i}</html>` }, `v${i}`, 1000 + i, 100);
  }
  assert.equal(versions.length, 20);
  assert.equal(versions.at(-1).label, 'v24');
  assert.equal(versions[0].label, 'v5');

  const same = addSnapshot(versions, { 'index.html': '<html>24</html>' }, 'duplicate', 9999, 100);
  assert.equal(same.length, 20);
  assert.equal(same.at(-1).label, 'v24');
});

test('snapshots are deep copies, immune to later mutation', () => {
  const files = { 'index.html': 'one' };
  const [snap] = addSnapshot([], files, 'first', 1, 90);
  files['index.html'] = 'mutated';
  assert.equal(snap.files['index.html'], 'one');
  assert.equal(cloneFiles({ a: 'x' }).a, 'x');
});

test('ghGetUser returns the login and sends bearer auth', async () => {
  const seen = {};
  const fetchImpl = async (url, init) => {
    seen.url = url;
    seen.init = init;
    return jsonRes({ login: 'Harshit-3114' });
  };
  const user = await ghGetUser('tok123', fetchImpl);
  assert.equal(user.login, 'Harshit-3114');
  assert.ok(seen.url.endsWith('/user'));
  assert.equal(seen.init.headers.Authorization, 'Bearer tok123');
});

test('ghRequest surfaces status and GitHub message on failure', async () => {
  const fetchImpl = async () => jsonRes({ message: 'Bad credentials' }, { ok: false, status: 401 });
  await assert.rejects(ghRequest('bad', 'GET', '/user', undefined, fetchImpl), (err) => {
    assert.equal(err.status, 401);
    assert.match(err.message, /Bad credentials/);
    return true;
  });
});

test('ghPushFiles creates files with base64 content, one call per file in order', async () => {
  const puts = [];
  const fetchImpl = async (url, init) => {
    if (init.method === 'GET') return jsonRes({ message: 'Not Found' }, { ok: false, status: 404 });
    puts.push({ url, body: JSON.parse(init.body) });
    return jsonRes({ content: { path: 'x' } });
  };
  const files = { 'styles.css': 'body{}', 'index.html': '<p>héllo — ✓</p>', 'script.js': '1;', 'server/package.json': '{}' };
  const pushed = await ghPushFiles('tok', 'me', 'repo', files, 'SiteForge update', 'main', fetchImpl);
  assert.deepEqual(pushed, ['index.html', 'styles.css', 'script.js', 'server/package.json']);
  assert.equal(puts.length, 4);
  const indexPut = puts[0];
  assert.ok(indexPut.url.includes('/repos/me/repo/contents/index.html'));
  assert.equal(indexPut.body.branch, 'main');
  assert.ok(indexPut.body.message.includes('index.html'));
  assert.equal(Buffer.from(indexPut.body.content, 'base64').toString('utf8'), '<p>héllo — ✓</p>');
  assert.equal(indexPut.body.sha, undefined);
});

test('ghPushFiles sends the existing sha when updating', async () => {
  const puts = [];
  const fetchImpl = async (url, init) => {
    if (init.method === 'GET') return jsonRes({ sha: 'abc123', type: 'file' });
    puts.push(JSON.parse(init.body));
    return jsonRes({});
  };
  await ghPushFiles('tok', 'me', 'repo', { 'index.html': 'x' }, 'msg', 'main', fetchImpl);
  assert.equal(puts[0].sha, 'abc123');
});

test('ghGetSha returns null on 404 and the sha when present', async () => {
  const missing = await ghGetSha('t', 'o', 'r', 'index.html', 'main', async () => jsonRes({ message: 'Not Found' }, { ok: false, status: 404 }));
  assert.equal(missing, null);
  const present = await ghGetSha('t', 'o', 'r', 'index.html', 'main', async () => jsonRes({ sha: 'deadbeef' }));
  assert.equal(present, 'deadbeef');
});

test('ghCreateRepo posts name, description and visibility', async () => {
  const seen = {};
  const fetchImpl = async (url, init) => {
    seen.url = url;
    seen.body = JSON.parse(init.body);
    return jsonRes({ full_name: 'me/site' });
  };
  await ghCreateRepo('tok', { name: 'site', description: 'desc', privateRepo: true }, fetchImpl);
  assert.ok(seen.url.endsWith('/user/repos'));
  assert.deepEqual(seen.body, { name: 'site', description: 'desc', private: true, auto_init: false });
});

test('ghListCommits maps sha, first-line message and date', async () => {
  const fetchImpl = async () => jsonRes([
    { sha: 'aaa111', commit: { message: 'first line\n\nbody', committer: { date: '2026-12-30T00:00:00Z' } } },
  ]);
  const commits = await ghListCommits('t', 'o', 'r', 'main', 15, fetchImpl);
  assert.equal(commits.length, 1);
  assert.equal(commits[0].sha, 'aaa111');
  assert.equal(commits[0].message, 'first line');
  assert.equal(commits[0].date, '2026-12-30T00:00:00Z');
});

test('ghFilesAtRef decodes present files and skips missing ones', async () => {
  const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
  const fetchImpl = async (url) => {
    if (url.includes('/contents/index.html')) return jsonRes({ type: 'file', content: b64('<html>old</html>') });
    return jsonRes({ message: 'Not Found' }, { ok: false, status: 404 });
  };
  const files = await ghFilesAtRef('t', 'o', 'r', 'abc1234', fetchImpl);
  assert.deepEqual(files, { 'index.html': '<html>old</html>' });
});

test('ghEnablePages posts the main-branch source', async () => {
  const seen = {};
  const fetchImpl = async (url, init) => {
    seen.url = url;
    seen.body = JSON.parse(init.body);
    return jsonRes({});
  };
  await ghEnablePages('tok', 'me', 'site', 'main', fetchImpl);
  assert.ok(seen.url.endsWith('/repos/me/site/pages'));
  assert.deepEqual(seen.body, { source: { branch: 'main', path: '/' } });
});

test('pagesUrl handles project and user sites', () => {
  assert.equal(pagesUrl('Harshit-3114', 'site-forge'), 'https://Harshit-3114.github.io/site-forge/');
  assert.equal(pagesUrl('Harshit-3114', 'Harshit-3114.github.io'), 'https://Harshit-3114.github.io/');
});

test('builder shell ships the history pane, GitHub dialog and editor', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="pane-history" hidden'));
  assert.ok(html.includes('id="githubDialog"'));
  assert.ok(html.includes('id="ghToken"'));
  assert.ok(html.includes('id="codeEditor"'));
  assert.ok(html.includes('data-view="history"'));
  assert.ok(html.includes('<h1 class="brand-name">'));
});
