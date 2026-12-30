# SiteForge

[![CI](https://github.com/Harshit-3114/site-forge/actions/workflows/ci.yml/badge.svg)](https://github.com/Harshit-3114/site-forge/actions/workflows/ci.yml)
[![Live demo](https://img.shields.io/badge/live%20demo-harshit--3114.github.io%2Fsite--forge-e0a92e)](https://harshit-3114.github.io/site-forge/)

**Prompt-to-website builder, secure by construction.** Describe a business — name, tagline, city, the kind of site — and get a complete, deployable static website in one ZIP: designed from a token system, hardened with real security headers, and graded by a built-in audit before you ever ship it.

Live builder: <https://harshit-3114.github.io/site-forge/>

Built the way production client sites should be built — the same workflow used for real agency work, codified as a tool:

| Step in the workflow | In SiteForge |
|---|---|
| Design system first (DESIGN.md before components) | 4 palette/type token sets; every generated page consumes tokens only |
| Security pass before launch | CSP + HSTS + nosniff + frame protection ship as `_headers` / `vercel.json`; honeypot form; no inline handlers; noopener enforced |
| Audit before "done" | 26-check audit (SEO / UX & accessibility / Security / Performance) with a live 0–100 score; generated sites score 100/100 by construction |
| Ship static, fast, cacheable | Zero third-party requests in generated sites: system fonts, external CSS/JS, no trackers |

## Run it

Local-first and dependency-free — your brief never leaves the browser.

```bash
npm run dev     # http://localhost:4173
npm test        # 17 tests over the generator, audit, security files and ZIP writer
```

Or just open the live demo above. Everything — generation, preview, audit, ZIP export — happens client-side. The brief persists to `localStorage`.

## How it works

1. **Brief** — business name, tagline, description, city, email, template (local business / agency / portfolio / SaaS), palette, sections.
2. **Generate** — deterministic templates (seeded, so "Shuffle copy" varies testimonials/order) produce 8 files: `index.html`, `styles.css` (the token layer + components), `script.js`, `_headers`, `vercel.json`, `sitemap.xml`, `robots.txt`, and a launch-checklist `README.md`.
3. **Preview** — the generated CSS/JS are inlined into a sandboxed iframe, desktop/tablet/mobile widths.
4. **Audit** — the same check families as the [web-auditor](https://github.com/Harshit-3114/web-auditor) CLI, run on the file map: metadata, heading outline, labels, landmarks, CSP/HSTS/honeypot headers, external-resource and render-blocking checks. Failures cost points by severity.
5. **Export** — a real `.zip` (hand-rolled stored-entry writer, no dependencies) ready to drop on Netlify, Vercel, or any static host.

Every generated site also ships a launch checklist: replace `example.com`, wire the contact form to your endpoint (the honeypot stays), swap gallery tiles for real photos with width/height attributes.

## What it deliberately is NOT

- **Not an LLM agent (yet).** v1 is a deterministic template generator — same brief, same bytes, every time. That is what makes the audit score trustworthy. An AI copy/intent layer is the planned v2.
- **Not a host.** Export a ZIP and deploy anywhere static; SiteForge never sees your site or your visitors.
- **Not a page-builder canvas.** Editing is code-level (Code tab) plus brief-level controls. Drag-and-drop blocks are on the roadmap.

## Roadmap

- AI-generated copy from a one-line prompt (bring-your-own-key, local Ollama supported)
- In-browser code editing with live re-audit on every keystroke
- Multi-page sites (about/services/contact routes + sitemap expansion)
- One-click deploy buttons (Netlify Drop / Vercel) with the headers already attached
- Screenshot-verified visual regression per palette

## Files

```
index.html          Builder shell (brief rail + preview/code/audit stage)
styles.css          Builder UI design system
src/tokens.js       Palette & type token sets (DESIGN.md, codified)
src/templates.js    Site generator: industries, sections, CSS, JS, file map
src/security.js     CSP + header sets for Netlify (_headers) and Vercel
src/audit.js        26-check site audit over the file map
src/zip.js          Dependency-free stored-ZIP writer (CRC32)
src/app.js          Builder UI wiring, persistence, export
server.mjs          Zero-dependency local dev server
test/engine.test.mjs  Generator/audit/security/zip tests (no network)
```

## License

MIT — see [LICENSE](LICENSE).
