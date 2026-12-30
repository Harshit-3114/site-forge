// SiteForge v2: chat-first builder.
//
// State lives in two localStorage entries:
//   siteforge-settings-v1 — provider, model, base URL, API key (yours)
//   siteforge-projects-v1 — projects: brief, files, chat history
//
// The working loop per chat turn: user message → (provider call with
// the house-rules system prompt | template fallback) → files merged
// over safe defaults with canonical security headers forced → audit
// → one automatic repair pass back to the model if the audit finds
// anything. Nothing is posted anywhere by SiteForge itself; the only
// network calls are the ones your provider choice makes.
import { buildSite, inlineForPreview } from './templates.js';
import { PALETTES } from './tokens.js';
import { auditSite } from './audit.js';
import { createZip } from './zip.js';
import { chatComplete, PROVIDERS } from './providers.js';
import { parseModelReply, mergeGenerated } from './llm.js';
import { addSnapshot, cloneFiles } from './versions.js';
import {
  ghGetUser, ghCreateRepo, ghGetSha, ghPushFiles, ghListCommits, ghFilesAtRef, ghEnablePages, pagesUrl,
} from './github.js';
import { buildSystemPrompt, SITEFORGE_SYSTEM_PROMPT, SKILL_RULES } from './instructions.js';

const $ = (selector) => document.querySelector(selector);
const form = $('#brief-form');
const previewFrame = $('#preview');
const deviceFrame = $('#deviceFrame');
const scorePill = $('#scorePill');
const fileTree = $('#fileTree');
const codeView = $('#codeView');
const codeName = $('#codeName');
const copyBtn = $('#copyBtn');
const chatLog = $('#chatLog');
const chatForm = $('#chatForm');
const chatInput = $('#chat-input');
const sendBtn = $('#sendBtn');
const stopBtn = $('#stopBtn');
const typingEl = $('#typingIndicator');
const projectListEl = $('#projectList');
const settingsDialog = $('#settingsDialog');
const githubDialog = $('#githubDialog');
const codeEditor = $('#codeEditor');
const codePre = $('#codePre');
const editBtn = $('#editBtn');
const saveEditBtn = $('#saveEditBtn');
const cancelEditBtn = $('#cancelEditBtn');

const SETTINGS_KEY = 'siteforge-settings-v1';
const PROJECTS_KEY = 'siteforge-projects-v1';

function loadJson(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback;
  } catch {
    return fallback;
  }
}
function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full/unavailable — the session still works in memory
  }
}

// ---------- settings ----------
let settings = loadJson(SETTINGS_KEY, { providerId: 'openai', apiKey: '', model: '', baseUrl: '' });
function provider() {
  return PROVIDERS[settings.providerId] ?? PROVIDERS.openai;
}
function needsKey() {
  return provider().keyRequired && !String(settings.apiKey ?? '').trim();
}
function providerStatusText() {
  const p = provider();
  return needsKey() ? 'No AI key — template mode' : `${p.label} · ${settings.model || p.defaultModel || 'model?'}`;
}
function updateProviderStatus() {
  $('#providerStatus').textContent = providerStatusText();
  $('#chatStatus').textContent = needsKey() ? 'Template mode — add a key for AI chat' : providerStatusText();
}

// ---------- palette swatches ----------
const swatchWrap = $('#paletteSwatches');
for (const [id, palette] of Object.entries(PALETTES)) {
  const label = document.createElement('label');
  label.className = 'swatch';
  const dots = [palette.bg, palette.accent, palette.accent2, palette.surface]
    .map((c) => `<i style="background:${c}"></i>`)
    .join('');
  label.innerHTML = `
    <input type="radio" name="palette" value="${id}" ${id === 'industrial' ? 'checked' : ''}>
    <span class="swatch-dots" aria-hidden="true">${dots}</span>
    <span class="swatch-name">${palette.label}</span>`;
  swatchWrap.appendChild(label);
}

// ---------- brief form ----------
const PRESETS = {
  bakery: {
    businessName: 'The Copper Crust',
    tagline: 'Sourdough, pastries and celebration cakes baked at dawn',
    description: 'A neighbourhood bakery in Jaipur baking slow-fermented sourdough, seasonal pastries and celebration cakes to order, every morning.',
    city: 'Jaipur',
    email: 'hello@coppercrust.example',
    industry: 'local',
    paletteId: 'editorial',
    sections: { services: true, gallery: true, testimonials: true, pricing: false, faq: true, contact: true },
  },
  agency: {
    businessName: 'Northbeam Studio',
    tagline: 'Brands and websites people remember',
    description: 'A design studio in Bengaluru helping ambitious teams launch brands and websites that earn attention — strategy first, decoration last.',
    city: 'Bengaluru',
    email: 'studio@northbeam.example',
    industry: 'agency',
    paletteId: 'ocean',
    sections: { services: true, gallery: true, testimonials: true, pricing: true, faq: true, contact: true },
  },
  photographer: {
    businessName: 'Aarav Mehta',
    tagline: 'Wedding and portrait photography, shot quietly and honestly',
    description: 'A Chennai photographer specialising in candid weddings and unposed portraits — full-day coverage, fine-art albums, delivered in three weeks.',
    city: 'Chennai',
    email: 'hello@aaravmehta.example',
    industry: 'portfolio',
    paletteId: 'mono',
    sections: { services: true, gallery: true, testimonials: true, pricing: true, faq: true, contact: true },
  },
};

