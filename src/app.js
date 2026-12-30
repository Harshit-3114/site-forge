// SiteForge v2: chat-first builder.
//
// State lives in two localStorage entries:
//   siteforge-settings-v1, provider, model, base URL, API key (yours)
//   siteforge-projects-v1, projects: brief, files, chat history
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
import { adviseStack, adviceSummary } from './stackAdvisor.js';
import { buildImportedPalette, hostFromUrl } from './styleExtract.js';
import { extractBriefFromText } from './briefExtract.js';
import { importEntries } from './importer.js';
import { validateFile, validateProject } from './validate.js';
import { adviseHosting, deployWorkflow, hostingPlanMd } from './hosting.js';
import { fetchSkill } from './skills.js';
import { AGENTS, ALL_AGENT_IDS } from './agents.js';
import { testConnector, describeConnectorResult } from './mcp.js';
import {
  generateImage, searchStock, insertImageIntoHtml, fitDimensions, slugifyPrompt,
} from './images.js';
import { addSnapshot, cloneFiles } from './versions.js';
import {
  ghGetUser, ghCreateRepo, ghGetSha, ghPushFiles, ghListCommits, ghFilesAtRef, ghEnablePages, pagesUrl,
} from './github.js';
import { buildSystemPrompt, SITEFORGE_SYSTEM_PROMPT, SKILL_RULES } from './instructions.js';

const $ = (selector) => document.querySelector(selector);
const form = $('#brief-form');
const previewFrame = $('#preview');
previewFrame?.addEventListener('load', () => { previewFrame.style.opacity = ''; });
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
    return true;
  } catch {
    // storage full/unavailable, the session still works in memory
    return false;
  }
}

// ---------- settings ----------
let settings = loadJson(SETTINGS_KEY, { providerId: 'openai', apiKey: '', model: '', baseUrl: '' });
if (!Array.isArray(settings.agents) || !settings.agents.length) settings.agents = [...ALL_AGENT_IDS];
function provider() {
  return PROVIDERS[settings.providerId] ?? PROVIDERS.openai;
}
function needsKey() {
  return provider().keyRequired && !String(settings.apiKey ?? '').trim();
}
function providerStatusText() {
  const p = provider();
  return needsKey() ? 'No AI key, template mode' : `${p.label} · ${settings.model || p.defaultModel || 'model?'}`;
}
function updateProviderStatus() {
  $('#providerStatus').textContent = providerStatusText();
  $('#chatStatus').textContent = needsKey() ? 'Template mode · add a key' : providerStatusText();
  const aiBtn = $('#sidebarAiBtn');
  if (aiBtn) {
    const needs = needsKey();
    aiBtn.classList.toggle('ai-cta', needs);
    aiBtn.classList.toggle('btn-ghost', !needs);
    aiBtn.textContent = needs ? 'Add your AI key' : 'AI settings';
  }
  syncAccountEntry();
}

// ---------- palette swatches ----------
const CUSTOM_PALETTES_KEY = 'siteforge-palettes-v1';
let customPalettes = loadJson(CUSTOM_PALETTES_KEY, {});
function saveCustomPalettes() {
  saveJson(CUSTOM_PALETTES_KEY, customPalettes);
}

