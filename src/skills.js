// Skills from GitHub.
//
// A user pastes a GitHub repo or SKILL.md URL; we fetch the raw
// markdown, parse its frontmatter (name/description), and store the
// content locally. Installed skills are appended to the system
// prompt for every AI generation (see instructions.js), so a skill
// someone published actually changes how the builder works.

export function repoToRawUrl(input) {
  const raw = String(input ?? '').trim();
  if (!raw) throw new Error('Paste a GitHub skill URL first.');
  if (/^https?:\/\/raw\.githubusercontent\.com\//i.test(raw)) return raw;
  const m = /^https?:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?(?:\/(.*))?$/i.exec(raw);
  if (!m) throw new Error('That does not look like a GitHub URL — paste a repo or SKILL.md link.');
  const [, owner, repo, rest] = m;
  if (!rest || rest === '' || rest === 'tree' || /^tree\/[^/]+\/?$/.test(rest)) {
    return `https://raw.githubusercontent.com/${owner}/${repo}/HEAD/SKILL.md`;
  }
  const blob = /^blob\/([^/]+)\/(.+)$/.exec(rest);
  if (blob) return `https://raw.githubusercontent.com/${owner}/${repo}/${blob[1]}/${blob[2]}`;
  const tree = /^tree\/([^/]+)\/(.+)$/.exec(rest);
  if (tree) return `https://raw.githubusercontent.com/${owner}/${repo}/${tree[1]}/${tree[2]}/SKILL.md`;
  return `https://raw.githubusercontent.com/${owner}/${repo}/HEAD/${rest}`;
}

export function parseSkillMarkdown(markdown, fallbackName = 'skill') {
  const text = String(markdown ?? '');
  let name = fallbackName;
  let description = '';
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text.trim());
  if (fm) {
    for (const line of fm[1].split(/\r?\n/)) {
      const kv = /^(\w[\w-]*)\s*:\s*(.*)$/.exec(line.trim());
      if (!kv) continue;
      const value = kv[2].replace(/^["']|["']$/g, '').trim();
      if (kv[1] === 'name' && value) name = value;
      if (kv[1] === 'description' && value) description = value;
    }
    return { name, description, content: text.slice(0, 12000) };
  }
  const heading = /^#\s+(.+)$/m.exec(text);
  if (heading) name = heading[1].trim();
  return { name, description, content: text.slice(0, 12000) };
}

/** Fetch and parse a skill from a GitHub URL. Throws user-facing errors. */
export async function fetchSkill(input, fetchImpl = fetch) {
  const rawUrl = repoToRawUrl(input);
  let res;
  try {
    res = await fetchImpl(rawUrl);
  } catch {
    throw new Error('Could not fetch that URL from the browser (network or CORS). Check the link and try again.');
  }
  if (!res.ok) {
    throw new Error(`GitHub returned ${res.status} for that file. Skill repos usually have SKILL.md at the root — check the URL.`);
  }
  const text = await res.text();
  if (!/^---/.test(text.trim()) && !/^#\s+/m.test(text)) {
    throw new Error('That file does not look like a SKILL.md (no frontmatter or heading found).');
  }
  const ownerRepo = /github\.com\/([^/]+)\/([^/]+)/.exec(String(input)) ?? [];
  const fallback = ownerRepo[2] ? ownerRepo[2].replace(/\.git$/, '') : 'skill';
  const parsed = parseSkillMarkdown(text, fallback);
  return { ...parsed, sourceUrl: String(input).trim(), rawUrl };
}