const STARTERS = [
  {
    label: 'Bakery in Jaipur',
    preset: 'bakery',
    prompt: 'Build a warm editorial website for "The Copper Crust", a sourdough bakery in Jaipur. Include services, gallery, testimonials and a contact form for cake orders.',
  },
  {
    label: 'Design agency',
    preset: 'agency',
    prompt: 'Build a dark ocean-themed website for "Northbeam Studio", a design agency in Bengaluru. Include services, selected work, pricing engagements and an FAQ.',
  },
  {
    label: 'Photographer portfolio',
    preset: 'photographer',
    prompt: 'Build a minimal mono portfolio for photographer "Aarav Mehta" in Chennai. One page: intro, selected work gallery, kind words, booking packages and contact.',
  },
];

function applyBrief(brief = {}) {
  const set = (id, value) => {
    const el = document.getElementById(id);
    if (el && value !== undefined) el.value = value;
  };
  set('f-name', brief.businessName);
  set('f-tagline', brief.tagline);
  set('f-description', brief.description);
  set('f-city', brief.city);
  set('f-email', brief.email);
  set('f-industry', brief.industry);
  if (brief.paletteId) {
    const radio = form.querySelector(`input[name="palette"][value="${brief.paletteId}"]`);
    if (radio) radio.checked = true;
  }
  for (const [key, on] of Object.entries(brief.sections ?? {})) {
    const box = form.querySelector(`input[name="sec-${key}"]`);
    if (box) box.checked = Boolean(on);
  }
}

function readBriefForm() {
  const get = (id) => document.getElementById(id)?.value ?? '';
  const sections = {};
  for (const key of ['services', 'gallery', 'testimonials', 'pricing', 'faq', 'contact']) {
    sections[key] = Boolean(form.querySelector(`input[name="sec-${key}"]`)?.checked);
  }
  return {
    businessName: get('f-name'),
    tagline: get('f-tagline'),
    description: get('f-description'),
    city: get('f-city'),
    email: get('f-email'),
    industry: get('f-industry') || 'local',
    paletteId: form.querySelector('input[name="palette"]:checked')?.value ?? 'industrial',
    sections,
  };
}

/** Small keyword heuristic so template fallback reacts to the prompt. */
function briefFromText(text, base) {
  const brief = { ...base };
  const lower = text.toLowerCase();
  if (/agency|studio|branding|design firm/.test(lower)) brief.industry = 'agency';
  else if (/portfolio|photograph|resume/.test(lower)) brief.industry = 'portfolio';
  else if (/saas|platform|\bapp\b|software/.test(lower)) brief.industry = 'saas';
  if (/ocean|deep blue/.test(lower)) brief.paletteId = 'ocean';
  else if (/editorial|warm|cream|rust/.test(lower)) brief.paletteId = 'editorial';
  else if (/mono|minimal|black and white/.test(lower)) brief.paletteId = 'mono';
  else if (/industrial|green|gold/.test(lower)) brief.paletteId = 'industrial';
  const quoted = /"([^"]{2,60})"/.exec(text);
  if (quoted) brief.businessName = quoted[1];
  return brief;
}

// ---------- projects ----------
const GREETING = 'Hi — describe the website you want, or ask for a change to the current one. Add your own AI key in AI settings for full chat generation, or use the template brief in the sidebar — no key needed. Either way every result is designed from tokens, hardened, and audited before you export it.';