function buildSwatches() {
  const wrap = $('#paletteSwatches');
  wrap.replaceChildren();
  for (const [id, palette] of Object.entries({ ...PALETTES, ...customPalettes })) {
    const label = document.createElement('label');
    label.className = 'swatch';
    const dots = [palette.bg, palette.accent, palette.accent2, palette.surface]
      .map((c) => `<i style="background:${c}"></i>`)
      .join('');
    label.innerHTML = `
      <input type="radio" name="palette" value="${id}" ${id === 'industrial' ? 'checked' : ''}>
      <span class="swatch-dots" aria-hidden="true">${dots}</span>
      <span class="swatch-name">${palette.label}</span>`;
    wrap.appendChild(label);
  }
}
buildSwatches();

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
    description: 'A design studio in Bengaluru helping ambitious teams launch brands and websites that earn attention, strategy first, decoration last.',
    city: 'Bengaluru',
    email: 'studio@northbeam.example',
    industry: 'agency',
    paletteId: 'ocean',
    sections: { services: true, gallery: true, testimonials: true, pricing: true, faq: true, contact: true },
  },
  photographer: {
    businessName: 'Aarav Mehta',
    tagline: 'Wedding and portrait photography, shot quietly and honestly',
    description: 'A Chennai photographer specialising in candid weddings and unposed portraits, full-day coverage, fine-art albums, delivered in three weeks.',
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
  set('f-dataNeeds', brief.dataNeeds);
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
  const paletteId = form.querySelector('input[name="palette"]:checked')?.value ?? 'industrial';
  const brief = {
    businessName: get('f-name'),
    tagline: get('f-tagline'),
    description: get('f-description'),
    city: get('f-city'),
    email: get('f-email'),
    industry: get('f-industry') || 'local',
    dataNeeds: get('f-dataNeeds') || 'auto',
    paletteId,
    sections,
  };
  if (customPalettes[paletteId]) brief.palette = customPalettes[paletteId];
  return brief;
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
const GREETING = 'Hi, describe the website you want, or ask for a change to the current one. The examples below generate instantly with no key. Add your own AI key in Account for full chat generation.';

const EMPTY_MARKER = 'Nothing here yet';
const BLANK_BRIEF = {
  businessName: '', tagline: '', description: '', city: '', email: '',
  industry: 'local', dataNeeds: 'auto', paletteId: 'industrial',
  sections: { services: false, gallery: false, testimonials: false, pricing: false, faq: false, contact: true },
};
function emptyFiles() {
  return {
    'index.html': '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Untitled site</title><meta name="description" content="Nothing here yet. Describe a website in chat to generate it."><link rel="stylesheet" href="styles.css"></head><body><main><h1>Nothing here yet</h1><p>Describe the website you want in chat, pick an example, or open the Template brief in the sidebar. Your generated site will appear here.</p></main></body></html>',
    'styles.css': 'body{font-family:system-ui,-apple-system,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;color:#54524c;background:#f7f7f4}main{max-width:26rem;text-align:center;padding:2rem}h1{color:#141414;font-size:1.6rem;margin:0 0 .6rem}p{line-height:1.6}',
  };
}
function newProject(brief, name, opts = {}) {
  const files = opts.blank ? emptyFiles() : buildSite({ ...brief, seed: 1 });
  return {
    id: `p-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: name || brief.businessName?.trim() || 'Untitled site',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    seed: 1,
    blank: Boolean(opts.blank),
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
// Blank projects recreated by older builds got a generic template site;
// convert untouched ones back to a genuinely empty canvas.
for (const p of store.projects) {
  if (p.name === 'Untitled site' && (p.chat?.length ?? 0) <= 1 && String(p.files?.['index.html'] ?? '').includes('Your Business')) {
    p.files = emptyFiles();
    p.blank = true;
  }
}
let currentFile = 'index.html';

function activeProject() {
  return store.projects.find((p) => p.id === store.activeId) ?? store.projects[0];
}
function saveProjects() {
  const ok = saveJson(PROJECTS_KEY, store);
  queueServerSync();
  return ok;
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
    del.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    del.title = 'Delete project';
    del.setAttribute('aria-label', `Delete ${p.name}`);
    del.addEventListener('click', () => {
      store.projects = store.projects.filter((x) => x.id !== p.id);
      if (serverMode && currentUser) {
        apiFetch(`/api/projects/${encodeURIComponent(p.id)}`, { method: 'DELETE' }).catch(() => {});
        knownServerIds.delete(p.id);
      }
      if (store.projects.length === 0) {
        // Last project deleted: start genuinely blank. Re-reading the
        // template form here used to resurrect the deleted project from
        // its bakery defaults, so the delete looked like it did nothing.
        const fresh = newProject(BLANK_BRIEF, undefined, { blank: true });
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
    btn.classList.toggle('active', name === currentFile);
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
  $('#deleteFileBtn').hidden = currentFile === 'index.html';
  renderDiagnostics();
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
        <p><strong>${audit.failed.length === 0 ? 'Clean audit, nothing to fix.' : `${audit.failed.length} finding(s) to fix.`}</strong></p>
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
  previewFrame.style.opacity = '0';
  previewFrame.srcdoc = inlineForPreview(files);
  const audit = auditSite(files);
  const isEmpty = String(files['index.html'] ?? '').includes(EMPTY_MARKER);
  if (isEmpty) {
    scorePill.textContent = 'No site yet';
    scorePill.removeAttribute('data-grade');
  } else {
    scorePill.textContent = `Audit ${audit.score}/100`;
    scorePill.dataset.grade = gradeFor(audit.score);
  }
  const exportBtnEl = $('#exportBtn');
  if (exportBtnEl) {
    exportBtnEl.disabled = isEmpty;
    exportBtnEl.title = isEmpty ? 'Generate a site first, then export' : '';
  }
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

  // Starter chips duplicate the example cards; show them only once
  // the examples are gone (i.e. never while examples are visible).
  const starters = $('#starterChips');
  starters.replaceChildren();
  starters.hidden = project.chat.length <= 1;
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

  // Example briefs fill the empty first-run chat; gone once talking.
  const examples = $('#chatExamples');
  if (examples) {
    if (project.chat.length > 1 && !examples.hidden && !examples.classList.contains('leaving')) {
      examples.classList.add('leaving');
      setTimeout(() => {
        examples.hidden = true;
        examples.classList.remove('leaving');
      }, 190);
    } else if (project.chat.length <= 1) {
      examples.hidden = false;
      examples.classList.remove('leaving');
    }
    if (!examples.dataset.wired) {
      examples.dataset.wired = '1';
      for (const btn of examples.querySelectorAll('[data-example]')) {
        btn.addEventListener('click', () => {
          const starter = STARTERS.find((s) => s.preset === btn.dataset.example);
          if (!starter) return;
          applyBrief(PRESETS[starter.preset]);
          persistBriefFromForm();
          void sendChat(starter.prompt);
        });
      }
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
  renderAuthArea();
  const statusBar = $('#statusBar');
  if (statusBar) {
    statusBar.textContent = serverMode
      ? (currentUser ? `● Connected as ${currentUser.email} · projects syncing` : '● Full server · not signed in')
      : '● Static demo · projects stay in this browser';
  }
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
    const textAdvice = adviseStack({ text: userText, dataNeeds: 'auto', industry: brief.industry });
    if (textAdvice.needsBackend && brief.dataNeeds === 'auto') {
      brief.dataNeeds = textAdvice.auth && textAdvice.commerce ? 'commerce'
        : textAdvice.auth ? 'accounts'
        : textAdvice.resource === 'posts' ? 'content' : 'bookings';
    }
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
    note ?? 'Generated from the template brief, deterministic, offline, and audit-clean. Add an AI key in AI settings if you would rather describe changes in chat.',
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
  const advice = adviseStack({
    text: `${b.businessName} ${b.tagline} ${b.description}`,
    dataNeeds: b.dataNeeds,
    industry: b.industry,
  });
  lines.push(`Stack judgement: ${adviceSummary(advice)}`);
  return lines.join('\n');
}

let abortController = null;

function setBusy(busy) {
  sendBtn.disabled = busy;
  sendBtn.textContent = busy ? 'Sending…' : 'Send';
  stopBtn.hidden = !busy;
  typingEl.hidden = !busy;
}

async function callModel(project, advice) {
  const system = buildSystemPrompt({
    facts: `${factsFromBrief()}${advice ? `\nStack judgement for this request: ${adviceSummary(advice)}` : ''}`,
    currentFiles: project.touchedByAi ? project.files : null,
    extraSkills: installedSkills,
    agents: settings.agents,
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

  const advice = adviseStack({
    text: `${text} ${factsFromBrief()}`,
    dataNeeds: readBriefForm().dataNeeds,
    industry: readBriefForm().industry,
  });
  abortController = new AbortController();
  setBusy(true);
  try {
    const reply = await callModel(project, advice);
    const parsed = parseModelReply(reply);
    project.files = mergeGenerated(project.files, parsed.files);
    project.touchedByAi = true;
    snapshot(project, 'AI generation');
    // If the judgement says this site needs a backend but the model
    // only returned frontend files, add the template backend so the
    // site is complete either way.
    if (advice.needsBackend && !Object.keys(project.files).some((k) => k.startsWith('server/'))) {
      const adviceOverride = advice.commerce ? 'commerce'
        : advice.auth ? 'accounts'
        : advice.resource === 'posts' ? 'content' : 'bookings';
      const tpl = buildSite({ ...readBriefForm(), dataNeeds: adviceOverride, seed: project.seed ?? 1 });
      const backendOnly = Object.fromEntries(
        Object.entries(tpl).filter(([k]) => k.startsWith('server/') || k === '.gitignore'),
      );
      if (Object.keys(backendOnly).length) {
        project.files = mergeGenerated(project.files, backendOnly);
        snapshot(project, 'Template backend added');
        pushMsg(project, 'system', `Added the template backend (${advice.backend === 'fastapi' ? 'FastAPI' : 'Express'} + ${advice.database}) from the stack judgement, see server/README.md in the Code tab.`, null);
      }
    }
    if (parsed.files['index.html']) {
      const titleMatch = /<title>([^<]+)<\/title>/i.exec(project.files['index.html']);
      if (titleMatch) project.name = titleMatch[1].split('-')[0].trim() || project.name;
    }
    let audit = auditSite(project.files);
    const msg = pushMsg(project, 'assistant', parsed.summary || 'Done, see the preview.', {
      score: audit.score,
      changed: Object.keys(parsed.files).join(', '),
      dropped: parsed.errors.length ? parsed.errors : undefined,
    });

    // One automatic repair pass: the audit findings go back to the
    // model, which returns only the files it changes.
    if (audit.failed.length > 0 && (settings.agents ?? []).includes('auditor')) {
      pushMsg(project, 'system', `Audit ${audit.score}/100, sending ${audit.failed.length} finding(s) back for one repair pass.`, null);
      renderChat();
      try {
        const findings = audit.failed.map((f) => `- [${f.severity}] ${f.label}: ${f.detail}`).join('\n');
        const repairReply = await chatComplete({
          providerId: settings.providerId,
          apiKey: settings.apiKey,
          model: settings.model,
          baseUrl: settings.baseUrl,
          system: buildSystemPrompt({ facts: `${factsFromBrief()}\nStack judgement: ${adviceSummary(advice)}`, currentFiles: project.files, extraSkills: installedSkills, agents: settings.agents }),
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
          msg.text += `\n\nAuto-fix pass could not complete (${repairErr.message}), the ${audit.score}/100 result stands.`;
        }
      }
    }
    const syntaxFailures = validateProject(project.files ?? {}).filter((r) => !r.ok).length;
    pushMsg(project, 'system', `Agents: Planner → ${advice.backend ?? 'static'}/${advice.database ?? 'no database'} · Security review ${syntaxFailures ? `flagged ${syntaxFailures} file(s)` : 'clean'} · Auditor ${audit.score}/100${(settings.agents ?? []).includes('auditor') ? '' : ' (repair loop off)'}.`, null);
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
  generateFromTemplate({ note: 'Copy shuffled with a new seed, same structure, fresh wording choices.' });
});

// ---------- projects events ----------
$('#newProjectBtn').addEventListener('click', () => {
  persistBriefFromForm();
  const project = newProject(BLANK_BRIEF, undefined, { blank: true });
  store.projects.unshift(project);
  store.activeId = project.id;
  currentFile = 'index.html';
  applyBrief(BLANK_BRIEF);
  saveProjects();
  renderAll();
  chatInput.focus();
});

// ---------- preview chrome ----------
const viewButtons = [...document.querySelectorAll('[data-view]')];
function positionTabIndicator() {
  const bar = $('#tabIndicator');
  const active = viewButtons.find((b) => b.getAttribute('aria-selected') === 'true') ?? viewButtons[0];
  if (!bar || !active) return;
  bar.style.width = `${active.offsetWidth}px`;
  bar.style.transform = `translateX(${active.offsetLeft}px)`;
}
function setView(view) {
  for (const btn of viewButtons) {
    btn.setAttribute('aria-pressed', String(btn.dataset.view === view));
    btn.setAttribute('aria-selected', String(btn.dataset.view === view));
  }
  for (const pane of ['preview', 'code', 'audit', 'history', 'images']) {
    document.getElementById(`pane-${pane}`).hidden = pane !== view;
  }
  document.getElementById('deviceSeg').style.visibility = view === 'preview' ? 'visible' : 'hidden';
  positionTabIndicator();
}
viewButtons.forEach((btn) => btn.addEventListener('click', () => setView(btn.dataset.view)));
positionTabIndicator();
document.querySelector('.stage-tabs')?.addEventListener('keydown', (e) => {
  const idx = viewButtons.indexOf(document.activeElement);
  if (idx === -1) return;
  let next = null;
  if (e.key === 'ArrowRight') next = viewButtons[(idx + 1) % viewButtons.length];
  else if (e.key === 'ArrowLeft') next = viewButtons[(idx - 1 + viewButtons.length) % viewButtons.length];
  else if (e.key === 'Home') next = viewButtons[0];
  else if (e.key === 'End') next = viewButtons[viewButtons.length - 1];
  if (next) {
    e.preventDefault();
    next.focus();
    setView(next.dataset.view);
  }
});

// Theme: light paper by default, graphite glass on request, persisted.
const themeToggle = $('#themeToggle');
function applyTheme(dark) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  themeToggle?.setAttribute('aria-pressed', String(dark));
  if (themeToggle) themeToggle.textContent = dark ? 'Light' : 'Dark';
}
let savedTheme = null;
try { savedTheme = localStorage.getItem('siteforge-theme'); } catch { /* private mode */ }
applyTheme(savedTheme === 'dark');
themeToggle?.addEventListener('click', () => {
  const dark = document.documentElement.dataset.theme !== 'dark';
  try { localStorage.setItem('siteforge-theme', dark ? 'dark' : 'light'); } catch { /* private mode */ }
  applyTheme(dark);
});

// Toasts (21st.dev Sonner pattern, vanilla port).
function toast(message) {
  const root = $('#toastRoot');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 260);
  }, 2600);
}
$('#themeToggle')?.addEventListener('click', () => {
  toast(document.documentElement.dataset.theme === 'dark' ? 'Dark theme on' : 'Light theme on');
});
$('#exportBtn')?.addEventListener('click', () => toast('Preparing your ZIP…'));
$('#copyBtn')?.addEventListener('click', () => toast('Copied to clipboard'));

// Command palette (21st.dev Apple Spotlight / command pattern, vanilla port).
const commandDialog = $('#commandDialog');
function filterCommand(query) {
  const q = query.toLowerCase();
  document.querySelectorAll('.cmd-item').forEach((item) => {
    item.hidden = !item.textContent.toLowerCase().includes(q);
  });
}
function openCommand() {
  if (!commandDialog) return;
  commandDialog.showModal();
  const input = $('#cmdInput');
  if (input) {
    input.value = '';
    filterCommand('');
    input.focus();
  }
}
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openCommand();
  }
});
$('#cmdInput')?.addEventListener('input', (e) => filterCommand(e.target.value));
$('#cmdInput')?.addEventListener('keydown', (e) => {
  const visible = [...document.querySelectorAll('.cmd-item:not([hidden])')];
  if (e.key === 'Enter') {
    visible[0]?.click();
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const idx = visible.indexOf(document.activeElement);
    const next = e.key === 'ArrowDown'
      ? visible[Math.min(idx + 1, visible.length - 1)] ?? visible[0]
      : visible[Math.max(idx - 1, 0)] ?? visible[visible.length - 1];
    next?.focus();
  }
});
document.querySelectorAll('.cmd-item').forEach((item) => {
  item.addEventListener('click', () => {
    const action = item.dataset.cmd;
    commandDialog?.close();
    if (action === 'landing') window.location.href = 'landing.html';
    else if (action === 'export') $('#exportBtn')?.click();
    else if (action === 'new') $('#newProjectBtn')?.click();
    else if (action === 'ai') document.querySelector('.open-settings')?.click();
    else if (action === 'theme') $('#themeToggle')?.click();
    else if (action === 'sidebar') $('#sidebarToggle')?.click();
    else if (action?.startsWith('view:')) setView(action.slice(5));
  });
});

// Clear chat: reset the conversation to the greeting, keep the project.
$('#clearChatBtn')?.addEventListener('click', () => {
  const project = activeProject();
  project.chat = [{ role: 'assistant', text: GREETING, ts: Date.now() }];
  touch(project);
  saveProjects();
  renderChat();
  toast('Chat cleared');
});

// Composer grows with the text (to a cap), resets after send.
const composerInput = $('#chat-input');
composerInput?.addEventListener('input', () => {
  composerInput.style.height = 'auto';
  composerInput.style.height = `${Math.min(composerInput.scrollHeight, 140)}px`;
});
$('#chatForm')?.addEventListener('submit', () => {
  requestAnimationFrame(() => { if (composerInput) composerInput.style.height = ''; });
});

// Resizable panes: drag or arrow-key the splitters; sizes persist.
const bxLayout = $('.layout3');
function persistLayout() {
  try {
    localStorage.setItem('siteforge-layout', JSON.stringify({
      sidebar: parseInt(bxLayout?.style.getPropertyValue('--sidebar-w') ?? '', 10) || undefined,
      chat: parseInt(bxLayout?.style.getPropertyValue('--chat-w') ?? '', 10) || undefined,
    }));
  } catch { /* private mode */ }
}
try {
  const savedLayout = JSON.parse(localStorage.getItem('siteforge-layout') || 'null');
  if (savedLayout && bxLayout) {
    if (savedLayout.sidebar) bxLayout.style.setProperty('--sidebar-w', `${savedLayout.sidebar}px`);
    if (savedLayout.chat) bxLayout.style.setProperty('--chat-w', `${savedLayout.chat}px`);
  }
} catch { /* private mode */ }
function initSplitter(el, kind) {
  if (!el || !bxLayout) return;
  const isSidebar = kind === 'sidebar';
  const prop = isSidebar ? '--sidebar-w' : '--chat-w';
  const min = isSidebar ? 220 : 320;
  const max = isSidebar ? 420 : 760;
  const clampPx = (v) => Math.min(max, Math.max(min, Math.round(v)));
  const baseWidth = () => (isSidebar ? $('.sidebar') : $('.chatpane'))?.getBoundingClientRect().width || (isSidebar ? 264 : 480);
  el.addEventListener('pointerdown', (e) => {
    if (window.innerWidth <= 900 || bxLayout.classList.contains('sidebar-collapsed') || bxLayout.classList.contains('account-mode')) return;
    e.preventDefault();
    bxLayout.style.transition = 'none';
    el.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startW = baseWidth();
    const move = (ev) => {
      bxLayout.style.setProperty(prop, `${clampPx(startW + ev.clientX - startX)}px`);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      bxLayout.style.transition = '';
      persistLayout();
      requestAnimationFrame(updateMeasureReadout);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  });
  el.addEventListener('dblclick', () => {
    bxLayout.style.removeProperty(prop);
    persistLayout();
    requestAnimationFrame(updateMeasureReadout);
  });
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const dir = e.key === 'ArrowRight' ? 16 : -16;
    bxLayout.style.setProperty(prop, `${clampPx(baseWidth() + dir)}px`);
    persistLayout();
  });
}
initSplitter($('#splitSidebar'), 'sidebar');
initSplitter($('#splitChat'), 'chat');
$('#showSidebarBtn')?.addEventListener('click', () => $('#sidebarToggle')?.click());

// Account mode: sidebar swaps to settings nav, main area becomes the page.
function syncAccountEntry() {
  const sub = $('#accountEntrySub');
  if (!sub) return;
  let user = null;
  try { user = currentUser; } catch { /* before declaration during init */ }
  sub.textContent = user
    ? user.email
    : (needsKey() ? 'Sign in · Add an AI key' : 'Sign in · AI connected');
}
function setAccountView(view) {
  document.querySelectorAll('.account-nav-item').forEach((b) => {
    b.setAttribute('aria-current', String(b.dataset.accountView === view));
  });
  document.querySelectorAll('.account-panel').forEach((p) => {
    p.hidden = p.dataset.accountPanel !== view;
  });
}
function setSidebarMode(mode) {
  const account = mode === 'account';
  document.body.dataset.sidebarMode = mode;
  bxLayout?.classList.toggle('account-mode', account);
  const page = $('#accountPage');
  if (page) page.hidden = !account;
  const nav = $('#accountNav');
  if (nav) nav.hidden = !account;
  syncAccountEntry();
  if (account) {
    const ai = $('#overviewAiStatus');
    if (ai) ai.textContent = $('#providerStatus')?.textContent ?? '';
    const gh = $('#overviewGithubStatus');
    if (gh) gh.textContent = $('#githubStatus')?.textContent ?? '';
  }
  requestAnimationFrame(updateMeasureReadout);
}
$('#accountEntryBtn')?.addEventListener('click', () => {
  setSidebarMode('account');
  setAccountView('overview');
  $('#accountBackBtn')?.focus();
});
$('#chatStatus')?.addEventListener('click', () => {
  setSidebarMode('account');
  setAccountView('ai');
});
$('#cmdHintBtn')?.addEventListener('click', () => openCommand());
$('#accountBackBtn')?.addEventListener('click', () => {
  setSidebarMode('builder');
  $('#accountEntryBtn')?.focus();
});
document.querySelectorAll('.account-nav-item').forEach((btn) => {
  btn.addEventListener('click', () => setAccountView(btn.dataset.accountView));
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.body.dataset.sidebarMode === 'account' && !document.querySelector('dialog[open]')) {
    setSidebarMode('builder');
    $('#accountEntryBtn')?.focus();
  }
});
$('#securitySessionsBtn')?.addEventListener('click', () => $('#sessionsBtn')?.click());
$('#securityPasswordBtn')?.addEventListener('click', () => $('#sessionsBtn')?.click());

$('#sidebarToggle')?.addEventListener('click', () => {
  const layout = $('.layout3');
  const collapsed = layout?.classList.toggle('sidebar-collapsed');
  $('#sidebarToggle')?.setAttribute('aria-expanded', String(!collapsed));
  const sidebar = $('.sidebar');
  if (sidebar) sidebar.inert = collapsed;
  requestAnimationFrame(updateMeasureReadout);
});

let measureTimer = null;
let measureRetries = 0;
function updateMeasureReadout() {
  const el = $('#measureReadout');
  if (!el || !deviceFrame) return;
  const width = deviceFrame.clientWidth;
  if (!width) {
    // Still hidden behind the sign-in gate, retry until it has size
    // instead of freezing on a bogus "0px wide" reading.
    if (measureRetries++ < 90) requestAnimationFrame(updateMeasureReadout);
    return;
  }
  measureRetries = 0;
  el.style.width = `${width}px`;
  const active = [...document.querySelectorAll('[data-device]')].find((b) => b.getAttribute('aria-pressed') === 'true');
  const label = active?.dataset.device ?? 'desktop';
  el.textContent = `${width}px wide · ${label}`;
}
const deviceButtons = [...document.querySelectorAll('[data-device]')];
deviceButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    for (const b of deviceButtons) b.setAttribute('aria-pressed', String(b === btn));
    deviceFrame.className = `device-frame device-${btn.dataset.device} animating`;
    clearTimeout(deviceFrame._animTimer);
    deviceFrame._animTimer = setTimeout(() => deviceFrame.classList.remove('animating'), 320);
    requestAnimationFrame(updateMeasureReadout);
  });
});
updateMeasureReadout();
if (deviceFrame && 'ResizeObserver' in window) {
  new ResizeObserver(() => updateMeasureReadout()).observe(deviceFrame);
}
// Spotlight hover + click sparks (vanilla ports of React Bits
// SpotlightCard / ClickSpark; 21st.dev Spotlight Card family).
if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches && window.matchMedia('(hover: hover)').matches) {
  let spotTarget = null;
  document.addEventListener('pointermove', (e) => {
    const el = e.target.closest?.('.chat-example, .stock-card, .project-item');
    if (el !== spotTarget) spotTarget = el;
    if (!el) return;
    if (!el.hasAttribute('data-spotlight')) el.setAttribute('data-spotlight', '');
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${(((e.clientY - r.top) / r.height) * 100).toFixed(1)}%`);
    if (el.classList.contains('stock-card')) {
      const px = (e.clientX - r.left) / r.width;
      const py = (e.clientY - r.top) / r.height;
      el.style.transform = `perspective(700px) rotateX(${((0.5 - py) * 7).toFixed(2)}deg) rotateY(${((px - 0.5) * 9).toFixed(2)}deg)`;
    }
  }, { passive: true });
}
document.addEventListener('pointerout', (e) => {
  const card = e.target.closest?.('.stock-card');
  if (card && !card.contains(e.relatedTarget)) card.style.transform = '';
});

