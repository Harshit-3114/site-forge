# SiteForge

[![CI](https://github.com/Harshit-3114/site-forge/actions/workflows/ci.yml/badge.svg)](https://github.com/Harshit-3114/site-forge/actions/workflows/ci.yml)
[![Live demo](https://img.shields.io/badge/live%20demo-harshit--3114.github.io%2Fsite--forge-e0a92e)](https://harshit-3114.github.io/site-forge/)

**Chat-to-website builder, secure by construction.** Describe the site in a chat window — with your own AI key — and get a complete, deployable static website: designed from a token system, hardened with real security headers, graded by a built-in audit, versioned on GitHub, and exported in one ZIP.

Live builder: <https://harshit-3114.github.io/site-forge/>

The workflow of a production client build, codified as a tool:

| Step in the workflow | In SiteForge |
|---|---|
| Design system first (DESIGN.md before components) | 4 palette/type token sets; every generated page consumes tokens only |
| AI writes code under house rules | The system prompt your provider receives carries the design, anti-slop, accessibility, security and SEO rules (impeccable, design-taste, emil-design-eng, frontend-ui-engineering, security-and-hardening — distilled, and visible in AI settings) |
| Security pass before launch | CSP + HSTS + nosniff + frame protection ship as `_headers` / `vercel.json` — enforced by the builder, overwritten even if a model tries to weaken them |
| Audit before "done" | 26-check audit (SEO / UX & accessibility / Security / Performance), live 0–100 score; failing results go back to the model once for an auto-fix pass |
| Version control | Local checkpoints on every generation/edit/restore, plus real GitHub history: connect, push, browse commits, restore any version, publish with Pages |

## Run it

Local-first and dependency-free. Your briefs, projects, chats and keys live in `localStorage` — SiteForge has no server.

```bash
npm run dev     # http://localhost:4173
npm test        # 44 tests: generator, audit, AI adapters, GitHub client, ZIP writer
```

## How it works

1. **Chat** — describe a site or ask for a change ("make the hero darker", "add pricing"). With an AI key added, your provider writes the code under contract: full files as JSON, allowed paths only. Without a key, chat falls back to the deterministic template brief in the sidebar — same design/security/audit guarantees, no AI involved.
2. **Guardrails** — whatever the model returns is path-validated, merged over safe defaults, and stamped with canonical security headers. Then the audit runs; failures cost points and are sent back to the model once for repair. The model writes design and content; it does not get custody of security or quality.
3. **Preview / Code / Audit / History** — live preview at desktop/tablet/mobile widths; a real code editor (Edit → Save → re-audit); the full audit report; local checkpoints with one-click restore.
4. **GitHub** — connect with a personal access token (fine-grained: Metadata Read + Contents Read & write). Push creates the repo if needed and commits every file; the History tab lists real commits with per-commit restore; **Publish via Pages** enables GitHub Pages and gives you the live URL.
5. **Export** — a real `.zip` (hand-rolled stored-entry writer, no dependencies) ready to drop on Netlify, Vercel, or any static host.

Every generated site ships a launch checklist: replace `example.com`, wire the contact form to your endpoint (the honeypot stays), swap gallery tiles for real photos with width/height attributes.

## Bring your own key

| Provider | Endpoint | Key needed |
|---|---|---|
| OpenAI | `api.openai.com/v1` | yes |
| Anthropic (Claude) | `api.anthropic.com/v1` | yes (direct-browser-access header) |
| Google Gemini | `generativelanguage.googleapis.com/v1beta` | yes |
| Groq | `api.groq.com/openai/v1` | yes |
| OpenRouter | `openrouter.ai/api/v1` | yes |
| Ollama (local) | `localhost:11434/v1` | no — run `OLLAMA_ORIGINS="*" ollama serve` |
| Custom | any OpenAI-compatible base URL you paste | optional |

Keys are stored only in your browser and sent only to the provider you choose. Some providers block browser-origin calls (CORS) — the app says so plainly when that happens instead of failing silently.

## What it deliberately is NOT

- **Not a host.** SiteForge generates and pushes files; GitHub Pages (or a ZIP host of your choice) serves them.
- **Not an unconstrained agent.** The model works inside a contract — allowed files, house rules, forced headers, audited output. That constraint is the product.
- **Not OAuth.** "Connect GitHub" uses your own PAT because a static site cannot hide an OAuth client secret. True sign-in-with-GitHub needs a tiny serverless worker — on the roadmap, not faked.

## Roadmap

- AI copy suggestions from a photo or a one-line business description (no key needed to try templates)
- True "Sign in with GitHub" via a small OAuth worker
- Single-commit pushes via the Git Data API (today: one commit per file through the Contents API)
- Multi-page sites (about/services/contact routes + expanded sitemap)
- Screenshot-verified visual checks per palette

## Files

```
index.html            Builder shell: sidebar projects, chat, preview/code/audit/history stage, settings + GitHub dialogs
styles.css            Builder UI design system
src/tokens.js         Palette & type token sets (DESIGN.md, codified)
src/templates.js      Template generator: industries, sections, CSS, JS, file map
src/instructions.js   House-rules system prompt + skills it distils (sent to your provider)
src/providers.js      BYOK adapters: OpenAI / Anthropic / Gemini / Groq / OpenRouter / Ollama / custom
src/llm.js            Model-reply parsing, file validation, guarded merge
src/security.js       CSP + header sets for Netlify (_headers) and Vercel
src/audit.js          26-check site audit over the file map
src/versions.js       Local checkpoint snapshots (capped history)
src/github.js         GitHub API: connect, create repo, push, commits, restore, Pages
src/zip.js            Dependency-free stored-ZIP writer (CRC32)
src/app.js            UI wiring: projects, chat, repair loop, editor, GitHub, export
server.mjs            Zero-dependency local dev server
test/                 44 tests over all of the above (mocked providers/APIs, no network)
```

## License

MIT — see [LICENSE](LICENSE).