function newProject(brief, name) {
  const files = buildSite({ ...brief, seed: 1 });
  return {
    id: `p-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: name || brief.businessName?.trim() || 'Untitled site',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    seed: 1,
    touchedByAi: false,
    brief,
    files,
    versions: addSnapshot([], files, 'Project created', Date.now(), auditSite(files).score),
    chat: [{ role: 'assistant', text: GREETING, ts: Date.now() }],
  };
}

let store = loadJson(PROJECTS_KEY, null);
if (!store || !Array.isArray(store.projects) || store.projects.length === 0) {
  const first = newProject(readBriefForm());
  store = { projects: [first], activeId: first.id };
}
let currentFile = 'index.html';

function activeProject() {
  return store.projects.find((p) => p.id === store.activeId) ?? store.projects[0];
}
function saveProjects() {
  saveJson(PROJECTS_KEY, store);
}
function touch(project) {
  project.updatedAt = Date.now();
}

/** Save a local checkpoint of the project's current files. */
function snapshot(project, label) {
  const score = auditSite(project.files ?? {}).score;
  project.versions = addSnapshot(project.versions ?? [], project.files ?? {}, label, Date.now(), score);
}

function renderProjects() {
  const project = activeProject();
  projectListEl.replaceChildren();
  for (const p of store.projects) {
    const row = document.createElement('div');
    row.className = 'project-row';
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = `project-item${p.id === project.id ? ' active' : ''}`;
    openBtn.setAttribute('aria-current', String(p.id === project.id));
    const label = document.createElement('span');
    label.className = 'p-name';
    label.textContent = p.name;
    const date = document.createElement('span');
    date.className = 'p-date';
    date.textContent = new Date(p.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    openBtn.append(label, date);
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'p-delete';
    del.textContent = '×';
    del.title = 'Delete project';
    del.setAttribute('aria-label', `Delete ${p.name}`);
    del.addEventListener('click', () => {
      store.projects = store.projects.filter((x) => x.id !== p.id);
      if (store.projects.length === 0) {
        const fresh = newProject(readBriefForm());
        store.projects = [fresh];
        store.activeId = fresh.id;
      } else if (store.activeId === p.id) {
        store.activeId = store.projects[0].id;
      }
      saveProjects();
      applyBrief(activeProject().brief);
      renderAll();
    });
    const open = () => {
      if (store.activeId === p.id) return;
      persistBriefFromForm();
      store.activeId = p.id;
      currentFile = 'index.html';
      applyBrief(activeProject().brief);
      saveProjects();
      renderAll();
    };
    openBtn.addEventListener('click', open);
    row.append(openBtn, del);
    projectListEl.appendChild(row);
  }
}

function persistBriefFromForm() {
  activeProject().brief = readBriefForm();
}

// ---------- preview / code / audit rendering ----------
function gradeFor(score) {
  return score >= 85 ? 'good' : score >= 65 ? 'warn' : 'bad';
}

function renderFiles() {
  const files = activeProject().files ?? {};
  if (!files[currentFile]) currentFile = 'index.html';
  fileTree.replaceChildren();
  for (const name of Object.keys(files)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'file-btn';
    btn.textContent = name;
    btn.setAttribute('aria-selected', String(name === currentFile));
    btn.addEventListener('click', () => {
      currentFile = name;
      renderFiles();
      renderCode();
    });
    fileTree.appendChild(btn);
  }
}

function renderCode() {
  const files = activeProject().files ?? {};
  codeName.textContent = currentFile;
  codeView.textContent = files[currentFile] ?? '';
  // Leaving edit mode whenever the code view re-renders.
  codeEditor.hidden = true;
  codePre.hidden = false;
  editBtn.hidden = false;
  saveEditBtn.hidden = true;
  cancelEditBtn.hidden = true;
}

function renderAudit(audit) {
  const summary = $('#auditSummary');
  const counts = Object.entries(audit.byCategory)
    .map(([cat, { passed, total }]) => `<span class="audit-cat">${cat} <strong>${passed}/${total}</strong></span>`)
    .join('');
  summary.innerHTML = `
    <div class="audit-hero">
      <div class="audit-score">${audit.score}<small>/100</small></div>
      <div>
        <p><strong>${audit.failed.length === 0 ? 'Clean audit — nothing to fix.' : `${audit.failed.length} finding(s) to fix.`}</strong></p>
        <div class="audit-cats">${counts}</div>
      </div>
    </div>`;

  const wrap = $('#auditChecks');
  wrap.replaceChildren();
  const categories = [...new Set(audit.checks.map((c) => c.category))];
  for (const category of categories) {
    const group = document.createElement('div');
    group.className = 'audit-group';
    const heading = document.createElement('h3');
    heading.textContent = category;
    group.appendChild(heading);
    for (const check of audit.checks.filter((c) => c.category === category)) {
      const row = document.createElement('div');
      row.className = `check-row ${check.passed ? 'pass' : 'fail'}`;
      row.innerHTML = `
        <span class="mark" aria-hidden="true">${check.passed ? '✓' : '✗'}</span>
        <span>
          <span class="label">${check.label}</span><br>
          <span class="detail">${check.passed ? '' : check.detail}</span>
        </span>
        ${check.passed ? '' : `<span class="sev ${check.severity}">${check.severity}</span>`}`;
      group.appendChild(row);
    }
    wrap.appendChild(group);
  }
}

function renderPreviewAndAudit() {
  const project = activeProject();
  const files = project.files ?? {};
  previewFrame.srcdoc = inlineForPreview(files);
  const audit = auditSite(files);
  scorePill.textContent = `Audit ${audit.score}/100`;
  scorePill.dataset.grade = gradeFor(audit.score);
  renderFiles();
  renderCode();
  renderAudit(audit);
  return audit;
}

// ---------- chat rendering ----------
function gradeChip(score) {
  const cls = gradeFor(score);
  const label = score >= 85 ? 'Audit clean' : score >= 65 ? 'Audit warnings' : 'Audit issues';
  return `<span class="meta-chip ${cls}">${label} · ${score}/100</span>`;
}

function renderChat() {
  const project = activeProject();
  chatLog.replaceChildren();

  for (const msg of project.chat) {
    if (msg.role === 'system') {
      const div = document.createElement('div');
      div.className = 'msg-system';
      div.textContent = msg.text;
      chatLog.appendChild(div);
      continue;
    }
    const wrap = document.createElement('div');
    wrap.className = `msg ${msg.role === 'user' ? 'msg-user' : 'msg-assistant'}${msg.meta?.error ? ' msg-error' : ''}`;
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.textContent = msg.text;
    wrap.appendChild(bubble);

    if (msg.meta) {
      const meta = document.createElement('div');
      meta.className = 'msg-meta';
      if (typeof msg.meta.score === 'number') meta.innerHTML = gradeChip(msg.meta.score);
      if (msg.meta.changed) {
        const chip = document.createElement('span');
        chip.className = 'meta-chip files';
        chip.textContent = msg.meta.changed;
        meta.appendChild(chip);
      }
      if (meta.children.length) wrap.appendChild(meta);
      if (msg.meta.dropped?.length) {
        const note = document.createElement('div');
        note.className = 'msg-system';
        note.style.alignSelf = 'flex-start';
        note.textContent = `Builder dropped: ${msg.meta.dropped.join('; ')}`;
        wrap.appendChild(note);
      }
      if (msg.meta.offerTemplate) {
        const actions = document.createElement('div');
        actions.className = 'msg-action';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-ghost btn-small';
        btn.textContent = 'Generate from template instead';
        btn.addEventListener('click', () => generateFromTemplate({ userText: msg.meta.userText }));
        actions.appendChild(btn);
        wrap.appendChild(actions);
      }
    }
    chatLog.appendChild(wrap);
  }

  // Starter chips only at the start of a conversation.
  const starters = $('#starterChips');
  starters.replaceChildren();
  if (project.chat.length <= 1) {
    for (const starter of STARTERS) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'starter-chip';
      chip.textContent = starter.label;
      chip.addEventListener('click', () => {
        applyBrief(PRESETS[starter.preset]);
        persistBriefFromForm();
        void sendChat(starter.prompt);
      });
      starters.appendChild(chip);
    }
  }

  chatLog.scrollTop = chatLog.scrollHeight;
}

function renderAll() {
  const project = activeProject();
  $('#projectName').textContent = project.name;
  renderProjects();
  renderChat();
  renderPreviewAndAudit();
  renderHistory();
  updateProviderStatus();
  updateGithubStatus();
}

// ---------- generation paths ----------
function pushMsg(project, role, text, meta) {
  const msg = { role, text, ts: Date.now(), ...(meta ? { meta } : {}) };
  project.chat.push(msg);
  touch(project);
  return msg;
}

function generateFromTemplate({ userText = null, note = null } = {}) {
  const project = activeProject();
  let brief = readBriefForm();
  if (userText) {
    brief = briefFromText(userText, brief);
    applyBrief(brief);
  }
  project.files = buildSite({ ...brief, seed: project.seed ?? 1 });
  project.brief = brief;
  snapshot(project, 'Template generation');
  if (brief.businessName?.trim()) project.name = brief.businessName.trim();
  const audit = auditSite(project.files);
  pushMsg(
    project,
    'assistant',
    note ?? 'Generated from the template brief — deterministic, offline, and audit-clean. Add an AI key in AI settings if you would rather describe changes in chat.',
    { score: audit.score, changed: `${Object.keys(project.files).length} files` },
  );
  saveProjects();
  renderAll();
}

function historyForModel(project) {
  return project.chat
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-10)
    .map((m) => ({ role: m.role, content: String(m.text).slice(0, 6000) }));
}

function factsFromBrief() {
  const b = readBriefForm();
  const lines = [];
  if (b.businessName) lines.push(`Business name: ${b.businessName}`);
  if (b.tagline) lines.push(`Tagline: ${b.tagline}`);
  if (b.city) lines.push(`City: ${b.city}`);
  if (b.email) lines.push(`Contact email: ${b.email}`);
  if (b.industry) lines.push(`Template preference: ${b.industry}`);
  return lines.join('\n');
}

let abortController = null;

function setBusy(busy) {
  sendBtn.disabled = busy;
  sendBtn.textContent = busy ? 'Sending…' : 'Send';
  stopBtn.hidden = !busy;
  typingEl.hidden = !busy;
}

async function callModel(project) {
  const system = buildSystemPrompt({
    facts: factsFromBrief(),
    currentFiles: project.touchedByAi ? project.files : null,
  });
  return chatComplete({
    providerId: settings.providerId,
    apiKey: settings.apiKey,
    model: settings.model,
    baseUrl: settings.baseUrl,
    system,
    messages: historyForModel(project),
    signal: abortController?.signal,
  });
}

async function sendChat(rawText) {
  const text = String(rawText ?? '').trim();
  if (!text || abortController) return;
  const project = activeProject();
  pushMsg(project, 'user', text);
  saveProjects();
  renderChat();
  chatInput.value = '';

  // No key configured (and the provider needs one): template path.
  if (needsKey()) {
    generateFromTemplate({ userText: text });
    return;
  }

  abortController = new AbortController();
  setBusy(true);
  try {
    const reply = await callModel(project);
    const parsed = parseModelReply(reply);
    project.files = mergeGenerated(project.files, parsed.files);
    project.touchedByAi = true;
    snapshot(project, 'AI generation');
    if (parsed.files['index.html']) {
      const titleMatch = /<title>([^<]+)<\/title>/i.exec(project.files['index.html']);
      if (titleMatch) project.name = titleMatch[1].split('—')[0].trim() || project.name;
    }
    let audit = auditSite(project.files);
    const msg = pushMsg(project, 'assistant', parsed.summary || 'Done — see the preview.', {
      score: audit.score,
      changed: Object.keys(parsed.files).join(', '),
      dropped: parsed.errors.length ? parsed.errors : undefined,
    });

    // One automatic repair pass: the audit findings go back to the
    // model, which returns only the files it changes.
    if (audit.failed.length > 0) {
      pushMsg(project, 'system', `Audit ${audit.score}/100 — sending ${audit.failed.length} finding(s) back for one repair pass.`, null);
      renderChat();
      try {
        const findings = audit.failed.map((f) => `- [${f.severity}] ${f.label}: ${f.detail}`).join('\n');
        const repairReply = await chatComplete({
          providerId: settings.providerId,
          apiKey: settings.apiKey,
          model: settings.model,
          baseUrl: settings.baseUrl,
          system: buildSystemPrompt({ facts: factsFromBrief(), currentFiles: project.files }),
          messages: [
            ...historyForModel(project),
            {
              role: 'user',
              content: `The builder audited your last output (${audit.score}/100). Fix these findings and reply with ONLY the JSON object {"summary": "...", "files": {...}} containing the full contents of the changed files:\n${findings}`,
            },
          ],
          signal: abortController.signal,
        });
        const repair = parseModelReply(repairReply);
        project.files = mergeGenerated(project.files, repair.files);
        snapshot(project, 'AI auto-fix');
        const after = auditSite(project.files);
        msg.text += `\n\nAuto-fix pass applied: ${audit.score} → ${after.score}/100.`;
        msg.meta.score = after.score;
        if (repair.errors.length) msg.meta.dropped = [...(msg.meta.dropped ?? []), ...repair.errors];
        audit = after;
      } catch (repairErr) {
        if (repairErr?.name !== 'AbortError') {
          msg.text += `\n\nAuto-fix pass could not complete (${repairErr.message}) — the ${audit.score}/100 result stands.`;
        }
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError') {
      pushMsg(project, 'system', 'Stopped.', null);
    } else {
      pushMsg(project, 'assistant', err.message, { error: true, offerTemplate: true, userText: text });
    }
  } finally {
    abortController = null;
    setBusy(false);
    touch(project);
    saveProjects();
    renderAll();
  }
}

// ---------- chat events ----------
chatForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void sendChat(chatInput.value);
});
chatInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    void sendChat(chatInput.value);
  }
});
stopBtn.addEventListener('click', () => abortController?.abort());

// ---------- template brief events ----------
let briefDebounce = null;
form.addEventListener('input', () => {
  clearTimeout(briefDebounce);
  briefDebounce = setTimeout(() => {
    persistBriefFromForm();
    saveProjects();
  }, 300);
});
form.addEventListener('submit', (event) => event.preventDefault());
$('#templateBtn').addEventListener('click', () => generateFromTemplate());
$('#shuffleBtn').addEventListener('click', () => {
  const project = activeProject();
  project.seed = (project.seed ?? 1) + 1;
  generateFromTemplate({ note: 'Copy shuffled with a new seed — same structure, fresh wording choices.' });
});

// ---------- projects events ----------
$('#newProjectBtn').addEventListener('click', () => {
  persistBriefFromForm();
  const project = newProject(readBriefForm());
  store.projects.unshift(project);
  store.activeId = project.id;
  currentFile = 'index.html';
  saveProjects();
  renderAll();
  chatInput.focus();
});

// ---------- preview chrome ----------
const viewButtons = [...document.querySelectorAll('[data-view]')];
function setView(view) {
  for (const btn of viewButtons) btn.setAttribute('aria-pressed', String(btn.dataset.view === view));
  for (const pane of ['preview', 'code', 'audit', 'history']) {
    document.getElementById(`pane-${pane}`).hidden = pane !== view;
  }
  document.getElementById('deviceSeg').style.visibility = view === 'preview' ? 'visible' : 'hidden';
}
viewButtons.forEach((btn) => btn.addEventListener('click', () => setView(btn.dataset.view)));

const deviceButtons = [...document.querySelectorAll('[data-device]')];
deviceButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    for (const b of deviceButtons) b.setAttribute('aria-pressed', String(b === btn));
    deviceFrame.className = `device-frame device-${btn.dataset.device}`;
  });
});

copyBtn.addEventListener('click', async () => {
  const files = activeProject().files ?? {};
  const text = files[currentFile] ?? '';
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  const original = copyBtn.textContent;
  copyBtn.textContent = 'Copied ✓';
  setTimeout(() => {
    copyBtn.textContent = original;
  }, 1500);
});

$('#exportBtn').addEventListener('click', () => {
  const project = activeProject();
  const bytes = createZip(project.files ?? {});
  const blob = new Blob([bytes], { type: 'application/zip' });
  const name =
    project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'website';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}-website.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

// ---------- settings dialog ----------
const setProvider = $('#setProvider');
const setApiKey = $('#setApiKey');
const setModel = $('#setModel');
const setBaseUrl = $('#setBaseUrl');
const setProviderHint = $('#setProviderHint');
const testResult = $('#testResult');

for (const p of Object.values(PROVIDERS)) {
  const opt = document.createElement('option');
  opt.value = p.id;
  opt.textContent = p.label;
  setProvider.appendChild(opt);
}

const skillsList = $('#skillsList');
for (const skill of SKILL_RULES) {
  const li = document.createElement('li');
  const strong = document.createElement('strong');
  strong.textContent = skill.name;
  li.append(strong, document.createTextNode(` — ${skill.covers}`));
  skillsList.appendChild(li);
}
$('#systemPromptView').textContent = SITEFORGE_SYSTEM_PROMPT;

function updateProviderFields() {
  const p = PROVIDERS[setProvider.value] ?? PROVIDERS.openai;
  setProviderHint.textContent = p.hint;
  setApiKey.placeholder = p.keyPlaceholder;
  setApiKey.disabled = !p.keyRequired && p.id !== 'custom';
  setApiKey.value = p.keyRequired || p.id === 'custom' ? setApiKey.value : '';
  setModel.placeholder = p.defaultModel || 'model id';
  setBaseUrl.placeholder = p.baseUrl || 'https://api.example.com/v1';
  const datalist = $('#modelSuggestions');
  datalist.replaceChildren();
  for (const model of p.models) {
    const opt = document.createElement('option');
    opt.value = model;
    datalist.appendChild(opt);
  }
  testResult.textContent = '';
}
setProvider.addEventListener('change', updateProviderFields);

function openSettings() {
  setProvider.value = settings.providerId;
  setApiKey.value = settings.apiKey ?? '';
  setModel.value = settings.model ?? '';
  setBaseUrl.value = settings.baseUrl ?? '';
  updateProviderFields();
  settingsDialog.showModal();
  setProvider.focus();
}
document.querySelectorAll('.open-settings').forEach((btn) => btn.addEventListener('click', openSettings));
$('#closeSettingsBtn').addEventListener('click', () => settingsDialog.close());

$('#saveSettingsBtn').addEventListener('click', () => {
  const p = PROVIDERS[setProvider.value] ?? PROVIDERS.openai;
  settings = {
    providerId: setProvider.value,
    apiKey: p.keyRequired || p.id === 'custom' ? setApiKey.value.trim() : '',
    model: setModel.value.trim(),
    baseUrl: setBaseUrl.value.trim(),
  };
  saveJson(SETTINGS_KEY, settings);
  settingsDialog.close();
  updateProviderStatus();
  const project = activeProject();
  pushMsg(project, 'system', needsKey() ? 'AI settings saved — still no key for this provider, so chat uses template mode.' : `AI settings saved — ${providerStatusText()}.`, null);
  saveProjects();
  renderChat();
});

$('#testConnectionBtn').addEventListener('click', async () => {
  const p = PROVIDERS[setProvider.value] ?? PROVIDERS.openai;
  const key = setApiKey.value.trim();
  if (p.keyRequired && !key) {
    testResult.className = 'test-result bad';
    testResult.textContent = 'Add a key first.';
    return;
  }
  testResult.className = 'test-result';
  testResult.textContent = 'Testing…';
  try {
    const reply = await chatComplete({
      providerId: setProvider.value,
      apiKey: key,
      model: setModel.value.trim(),
      baseUrl: setBaseUrl.value.trim(),
      system: 'Reply with exactly: OK',
      messages: [{ role: 'user', content: 'ping' }],
    });
    testResult.className = 'test-result good';
    testResult.textContent = `Connected — reply: “${String(reply).trim().slice(0, 60)}”`;
  } catch (err) {
    testResult.className = 'test-result bad';
    testResult.textContent = `Failed: ${err.message}`;
  }
});

// ---------- history, GitHub and the code editor ----------
const GITHUB_KEY = 'siteforge-github-v1';
let ghSettings = loadJson(GITHUB_KEY, { token: '', owner: '', repo: '', privateRepo: false, pagesUrl: '' });
let ghCommits = [];

function slugify(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'my-site';
}

function renderHistory() {
  const project = activeProject();
  const list = $('#versionList');
  list.replaceChildren();
  const versions = [...(project.versions ?? [])].reverse();
  if (!versions.length) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'No checkpoints yet — generate or edit the site and one appears here.';
    list.appendChild(p);
  }
  for (const v of versions) {
    const row = document.createElement('div');
    row.className = 'version-row';
    const label = document.createElement('span');
    label.className = 'v-label';
    label.textContent = v.label;
    const meta = document.createElement('span');
    meta.className = 'v-meta';
    meta.textContent = `${new Date(v.ts).toLocaleString()}${v.score != null ? ` · audit ${v.score}/100` : ''}`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-ghost btn-small';
    btn.textContent = 'Restore';
    btn.addEventListener('click', () => {
      project.files = cloneFiles(v.files);
      snapshot(project, `Restored checkpoint (${v.label})`);
      pushMsg(project, 'system', `Restored local checkpoint “${v.label}”.`, null);
      saveProjects();
      renderAll();
    });
    row.append(label, meta, btn);
    list.appendChild(row);
  }

  const commitsEl = $('#ghCommitList');
  commitsEl.replaceChildren();
  if (!ghSettings.token) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'Connect GitHub to see commit history.';
    commitsEl.appendChild(p);
  } else if (!ghCommits.length) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'No commits loaded — press Refresh commits.';
    commitsEl.appendChild(p);
  }
  for (const c of ghCommits) {
    const row = document.createElement('div');
    row.className = 'version-row';
    const label = document.createElement('span');
    label.className = 'v-label';
    label.textContent = c.message || c.sha.slice(0, 7);
    const meta = document.createElement('span');
    meta.className = 'v-meta';
    meta.textContent = `${c.sha.slice(0, 7)}${c.date ? ` · ${new Date(c.date).toLocaleString()}` : ''}`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-ghost btn-small';
    btn.textContent = 'Restore';
    btn.addEventListener('click', () => void restoreGithubCommit(c.sha));
    row.append(label, meta, btn);
    commitsEl.appendChild(row);
  }
}

function saveGithub() {
  saveJson(GITHUB_KEY, ghSettings);
}

function updateGithubStatus() {
  const connected = Boolean(ghSettings.token && ghSettings.owner);
  $('#githubStatus').textContent = connected ? `GitHub: @${ghSettings.owner}` : 'GitHub not connected';
  $('#ghStatusLine').textContent = connected
    ? `Connected as @${ghSettings.owner}${ghSettings.repo ? ` · repo ${ghSettings.owner}/${ghSettings.repo}` : ''}. Push to create version commits, refresh to browse history, and restore any commit.`
    : 'Not connected. Connect with a personal access token to push this project to GitHub, browse its commits, restore any version, and publish it with GitHub Pages.';
  const repoLink = $('#ghRepoLink');
  if (connected && ghSettings.repo) {
    repoLink.hidden = false;
    repoLink.href = `https://github.com/${ghSettings.owner}/${ghSettings.repo}`;
  } else {
    repoLink.hidden = true;
  }
  const pagesLink = $('#ghPagesLink');
  if (connected && ghSettings.pagesUrl) {
    pagesLink.hidden = false;
    pagesLink.href = ghSettings.pagesUrl;
  } else {
    pagesLink.hidden = true;
  }
}