document.addEventListener('pointerdown', (e) => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (!e.target.closest?.('.btn-primary')) return;
  for (let i = 0; i < 10; i++) {
    const spark = document.createElement('span');
    spark.className = 'spark';
    spark.style.left = `${e.clientX}px`;
    spark.style.top = `${e.clientY}px`;
    document.body.appendChild(spark);
    const angle = (i / 10) * Math.PI * 2 + Math.random() * 0.5;
    const dist = 24 + Math.random() * 22;
    spark.animate([
      { transform: `translate(-50%, -50%) rotate(${angle}rad) translateY(0)`, opacity: 1 },
      { transform: `translate(-50%, -50%) rotate(${angle}rad) translateY(${-dist}px)`, opacity: 0 },
    ], { duration: 420 + Math.random() * 140, easing: 'cubic-bezier(0, 0, 0.2, 1)' }).onfinish = () => spark.remove();
  }
});

window.addEventListener('resize', () => {
  positionTabIndicator();
  clearTimeout(measureTimer);
  measureTimer = setTimeout(updateMeasureReadout, 120);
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
  li.append(strong, document.createTextNode(`, ${skill.covers}`));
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

function buildAgentToggles() {
  const wrap = $('#agentToggles');
  if (!wrap) return;
  wrap.replaceChildren();
  for (const agent of AGENTS) {
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = agent.id;
    box.checked = (settings.agents ?? []).includes(agent.id);
    label.append(box, document.createTextNode(`${agent.name}, ${agent.role}`));
    wrap.appendChild(label);
  }
}

function openSettings() {
  buildAgentToggles();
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
    agents: [...document.querySelectorAll('#agentToggles input:checked')].map((i) => i.value),
  };
  saveJson(SETTINGS_KEY, settings);
  settingsDialog.close();
  updateProviderStatus();
  const project = activeProject();
  pushMsg(project, 'system', needsKey() ? 'AI settings saved, still no key for this provider, so chat uses template mode.' : `AI settings saved, ${providerStatusText()}.`, null);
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
    testResult.textContent = `Connected, reply: “${String(reply).trim().slice(0, 60)}”`;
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
    p.textContent = 'No checkpoints yet, generate or edit the site and one appears here.';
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
    p.textContent = 'No commits loaded, press Refresh commits.';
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
      if (!createIfMissing) throw new Error(`Repository ${owner}/${repo} does not exist yet, use “Create repo & push”.`);
      ghDialogStatus('Creating repository…');
      await ghCreateRepo(ghSettings.token, {
        name: repo,
        description: `${project.name}, built with SiteForge`,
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
  const check = validateFile(currentFile, codeEditor.value);
  if (!check.ok) {
    renderDiagnostics();
    codeEditor.focus();
    return;
  }
  project.files = { ...(project.files ?? {}), [currentFile]: codeEditor.value };
  snapshot(project, `Edited ${currentFile}`);
  touch(project);
  saveProjects();
  renderAll();
});

// ---------- diagnostics, file creation, DNA + project import, hosting, skills, MCP ----------
function renderDiagnostics() {
  const el = $('#editorDiagnostics');
  if (!el) return;
  const project = activeProject();
  const editing = !codeEditor.hidden;
  const currentCheck = validateFile(currentFile, editing ? codeEditor.value : (project.files?.[currentFile] ?? ''));
  const failures = validateProject(project.files ?? {}).filter((r) => !r.ok);
  const audit = auditSite(project.files ?? {});
  const bad = !currentCheck.ok || failures.length > 0;
  el.className = `editor-diagnostics ${bad ? 'bad' : 'ok'}`;
  if (!currentCheck.ok) {
    el.textContent = `✗ ${currentFile}${currentCheck.line ? ` line ${currentCheck.line}` : ''}: ${currentCheck.error}, fix before saving.`;
  } else if (failures.length) {
    el.textContent = `✗ ${failures.length} file(s) with syntax errors: ${failures.map((f) => f.file).join(', ')}. Audit ${audit.score}/100, open a broken file to see its error.`;
  } else {
    el.textContent = `✓ Syntax OK · Audit ${audit.score}/100${currentCheck.note ? ` · ${currentCheck.note}` : ''}`;
  }
}

let diagTimer = null;
codeEditor.addEventListener('input', () => {
  clearTimeout(diagTimer);
  diagTimer = setTimeout(renderDiagnostics, 250);
});

// ---- create / delete files ----
const FILE_STUBS = {
  '.html': '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <title>New page</title>\n</head>\n<body>\n\n</body>\n</html>\n',
  '.css': '/* New stylesheet */\n',
  '.js': '// New script\n',
  '.json': '{}\n',
  '.md': '# New document\n',
  '.txt': '',
  '.py': '# New module\n',
  '.sql': '-- New SQL\n',
  '.yml': '# New YAML\n',
  '.yaml': '# New YAML\n',
  '.toml': '# New TOML\n',
};

function createFileFromInput() {
  const project = activeProject();
  const input = $('#newFileName');
  const name = input.value.trim();
  const diag = $('#editorDiagnostics');
  const fail = (msg) => {
    diag.className = 'editor-diagnostics bad';
    diag.textContent = `✗ ${msg}`;
    input.focus();
  };
  if (!name || /[/\\]/.test(name) || name.includes('..')) return fail('File name must be a plain name like notes.txt (no folders).');
  if (name === '.env') return fail('Refusing to create a .env file, secrets belong in server/.env on the server, created by hand there.');
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.')).toLowerCase() : '';
  const special = name === '.gitignore' || name === '.env.example';
  if (!special && !FILE_STUBS[ext]) return fail(`Unsupported extension "${ext || '(none)'}", use .html .css .js .json .md .txt .py .sql .yml .yaml .toml.`);
  if ((project.files ?? {})[name] !== undefined) return fail(`“${name}” already exists in this project.`);
  project.files = { ...(project.files ?? {}), [name]: special ? '' : (FILE_STUBS[ext] ?? '') };
  snapshot(project, `Created ${name}`);
  currentFile = name;
  $('#newFileRow').hidden = true;
  saveProjects();
  renderAll();
}
$('#newFileBtn').addEventListener('click', () => {
  $('#newFileRow').hidden = false;
  $('#newFileName').value = '';
  $('#newFileName').focus();
});
$('#cancelNewFileBtn').addEventListener('click', () => {
  $('#newFileRow').hidden = true;
});
$('#createFileBtn').addEventListener('click', createFileFromInput);
$('#newFileName').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') createFileFromInput();
});

