# SiteForge

[![CI](https://github.com/Harshit-3114/site-forge/actions/workflows/ci.yml/badge.svg)](https://github.com/Harshit-3114/site-forge/actions/workflows/ci.yml)
[![Live demo](https://img.shields.io/badge/live%20demo-harshit--3114.github.io%2Fsite--forge-e0a92e)](https://harshit-3114.github.io/site-forge/)

**Chat-to-website builder, secure by construction.** Describe the site in a chat window — with your own AI key — and get a complete, deployable static website: designed from a token system, hardened with real security headers, graded by a built-in audit, versioned on GitHub, and exported in one ZIP.

Live builder: <https://harshit-3114.github.io/site-forge/> · Public page: [`landing.html`](landing.html) · Docs: [Architecture](docs/ARCHITECTURE.md) · [Security model](docs/SECURITY.md) · [User flows & personas](docs/USER-FLOWS.md) · [Changelog](CHANGELOG.md)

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
npm test        # 116 tests: generator, audit, AI adapters, GitHub client, backends, importer, hosting, skills, MCP, images, accounts + hardening
```

Windows: double-click **`start.bat`** — it checks for Node, opens the builder in your browser, and starts the dev server.

## How it works

1. **Chat** — describe a site or ask for a change ("make the hero darker", "add pricing"). With an AI key added, your provider writes the code under contract: full files as JSON, allowed paths only. Without a key, chat falls back to the deterministic template brief in the sidebar — same design/security/audit guarantees, no AI involved.
2. **Guardrails** — whatever the model returns is path-validated, merged over safe defaults, and stamped with canonical security headers. Then the audit runs; failures cost points and are sent back to the model once for repair. The model writes design and content; it does not get custody of security or quality.
3. **Preview / Code / Audit / History** — live preview at desktop/tablet/mobile widths; a real code editor (Edit → Save → re-audit); the full audit report; local checkpoints with one-click restore.
4. **GitHub** — connect with a personal access token (fine-grained: Metadata Read + Contents Read & write). Push creates the repo if needed and commits every file; the History tab lists real commits with per-commit restore; **Publish via Pages** enables GitHub Pages and gives you the live URL.
5. **Export** — a real `.zip` (hand-rolled stored-entry writer, no dependencies) ready to drop on Netlify, Vercel, or any static host.

Every generated site ships a launch checklist: replace `example.com`, wire the contact form to your endpoint (the honeypot stays), swap gallery tiles for real photos with width/height attributes.

## Full-stack sites (optional backend + database)

Some sites need more than pages — accounts, bookings, orders, posts. SiteForge **judges** this (`src/stackAdvisor.js`): from your chat words or the explicit "Site data needs" choice it picks a backend and database, explains why, and generates the server beside the frontend:

| Judged need | Backend | Database | Why |
|---|---|---|---|
| Pages only | — | — | Static is fastest and safest when nothing needs storing |
| Bookings / messages | Express | SQLite | Single-node, low-write, zero-config — one file, no DB server |
| Accounts / shop / orders | Express | PostgreSQL | Multi-user, transactional integrity, safe concurrent writes |
| Blog / CMS content | Express | MongoDB | Document-shaped, variable fields |
| AI / data-heavy briefs | FastAPI | PostgreSQL / SQLite | Pairs with the Python data ecosystem |

Every generated backend ships the hardening, not as advice but as code: **Argon2id password hashing** (never plaintext or fast hashes), JWT sessions in **httpOnly cookies**, **parameterized queries only**, secrets from environment variables **server-side only** (`server/.env` is gitignored; only `.env.example` placeholders are generated), rate-limited auth endpoints, generic login errors, CORS allowlist, capped JSON bodies, and a schema/init script (`npm run db:init`). The AI-path guardrails apply equally: if a model returns only frontend files for a backend-grade brief, the builder adds the template backend automatically.

Setup for a generated site is in its `server/README.md`: install deps, copy `.env.example` to `.env`, set `JWT_SECRET` (`openssl rand -hex 32`) and the database URL, init, start.

## Import, design DNA, editor and extensions

- **Design DNA** — paste a link (best-effort) or page source from a site you like: typography and colours are extracted into a palette that becomes a first-class choice in the swatches, applied to the next generation. (Browser CORS blocks many direct fetches; the paste-source path always works.)
- **Import existing projects** — drop in a ZIP of a site, loose HTML/CSS/JS, a Markdown brief, or a Word/PDF brochure (`.docx` and text PDFs are parsed in-browser). Business name, tagline, description, email and city are extracted into the brief; code files are kept and hardened; DNA is applied when colours are found; the stack is judged from the content.
- **Editor with compiler checks** — Edit any file with live diagnostics: JS parse errors, CSS brace balance, JSON positions, HTML tag matching, all with line numbers. Saving broken code is blocked with the reason shown. Create and delete files from the tree (secrets files like `.env` are refused).
- **CI/CD + hosting by budget** — History tab: pick a monthly budget and traffic, get service recommendations (Cloudflare Pages, Fly.io, Render, Neon…), a generated `.github/workflows/deploy.yml`, and a `HOSTING.md` runbook with secrets checklist and launch steps.
- **Skills from GitHub** — paste a repo or `SKILL.md` URL in AI settings; its instructions join the system prompt for every generation. Managed locally, removable anytime.
- **MCP connectors** — register MCP endpoints and Test them (initialize handshake + tools/list) from the browser. Full tool execution needs a server-side bridge (many MCP servers block browser CORS) — the registry and diagnostics are honest about reachability instead of pretending.

## Images (AI, stock, or yours)

The Images tab puts real pictures into the hero and gallery slots, three ways — every insert is downscaled, self-hosted as an `assets/` file, and given alt text + dimensions, so the audit stays at 100 and the CSP never needs hotlinking:

- **AI generate (BYOK)** — uses your own provider key: OpenAI image models, Gemini image generation, or OpenRouter image models. Type a prompt, pick a slot, generate.
- **Stock photos** — keyless Creative-Commons search via Openverse. Picks are downloaded and embedded locally with creator/licence credit kept (hotlink fallback only if the download is blocked, and the UI says so).
- **Upload yours** — your photos, downscaled in-browser. Multiple files fill Gallery 1–3 in order.

## Accounts (self-hosted full server)

SiteForge itself has optional user accounts with sign-up/log-in, syncing your projects to your own server:

```bash
start-full.bat          # Windows: serves the builder + accounts on http://localhost:4173
npm run start:full      # same, any platform (zero dependencies — Node stdlib only)
```

The full server (`server/app-server.mjs`) serves the builder and an auth API from one process: **scrypt-hashed passwords** (per-user salt, timing-safe verify), opaque session tokens in **httpOnly cookies** (hashed at rest, 7-day expiry), rate-limited auth endpoints, generic login errors, and per-user project storage (`data/store.json` — back it up; it's gitignored). The app **opens on the sign-in/sign-up gate** — the workspace (and any synced project data) stays hidden until you are signed in, and returning sessions skip the gate automatically. Once in, projects sync to the server on every save; log in on another browser and they come back. Logging out returns you to the gate. On the static GitHub Pages demo there is no server to authenticate against, so the gate offers an explicit guest pass into the local-only builder and explains self-hosting instead of pretending accounts work there.

Generated websites get the same treatment when the stack judgement (or the "Site data needs" choice) includes accounts: login/sign-up forms wired to a generated backend with Argon2id hashing and httpOnly-cookie sessions — ready for the user to deploy with the hosting plan above.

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
src/stackAdvisor.js   Judges backend + database from the brief, with reasons
src/backend.js        Generated Express/FastAPI servers: Argon2id auth, JWT cookies, parameterized data layer
src/styleExtract.js   Design DNA: colours + typography from a URL or pasted source
src/briefExtract.js   Business brief extraction from documents and pages
src/importer.js       ZIP/DOCX/PDF/document import (in-browser parsing)
src/validate.js       Compiler diagnostics: JS/CSS/JSON/HTML syntax with line numbers
src/hosting.js        Budget-based hosting advice + deploy workflow + HOSTING.md runbook
src/skills.js         GitHub SKILL.md fetching/parsing for prompt extension
src/mcp.js            MCP connector handshake test (initialize + tools/list)
src/images.js         AI image generation (BYOK), Openverse stock search, slot insertion
src/zip.js            Dependency-free stored-ZIP writer (CRC32)
start.bat             Windows launcher (checks Node, opens the builder)
start-full.bat        Windows launcher for the accounts server
server/app-server.mjs Zero-dependency full server: static app + scrypt auth + project sync
server/cookies.mjs    Cookie framework (session + CSRF double-submit)
server/rateLimit.mjs  Rate limiter: Redis (Upstash REST) with in-memory fallback
src/agents.js         Custom agent team (Planner/Designer/Developer/Security/Auditor)
landing.html          Public marketing page
docs/                 Architecture, security model, user flows & personas
src/app.js            UI wiring: projects, chat, repair loop, editor, GitHub, export
server.mjs            Zero-dependency local dev server
test/                 44 tests over all of the above (mocked providers/APIs, no network)
```

## License

MIT — see [LICENSE](LICENSE).