function ghDialogStatus(text, cls = '') {
  const el = $('#ghDialogStatus');
  el.textContent = text;
  el.className = `test-result ${cls}`;
}

function openGithub() {
  $('#ghToken').value = ghSettings.token ?? '';
  $('#ghRepoName').value = ghSettings.repo || slugify(activeProject().name);
  $('#ghPrivate').checked = Boolean(ghSettings.privateRepo);
  ghDialogStatus(ghSettings.owner ? `Connected as @${ghSettings.owner}` : '');
  githubDialog.showModal();
  $('#ghToken').focus();
}
document.querySelectorAll('.open-github').forEach((btn) => btn.addEventListener('click', openGithub));
$('#closeGithubBtn').addEventListener('click', () => githubDialog.close());

$('#ghConnectBtn').addEventListener('click', async () => {
  const token = $('#ghToken').value.trim();
  if (!token) {
    ghDialogStatus('Paste a token first.', 'bad');
    return;
  }
  ghDialogStatus('Connecting…');
  try {
    const user = await ghGetUser(token);
    ghSettings = {
      ...ghSettings,
      token,
      owner: user.login,
      repo: $('#ghRepoName').value.trim() || ghSettings.repo || slugify(activeProject().name),
      privateRepo: $('#ghPrivate').checked,
    };
    saveGithub();
    updateGithubStatus();
    ghDialogStatus(`Connected as @${user.login}.`, 'good');
  } catch (err) {
    ghDialogStatus(`Failed: ${err.message}`, 'bad');
  }
});