$('#deleteFileBtn').addEventListener('click', () => {
  const project = activeProject();
  if (currentFile === 'index.html') return;
  const name = currentFile;
  const files = { ...(project.files ?? {}) };
  delete files[name];
  project.files = files;
  snapshot(project, `Deleted ${name}`);
  currentFile = 'index.html';
  saveProjects();
  renderAll();
});

// ---- design DNA import ----
$('#dnaImportBtn').addEventListener('click', async () => {
  const status = $('#dnaStatus');
  const url = $('#dnaUrl').value.trim();
  const paste = $('#dnaPaste').value.trim();
  status.className = 'test-result';
  status.textContent = 'Importing…';
  try {
    let html = '';
    if (paste) {
      html = paste;
    } else {
      if (!url) throw new Error('Paste a URL or page source first.');
      let res;
      try {
        res = await fetch(url);
      } catch {
        throw new Error('The browser was blocked from fetching that site (CORS). Use “Paste page source instead”, open the site, View Source, copy all, paste it here.');
      }
      if (!res.ok) throw new Error(`That site returned HTTP ${res.status}.`);
      html = await res.text();
    }
    const { palette, fonts, host, warnings } = buildImportedPalette({ url: url || 'pasted source', html, css: '' });
    const id = `custom-${slugify(host)}-${Date.now().toString(36)}`;
    customPalettes[id] = palette;
    saveCustomPalettes();
    buildSwatches();
    const radio = form.querySelector(`input[name="palette"][value="${id}"]`);
    if (radio) radio.checked = true;
    status.className = 'test-result good';
    status.textContent = `Imported from ${host}, accent ${palette.accent}, display font ${fonts.display || 'inherited'}.${warnings?.length ? ` ${warnings.join(' ')}` : ''}`;
    generateFromTemplate({
      note: `Design DNA imported from ${host}: palette “Imported · ${host}” selected (accent ${palette.accent}, display font ${fonts.display || '-'}, body font ${fonts.body || '-'}). The site was regenerated with it; with an AI key, new generations follow the same tokens.`,
    });
  } catch (err) {
    status.className = 'test-result bad';
    status.textContent = err.message;
  }
});

