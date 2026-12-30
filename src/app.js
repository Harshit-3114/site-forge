// SiteForge builder UI.
//
// Reads the brief form, regenerates the whole site on every change,
// and renders three views of the result: live preview (the generated
// CSS/JS inlined into an iframe), the file tree with source, and the
// audit report. The brief persists to localStorage — nothing leaves
// the browser.
import { buildSite, inlineForPreview } from './templates.js';
import { PALETTES } from './tokens.js';
import { auditSite } from './audit.js';
import { createZip } from './zip.js';

const $ = (selector) => document.querySelector(selector);
const form = $('#brief-form');
const previewFrame = $('#preview');
const deviceFrame = $('#deviceFrame');
const scorePill = $('#scorePill');
const fileTree = $('#fileTree');
const codeView = $('#codeView');
const codeName = $('#codeName');
const copyBtn = $('#copyBtn');

const STORAGE_KEY = 'siteforge-brief-v1';

let seed = 1;
let currentFiles = null;
let currentFile = 'index.html';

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

// ---------- presets ----------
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

function applyBrief(brief) {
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
  if (Number.isInteger(brief.seed)) seed = brief.seed;
}

function readBrief() {
  const get = (id) => document.getElementById(id)?.value ?? '';
  const palette = form.querySelector('input[name="palette"]:checked')?.value ?? 'industrial';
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
    paletteId: palette,
    sections,
    seed,
  };
}

// ---------- rendering ----------
function gradeFor(score) {
  return score >= 85 ? 'good' : score >= 65 ? 'warn' : 'bad';
}

function renderScore(score) {
  scorePill.textContent = `Audit ${score}/100`;
  scorePill.dataset.grade = gradeFor(score);
}

function renderFiles() {
  fileTree.replaceChildren();
  for (const name of Object.keys(currentFiles)) {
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
  codeName.textContent = currentFile;
  codeView.textContent = currentFiles[currentFile] ?? '';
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

function regenerate() {
  const brief = readBrief();
  currentFiles = buildSite(brief);
  if (!currentFiles[currentFile]) currentFile = 'index.html';

  previewFrame.srcdoc = inlineForPreview(currentFiles);

  const audit = auditSite(currentFiles);
  renderScore(audit.score);
  renderFiles();
  renderCode();
  renderAudit(audit);

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(brief));
  } catch {
    // storage unavailable (private mode) — generation still works
  }
}

// ---------- events ----------
let debounce = null;
form.addEventListener('input', () => {
  clearTimeout(debounce);
  debounce = setTimeout(regenerate, 250);
});
form.addEventListener('submit', (event) => event.preventDefault());

document.querySelectorAll('[data-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = PRESETS[btn.dataset.preset];
    if (preset) {
      seed = 1;
      applyBrief(preset);
      regenerate();
    }
  });
});

$('#shuffleBtn').addEventListener('click', () => {
  seed += 1;
  regenerate();
});

$('#exportBtn').addEventListener('click', () => {
  const bytes = createZip(currentFiles);
  const blob = new Blob([bytes], { type: 'application/zip' });
  const name = (readBrief().businessName || 'website')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'website';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}-website.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

copyBtn.addEventListener('click', async () => {
  const text = currentFiles[currentFile] ?? '';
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

// view tabs
const viewButtons = [...document.querySelectorAll('[data-view]')];
function setView(view) {
  for (const btn of viewButtons) btn.setAttribute('aria-pressed', String(btn.dataset.view === view));
  for (const pane of ['preview', 'code', 'audit']) {
    document.getElementById(`pane-${pane}`).hidden = pane !== view;
  }
  document.getElementById('deviceSeg').style.visibility = view === 'preview' ? 'visible' : 'hidden';
}
viewButtons.forEach((btn) => btn.addEventListener('click', () => setView(btn.dataset.view)));

// device toggle
const deviceButtons = [...document.querySelectorAll('[data-device]')];
deviceButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    for (const b of deviceButtons) b.setAttribute('aria-pressed', String(b === btn));
    deviceFrame.className = `device-frame device-${btn.dataset.device}`;
  });
});

// ---------- init ----------
try {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
  if (saved) applyBrief(saved);
} catch {
  // corrupted storage — fall back to the HTML defaults
}
regenerate();