async function ghPushFlow({ createIfMissing }) {
  const project = activeProject();
  if (!ghSettings.token || !ghSettings.owner) {
    openGithub();
    return;
  }
  const owner = ghSettings.owner;
  const repo = ghSettings.repo || slugify(project.name);
  ghSettings.repo = repo;
  saveGithub();
  ghDialogStatus('Pushing…');
  try {
    const existing = await ghGetSha(ghSettings.token, owner, repo, 'index.html', 'main');
    if (existing === null) {
      if (!createIfMissing) throw new Error(`Repository ${owner}/${repo} does not exist yet — use “Create repo & push”.`);
      ghDialogStatus('Creating repository…');
      await ghCreateRepo(ghSettings.token, {
        name: repo,
        description: `${project.name} — built with SiteForge`,
        privateRepo: Boolean(ghSettings.privateRepo),
      });
    }
    const message = `SiteForge update ${new Date().toISOString().slice(0, 19).replace('T', ' ')}`;
    const pushed = await ghPushFiles(ghSettings.token, owner, repo, project.files ?? {}, message, 'main');
    ghDialogStatus(`Pushed ${pushed.length} file(s) to ${owner}/${repo}.`, 'good');
    pushMsg(project, 'system', `Pushed to GitHub: ${owner}/${repo} (${pushed.length} files).`, null);
    updateGithubStatus();
    await ghRefreshCommits(true);
  } catch (err) {
    ghDialogStatus(`Failed: ${err.message}`, 'bad');
    pushMsg(project, 'system', `GitHub push failed: ${err.message}`, null);
  }
  saveProjects();
  renderAll();
}