// ---- existing-project import ----
const importInput = $('#importInput');
const importCard = $('#importCard');
$('#importBtn').addEventListener('click', () => importInput.click());
importInput.addEventListener('change', () => {
  void handleImport(importInput.files);
  importInput.value = '';
});
importCard.addEventListener('dragover', (event) => {
  event.preventDefault();
  importCard.classList.add('drag-over');
});
importCard.addEventListener('dragleave', () => importCard.classList.remove('drag-over'));
importCard.addEventListener('drop', (event) => {
  event.preventDefault();
  importCard.classList.remove('drag-over');
  void handleImport(event.dataTransfer.files);
});

async function handleImport(fileList) {
  const status = $('#importStatus');
  const filesIn = [...(fileList ?? [])];
  if (!filesIn.length) return;
  status.className = 'test-result';
  status.textContent = 'Importing…';
  try {
    const entries = filesIn.map((f) => ({ name: f.name, text: () => f.text(), bytes: () => f.arrayBuffer() }));
    const result = await importEntries(entries);
    const extracted = extractBriefFromText(result.text, { html: result.htmlText });
    const brief = { ...readBriefForm(), ...extracted };

    let dnaNote = '';
    if (result.htmlText.trim() || result.cssText.trim()) {
      try {
        const { palette, host, fonts, warnings } = buildImportedPalette({ url: 'imported files', html: result.htmlText, css: result.cssText });
        const id = `custom-${slugify(host)}-${Date.now().toString(36)}`;
        customPalettes[id] = palette;
        saveCustomPalettes();
        buildSwatches();
        brief.paletteId = id;
        dnaNote = ` Design DNA: accent ${palette.accent}, display font ${fonts.display || 'inherited'}, palette “Imported · ${host}” applied.${warnings?.length ? ` ${warnings.join(' ')}` : ''}`;
      } catch {
        // no colours found in imported code, keep the chosen palette
      }
    }

    const advice = adviseStack({
      text: `${result.text.slice(0, 4000)} ${brief.businessName ?? ''} ${brief.description ?? ''}`,
      dataNeeds: brief.dataNeeds,
      industry: brief.industry,
    });
    const hasCode = Object.keys(result.files).length > 0;
    let files = buildSite({ ...brief, seed: 1 });
    if (hasCode) files = mergeGenerated(files, result.files);

    const project = newProject(brief, brief.businessName?.trim() || 'Imported project');
    project.files = files;
    project.versions = addSnapshot([], files, 'Imported project', Date.now(), auditSite(files).score);
    const audit = auditSite(files);
    project.chat = [{
      role: 'assistant',
      ts: Date.now(),
      text: `Imported ${result.formats.join(', ') || 'files'}${brief.businessName ? `, identified “${brief.businessName}”` : ''}${brief.city ? ` (${brief.city})` : ''}. ${hasCode ? 'Existing code files were kept and hardened (canonical security headers applied).' : 'No usable code files found, generated from the extracted brief instead.'}${dnaNote}\nStack judgement: ${adviceSummary(advice)}\n\nNext: edit files in the Code tab, iterate in chat (add an AI key for written changes), or push to GitHub from History.`,
      meta: { score: audit.score, changed: `${Object.keys(files).length} files` },
    }];
    if (result.notes.length) {
      project.chat.push({ role: 'system', text: result.notes.join(' '), ts: Date.now() });
    }
    store.projects.unshift(project);
    store.activeId = project.id;
    currentFile = 'index.html';
    applyBrief(brief);
    saveProjects();
    renderAll();
    status.className = 'test-result good';
    status.textContent = `Imported “${project.name}”.`;
  } catch (err) {
    status.className = 'test-result bad';
    status.textContent = `Import failed: ${err.message}`;
  }
}

// ---- hosting & CI/CD ----
$('#hostingBtn').addEventListener('click', () => {
  const project = activeProject();
  const brief = readBriefForm();
  const hasServer = Object.keys(project.files ?? {}).some((k) => k.startsWith('server/'));
  let advice = adviseStack({
    text: `${brief.businessName} ${brief.tagline} ${brief.description}`,
    dataNeeds: brief.dataNeeds,
    industry: brief.industry,
  });
  if (hasServer && !advice.needsBackend) {
    const isPython = 'server/app/main.py' in (project.files ?? {});
    advice = adviseStack({ text: isPython ? 'machine learning' : '', dataNeeds: 'accounts' });
  }
  const hosting = adviseHosting({
    budget: $('#hostBudget').value,
    traffic: $('#hostTraffic').value,
    needsBackend: advice.needsBackend,
    database: advice.database,
  });
  project.files = {
    ...(project.files ?? {}),
    '.github/workflows/deploy.yml': deployWorkflow(advice, hosting),
    'HOSTING.md': hostingPlanMd({ projectName: project.name, advice, hosting }),
  };
  snapshot(project, 'Added CI/CD + hosting plan');
  pushMsg(
    project,
    'assistant',
    `Hosting plan (${hosting.monthlyEstimate}): ${hosting.recommendations.map((r) => `${r.layer} → ${r.service}`).join(' · ')}. Generated .github/workflows/deploy.yml and HOSTING.md into the project, open them in the Code tab, set the secrets listed there, push, and deploy.`,
    { changed: 'HOSTING.md, .github/workflows/deploy.yml' },
  );
  currentFile = 'HOSTING.md';
  saveProjects();
  renderAll();
  setView('code');
});

// ---- skills from GitHub ----
const SKILLS_KEY = 'siteforge-skills-v1';
let installedSkills = loadJson(SKILLS_KEY, []);
function saveSkills() {
  saveJson(SKILLS_KEY, installedSkills);
}
function renderInstalledSkills() {
  const ul = $('#installedSkills');
  ul.replaceChildren();
  if (!installedSkills.length) {
    const li = document.createElement('li');
    li.textContent = 'No extra skills installed yet.';
    ul.appendChild(li);
    return;
  }
  installedSkills.forEach((skill, index) => {
    const li = document.createElement('li');
    li.className = 'skill-row';
    const text = document.createElement('span');
    const strong = document.createElement('strong');
    strong.textContent = skill.name;
    text.append(strong, document.createTextNode(`, ${skill.description || 'from GitHub'}`));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn btn-ghost btn-small';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', `Remove skill ${skill.name}`);
    remove.addEventListener('click', () => {
      installedSkills.splice(index, 1);
      saveSkills();
      renderInstalledSkills();
    });
    li.append(text, remove);
    ul.appendChild(li);
  });
}
$('#addSkillBtn').addEventListener('click', async () => {
  const status = $('#skillStatus');
  const url = $('#skillUrl').value.trim();
  status.className = 'test-result';
  status.textContent = 'Fetching…';
  try {
    const skill = await fetchSkill(url);
    if (installedSkills.some((s) => s.name === skill.name)) {
      status.className = 'test-result bad';
      status.textContent = `“${skill.name}” is already installed.`;
      return;
    }
    installedSkills.push(skill);
    saveSkills();
    renderInstalledSkills();
    status.className = 'test-result good';
    status.textContent = `Installed “${skill.name}”, it now joins every AI prompt.`;
    $('#skillUrl').value = '';
  } catch (err) {
    status.className = 'test-result bad';
    status.textContent = err.message;
  }
});
renderInstalledSkills();

// ---- MCP connectors ----
const MCP_KEY = 'siteforge-mcp-v1';
let mcpConnectors = loadJson(MCP_KEY, []);
function saveMcp() {
  saveJson(MCP_KEY, mcpConnectors);
}
function renderMcpList() {
  const ul = $('#mcpList');
  ul.replaceChildren();
  if (!mcpConnectors.length) {
    const li = document.createElement('li');
    li.textContent = 'No connectors yet.';
    ul.appendChild(li);
    return;
  }
  mcpConnectors.forEach((entry, index) => {
    const li = document.createElement('li');
    li.className = 'mcp-row';
    const text = document.createElement('span');
    const strong = document.createElement('strong');
    strong.textContent = entry.name;
    text.append(strong, document.createTextNode(`, ${entry.url}${entry.status ? ` · ${entry.status}` : ''}`));
    const testBtn = document.createElement('button');
    testBtn.type = 'button';
    testBtn.className = 'btn btn-ghost btn-small';
    testBtn.textContent = 'Test';
    testBtn.addEventListener('click', async () => {
      entry.status = 'Testing…';
      renderMcpList();
      try {
        const result = await testConnector(entry.url);
        entry.status = describeConnectorResult(result);
      } catch (err) {
        entry.status = `Failed: ${err.message}`;
      }
      saveMcp();
      renderMcpList();
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn btn-ghost btn-small';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', `Remove connector ${entry.name}`);
    remove.addEventListener('click', () => {
      mcpConnectors.splice(index, 1);
      saveMcp();
      renderMcpList();
    });
    li.append(text, testBtn, remove);
    ul.appendChild(li);
  });
}
$('#addMcpBtn').addEventListener('click', () => {
  const name = $('#mcpName').value.trim() || 'connector';
  const url = $('#mcpUrl').value.trim();
  if (!url) return;
  try {
    new URL(url);
  } catch {
    return;
  }
  mcpConnectors.push({ id: `mcp-${Date.now()}`, name, url, status: '' });
  saveMcp();
  renderMcpList();
  $('#mcpName').value = '';
  $('#mcpUrl').value = '';
});
renderMcpList();

// ---------- images: AI (BYOK), stock, upload ----------
let imageCounter = 0;

function imgStatus(text, cls = '') {
  const el = $('#imgStatus');
  if (el) {
    el.className = `test-result ${cls}`;
    el.textContent = text;
  }
}
function currentImgSlot() {
  return $('#imgSlot')?.value || 'hero';
}

async function blobToDataUri(blob, max = 800) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('That file is not a readable image.'));
      el.src = url;
    });
    const { width, height } = fitDimensions(img.naturalWidth, img.naturalHeight, max);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(img, 0, 0, width, height);
    return { dataUri: canvas.toDataURL('image/jpeg', 0.82), width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function base64ToBlob(b64, mime) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime || 'image/png' });
}