$('#ghCreatePushBtn').addEventListener('click', async () => {
  const token = $('#ghToken').value.trim();
  if (!token) {
    ghDialogStatus('Paste a token first.', 'bad');
    return;
  }
  try {
    const user = await ghGetUser(token);
    ghSettings = {
      ...ghSettings,
      token,
      owner: user.login,
      repo: $('#ghRepoName').value.trim() || slugify(activeProject().name),
      privateRepo: $('#ghPrivate').checked,
    };
    saveGithub();
    updateGithubStatus();
    await ghPushFlow({ createIfMissing: true });
  } catch (err) {
    ghDialogStatus(`Failed: ${err.message}`, 'bad');
  }
});

$('#ghPushBtn').addEventListener('click', () => void ghPushFlow({ createIfMissing: true }));

async function ghRefreshCommits(silent = false) {
  if (!ghSettings.token || !ghSettings.owner || !ghSettings.repo) return;
  try {
    ghCommits = await ghListCommits(ghSettings.token, ghSettings.owner, ghSettings.repo, 'main');
  } catch (err) {
    if (!silent) {
      pushMsg(activeProject(), 'system', `Could not load commits: ${err.message}`, null);
      saveProjects();
      renderChat();
    }
  }
  renderHistory();
}
$('#ghRefreshBtn').addEventListener('click', () => void ghRefreshCommits(false));