async function insertImageAsset({ blob = null, remoteUrl = null, alt = '', slot, credit = '' }) {
  const project = activeProject();
  let src = remoteUrl;
  let width = 800;
  let height = 600;
  if (blob) {
    try {
      const converted = await blobToDataUri(blob);
      width = converted.width;
      height = converted.height;
      imageCounter += 1;
      const fname = `assets/${slot === 'hero' ? 'hero' : slot}-${slugifyPrompt(alt)}-${imageCounter}.jpg`;
      project.files = { ...(project.files ?? {}), [fname]: converted.dataUri };
      src = fname;
    } catch (err) {
      imgStatus(`Could not process that image: ${err.message}`, 'bad');
      return false;
    }
  }
  const res = insertImageIntoHtml(project.files?.['index.html'] ?? '', slot, {
    src, alt: String(alt).slice(0, 140), width, height,
  });
  if (!res.ok) {
    imgStatus(res.message, 'bad');
    return false;
  }
  project.files = { ...project.files, 'index.html': res.html };
  snapshot(project, `Added image (${slot})`);
  touch(project);
  pushMsg(
    project,
    'system',
    `Image inserted into ${slot === 'hero' ? 'the hero' : `gallery slot ${slot.slice(8)}`}${credit ? `, ${credit}` : ''}${remoteUrl ? ' (hotlinked, the site CSP may block it; download and upload to embed properly)' : ''}`,
    null,
  );
  const saved = saveProjects();
  if (saved === false) {
    pushMsg(project, 'system', 'Warning: browser storage is full, export a ZIP or push to GitHub to keep this image.', null);
    saveProjects();
  }
  renderAll();
  return true;
}

// source tabs
document.querySelectorAll('[data-imgsrc]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-imgsrc]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    document.querySelectorAll('.img-panel').forEach((p) => {
      p.hidden = p.dataset.panel !== btn.dataset.imgsrc;
    });
  });
});

// AI generation with the user's own key
$('#imgGenBtn').addEventListener('click', async () => {
  const prompt = $('#imgPrompt').value.trim();
  if (!prompt) {
    imgStatus('Describe the image first.', 'bad');
    return;
  }
  imgStatus('Generating… (this uses your provider key and can take 10-30 seconds)');
  try {
    const result = await generateImage({
      providerId: settings.providerId,
      apiKey: settings.apiKey,
      imageModel: $('#imgModel').value.trim(),
      prompt,
    });
    let blob;
    if (result.base64) {
      blob = base64ToBlob(result.base64, result.mime);
    } else {
      const res = await fetch(result.url);
      if (!res.ok) throw new Error(`Generated image download failed (HTTP ${res.status}).`);
      blob = await res.blob();
    }
    const ok = await insertImageAsset({ blob, alt: prompt, slot: currentImgSlot() });
    if (ok) imgStatus('Inserted, check the Preview tab.', 'good');
  } catch (err) {
    imgStatus(err.message, 'bad');
  }
});

// stock search (Openverse, no key)
$('#stockSearchBtn').addEventListener('click', async () => {
  const grid = $('#stockResults');
  grid.replaceChildren();
  imgStatus('Searching stock…');
  try {
    const results = await searchStock($('#stockQuery').value);
    if (!results.length) {
      imgStatus('No photos found, try different words.', 'bad');
      return;
    }
    imgStatus(`Found ${results.length} photos, pick one to insert into the selected slot.`, 'good');
    for (const item of results) {
      const card = document.createElement('div');
      card.className = 'stock-card';
      const img = document.createElement('img');
      img.src = item.thumb;
      img.alt = item.title;
      img.loading = 'lazy';
      const meta = document.createElement('p');
      meta.className = 'stock-meta';
      meta.textContent = `${item.title}, ${item.creator} · CC ${item.license}`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-ghost btn-small';
      btn.textContent = 'Insert';
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = 'Adding…';
        const slot = currentImgSlot();
        const credit = `Photo by ${item.creator} · CC ${item.license} via Openverse`;
        try {
          const res = await fetch(item.url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const blob = await res.blob();
          await insertImageAsset({ blob, alt: item.title, slot, credit });
        } catch {
          await insertImageAsset({ remoteUrl: item.url, alt: item.title, slot, credit: `${credit} (hotlinked)` });
        }
        btn.disabled = false;
        btn.textContent = 'Insert';
      });
      card.append(img, meta, btn);
      grid.appendChild(card);
    }
  } catch (err) {
    imgStatus(err.message, 'bad');
  }
});

// user-supplied uploads
$('#imgUpload').addEventListener('change', async (event) => {
  const files = [...(event.target.files ?? [])];
  event.target.value = '';
  if (!files.length) return;
  const baseSlot = currentImgSlot();
  for (const [i, file] of files.entries()) {
    let slot = baseSlot;
    if (i > 0) {
      const startAt = baseSlot.startsWith('gallery-') ? Number(baseSlot.slice(8)) : 1;
      slot = `gallery-${Math.min(3, startAt + i)}`;
    }
    await insertImageAsset({
      blob: file,
      alt: file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '),
      slot,
    });
  }
  imgStatus(`Inserted ${files.length} image(s), see the Preview tab.`, 'good');
});

// ---------- accounts (full server mode) ----------
let serverMode = false;
let currentUser = null;
const knownServerIds = new Set();
let syncTimer = null;

async function detectServerMode() {
  try {
    const res = await fetch('/api/health', { headers: { Accept: 'application/json' } });
    if (!res.ok) return false;
    const j = await res.json().catch(() => null);
    return Boolean(j?.auth);
  } catch {
    return false;
  }
}

function renderAuthArea() {
  const area = $('#authArea');
  const userBox = $('#authUser');
  if (!area || !userBox) return;
  if (currentUser) {
    area.hidden = true;
    userBox.hidden = false;
    $('#authEmail').textContent = currentUser.email;
  } else {
    area.hidden = false;
    userBox.hidden = true;
  }
  syncAccountEntry();
}

// The sign-in gate: the app opens here and the workspace stays
// hidden until a session exists (full-server mode). Synced project
// data only ever loads after login, never before.
function lockGate() {
  document.body.classList.add('auth-locked');
  const gate = $('#authGate');
  if (gate) gate.hidden = false;
}
function unlockGate() {
  document.body.classList.remove('auth-locked');
  const gate = $('#authGate');
  if (gate && !gate.hidden) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gate.hidden = true;
    } else {
      gate.classList.add('gate-leaving');
      setTimeout(() => {
        gate.hidden = true;
        gate.classList.remove('gate-leaving');
      }, 210);
    }
  }
  requestAnimationFrame(updateMeasureReadout);
}
function setGateMode(mode) {
  setAuthMode(mode);
  $('#gateTabLogin')?.setAttribute('aria-pressed', String(mode === 'login'));
  $('#gateTabSignup')?.setAttribute('aria-pressed', String(mode === 'signup'));
  const nameField = $('#gateNameField');
  if (nameField) nameField.hidden = mode !== 'signup';
  const submit = $('#gateSubmit');
  if (submit) submit.textContent = mode === 'signup' ? 'Sign up' : 'Log in';
  const pw = $('#gatePassword');
  if (pw) {
    pw.autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
    if (mode === 'signup') pw.setAttribute('minlength', '10');
    else pw.removeAttribute('minlength');
  }
  const otherPw = pw?.id === 'authPassword' ? $('#gatePassword') : $('#authPassword');
  if (otherPw) {
    otherPw.autocomplete = pw ? pw.autocomplete : mode === 'signup' ? 'new-password' : 'current-password';
    if (mode === 'signup') otherPw.setAttribute('minlength', '10');
    else otherPw.removeAttribute('minlength');
  }
  const err = $('#gateError');
  if (err) err.textContent = '';
}
$('#gateTabLogin')?.addEventListener('click', () => setGateMode('login'));
$('#gateTabSignup')?.addEventListener('click', () => setGateMode('signup'));
$('#guestBtn')?.addEventListener('click', () => unlockGate());
$('#gateForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const errEl = $('#gateError');
  errEl.textContent = '';
  if (!serverMode) {
    errEl.textContent = 'Accounts need the full server, run start-full.bat, or continue as guest below.';
    return;
  }
  const body = {
    email: $('#gateEmail').value.trim(),
    password: $('#gatePassword').value,
  };
  if (authMode === 'signup') body.name = $('#gateName').value.trim();
  try {
    currentUser = await authenticate(authMode, body);
    unlockGate();
    renderAuthArea();
    await syncAfterLogin();
  } catch (err) {
    errEl.textContent = err.message;
  }
});

let authMode = 'login';
function setAuthMode(mode) {
  authMode = mode;
  $('#authTabLogin')?.setAttribute('aria-pressed', String(mode === 'login'));
  $('#authTabSignup')?.setAttribute('aria-pressed', String(mode === 'signup'));
  const nameField = $('#authNameField');
  if (nameField) nameField.hidden = mode !== 'signup';
  const submit = $('#authSubmitBtn');
  if (submit) submit.textContent = mode === 'signup' ? 'Sign up' : 'Log in';
  const pw = $('#authPassword');
  if (pw) {
    pw.autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
    if (mode === 'signup') pw.setAttribute('minlength', '10');
    else pw.removeAttribute('minlength');
  }
  const otherPw = pw?.id === 'authPassword' ? $('#gatePassword') : $('#authPassword');
  if (otherPw) {
    otherPw.autocomplete = pw ? pw.autocomplete : mode === 'signup' ? 'new-password' : 'current-password';
    if (mode === 'signup') otherPw.setAttribute('minlength', '10');
    else otherPw.removeAttribute('minlength');
  }
  const err = $('#authError');
  if (err) err.textContent = '';
}

function openAuth(mode = 'login') {
  if (serverMode && !currentUser) {
    setGateMode(mode);
    lockGate();
    return;
  }
  setAuthMode(mode);
  const note = $('#authModeNote');
  if (note) note.hidden = serverMode;
  const dlg = $('#authDialog');
  if (dlg && !dlg.open) dlg.showModal();
  $('#authEmailInput')?.focus();
}
$('#loginBtn')?.addEventListener('click', () => openAuth('login'));
$('#signupBtn')?.addEventListener('click', () => openAuth('signup'));
$('#authTabLogin')?.addEventListener('click', () => setAuthMode('login'));
$('#authTabSignup')?.addEventListener('click', () => setAuthMode('signup'));
$('#closeAuthBtn')?.addEventListener('click', () => $('#authDialog')?.close());
$('#logoutBtn')?.addEventListener('click', async () => {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // already signed out server-side, the UI updates regardless
  }
  currentUser = null;
  renderAuthArea();
  lockGate();
});

function csrfTokenValue() {
  const m = /(?:^|;\s*)sf_csrf=([^;]+)/.exec(document.cookie);
  return m ? decodeURIComponent(m[1]) : '';
}

/** Same-origin API call with credentials and the CSRF header attached. */
async function apiFetch(path, opts = {}) {
  const headers = new Headers(opts.headers || {});
  const method = (opts.method || 'GET').toUpperCase();
  const token = csrfTokenValue();
  if (token && method !== 'GET' && method !== 'HEAD') headers.set('X-CSRF-Token', token);
  return fetch(path, { ...opts, headers, credentials: opts.credentials || 'same-origin' });
}

async function authenticate(mode, body) {
  const res = await apiFetch(`/api/auth/${mode === 'signup' ? 'register' : 'login'}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || 'Something went wrong.');
  return j.user;
}

$('#authForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const errEl = $('#authError');
  errEl.textContent = '';
  if (!serverMode) {
    const note = $('#authModeNote');
    if (note) note.hidden = false;
    errEl.textContent = 'Accounts need the full server, see the note below.';
    return;
  }
  const body = {
    email: $('#authEmailInput').value.trim(),
    password: $('#authPassword').value,
  };
  if (authMode === 'signup') body.name = $('#authName').value.trim();
  try {
    currentUser = await authenticate(authMode, body);
    $('#authDialog')?.close();
    renderAuthArea();
    await syncAfterLogin();
  } catch (err) {
    errEl.textContent = err.message;
  }
});

async function syncAfterLogin() {
  try {
    const res = await apiFetch('/api/projects');
    if (!res.ok) return;
    const list = await res.json();
    if (Array.isArray(list) && list.length) {
      try {
        localStorage.setItem('siteforge-projects-backup-pre-login', localStorage.getItem(PROJECTS_KEY) || '');
      } catch {
        // backup is best-effort
      }
      store = { projects: list.map((r) => r.data), activeId: list[0].id };
      knownServerIds.clear();
      list.forEach((r) => knownServerIds.add(r.id));
      if (!activeProject()) store.activeId = store.projects[0]?.id;
    } else if (store.projects?.length) {
      for (const p of store.projects) {
        await apiFetch(`/api/projects/${encodeURIComponent(p.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: p.name, data: p }),
        });
        knownServerIds.add(p.id);
      }
      pushMsg(activeProject(), 'system', 'Account connected, your projects on this browser were uploaded to your server.', null);
    }
    saveProjects();
    applyBrief(activeProject().brief);
    renderAll();
  } catch {
    // offline or server gone, stay in local mode
  }
}

function queueServerSync() {
  if (!serverMode || !currentUser) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    try {
      for (const p of store.projects ?? []) {
        await apiFetch(`/api/projects/${encodeURIComponent(p.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: p.name, data: p }),
        });
        knownServerIds.add(p.id);
      }
    } catch {
      // retry on the next save
    }
  }, 800);
}

(async () => {
  serverMode = await detectServerMode();
  renderAuthArea();
  if (!serverMode) {
    // Static demo: no server to authenticate against, so the gate
    // offers an explicit guest pass into the local-only builder.
    const guest = $('#guestBtn');
    if (guest) guest.hidden = false;
    return;
  }
  try {
    const res = await apiFetch('/api/me');
    if (res.ok) {
      const j = await res.json();
      currentUser = j.user;
      unlockGate();
      renderAuthArea();
      await syncAfterLogin();
    }
    // No session: stay on the gate, the workspace is never shown
    // (and synced data never loads) before sign-in.
  } catch {
    // stay on the gate
  }
})();

// ---------- sessions & password ----------
async function loadSessions() {
  const list = $('#sessionsList');
  if (!list) return;
  list.replaceChildren();
  try {
    const res = await apiFetch('/api/auth/sessions');
    if (!res.ok) throw new Error('Could not load sessions.');
    const { sessions } = await res.json();
    if (!sessions.length) {
      const p = document.createElement('p');
      p.className = 'hint';
      p.textContent = 'No active sessions.';
      list.appendChild(p);
      return;
    }
    for (const s of sessions) {
      const row = document.createElement('div');
      row.className = 'version-row';
      const label = document.createElement('span');
      label.className = 'v-label';
      label.textContent = s.current ? 'This device (current session)' : `Session · ${new Date(s.createdAt).toLocaleString()}`;
      const meta = document.createElement('span');
      meta.className = 'v-meta';
      meta.textContent = `${s.ip ?? 'unknown IP'} · last seen ${new Date(s.lastSeenAt).toLocaleString()} · ${String(s.userAgent ?? '').slice(0, 48)}`;
      row.append(label, meta);
      if (!s.current) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-ghost btn-small';
        btn.textContent = 'Revoke';
        btn.addEventListener('click', async () => {
          await apiFetch(`/api/auth/sessions/${encodeURIComponent(s.id)}`, { method: 'DELETE' });
          await loadSessions();
        });
        row.appendChild(btn);
      }
      list.appendChild(row);
    }
  } catch (err) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = err.message;
    list.appendChild(p);
  }
}
$('#sessionsBtn')?.addEventListener('click', () => {
  $('#sessionsDialog')?.showModal();
  void loadSessions();
});
$('#closeSessionsBtn')?.addEventListener('click', () => $('#sessionsDialog')?.close());
$('#revokeOthersBtn')?.addEventListener('click', async () => {
  await apiFetch('/api/auth/sessions/revoke-others', { method: 'POST' });
  await loadSessions();
});
$('#changePasswordForm')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const statusEl = $('#cpStatus');
  statusEl.className = 'test-result';
  statusEl.textContent = 'Changing…';
  try {
    const res = await apiFetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        currentPassword: $('#cpCurrent').value,
        newPassword: $('#cpNew').value,
      }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || 'Could not change password.');
    statusEl.className = 'test-result good';
    statusEl.textContent = 'Password changed. Other sessions were revoked.';
    event.target.reset();
    await loadSessions();
  } catch (err) {
    statusEl.className = 'test-result bad';
    statusEl.textContent = err.message;
  }
});

// ---------- init ----------
applyBrief(activeProject().brief);
renderAll();