$('#ghPagesBtn').addEventListener('click', async () => {
  const project = activeProject();
  if (!ghSettings.token || !ghSettings.owner || !ghSettings.repo) {
    openGithub();
    return;
  }
  try {
    await ghEnablePages(ghSettings.token, ghSettings.owner, ghSettings.repo, 'main');
  } catch (err) {
    if (err.status !== 409) {
      pushMsg(project, 'system', `Could not enable Pages: ${err.message}`, null);
      saveProjects();
      renderAll();
      return;
    }
  }
  ghSettings.pagesUrl = pagesUrl(ghSettings.owner, ghSettings.repo);
  saveGithub();
  updateGithubStatus();
  pushMsg(project, 'system', `GitHub Pages enabled: ${ghSettings.pagesUrl} (may take a minute to go live).`, null);
  saveProjects();
  renderAll();
});

async function restoreGithubCommit(sha) {
  const project = activeProject();
  if (!ghSettings.token || !ghSettings.owner || !ghSettings.repo) return;
  pushMsg(project, 'system', `Fetching files at ${sha.slice(0, 7)} from GitHub…`, null);
  renderChat();
  try {
    const fetched = await ghFilesAtRef(ghSettings.token, ghSettings.owner, ghSettings.repo, sha);
    project.files = mergeGenerated(project.files, fetched);
    snapshot(project, `Restored from GitHub ${sha.slice(0, 7)}`);
    pushMsg(project, 'system', `Restored GitHub commit ${sha.slice(0, 7)} (${Object.keys(fetched).length} file(s) fetched; canonical security headers re-applied).`, null);
  } catch (err) {
    pushMsg(project, 'system', `Restore failed: ${err.message}`, null);
  }
  saveProjects();
  renderAll();
}

// code editor
editBtn.addEventListener('click', () => {
  const files = activeProject().files ?? {};
  codeEditor.value = files[currentFile] ?? '';
  codeEditor.setAttribute('aria-label', `Edit ${currentFile}`);
  codeEditor.hidden = false;
  codePre.hidden = true;
  editBtn.hidden = true;
  saveEditBtn.hidden = false;
  cancelEditBtn.hidden = false;
  codeEditor.focus();
});
cancelEditBtn.addEventListener('click', () => renderCode());
saveEditBtn.addEventListener('click', () => {
  const project = activeProject();
  if (!codeEditor.value.trim()) {
    codeEditor.focus();
    return;
  }
  project.files = { ...(project.files ?? {}), [currentFile]: codeEditor.value };
  snapshot(project, `Edited ${currentFile}`);
  touch(project);
  saveProjects();
  renderAll();
});

// ---------- init ----------
applyBrief(activeProject().brief);
renderAll();
