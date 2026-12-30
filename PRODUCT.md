# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

SiteForge serves four confirmed audiences doing the same job — getting a real website live without hand-writing boilerplate:

- **Developers and freelancers** building client and business sites quickly, with security and hosting handled for them.
- **Non-technical business owners** who describe their shop or service in chat and launch without writing code.
- **Students and portfolio builders** who need a credible public site fast.
- **Agencies** producing many client sites from one pipeline, with accounts and project sync.

## Product Purpose

Let anyone describe a website — in chat, from a template brief, from an imported brochure, or from a site they admire — and receive a complete, deployable website: designed from a token system, hardened by construction, graded by an audit, and versioned on GitHub. For sites that need state, it also judges and generates the backend and database, and plans hosting by budget. Success for the next launch is a **public launch/showcase**: a demo people can actually use end-to-end (sign up, build, export or host) with public pages ready to share.

## Positioning

Four mechanisms combine into one position no neighboring builder can truthfully copy:

1. **Security and audit are enforced by the builder**, not requested from the model — canonical CSP/headers overwrite model output, every result is graded (26-check audit, 100/100 by construction), and failures loop back for repair.
2. **BYOK privacy, no lock-in** — the user's own AI keys, stored only in their browser and sent only to the provider they choose; local-first with an optional self-hosted accounts server.
3. **Judged full-stack generation** — backend runtime, database and hosting are chosen from the brief and budget with stated reasons and confidence, not just pages.
4. **Design-token discipline** — a DESIGN.md-first process codified: palette, type, spacing and radius decided once as tokens; every generated page consumes tokens only.

## Operating Context

- The builder runs in the browser (static demo on GitHub Pages) or self-hosted via the zero-dependency full server (`start-full.bat`), which adds accounts and project sync.
- Generation inputs: chat prompts, template briefs, imported documents/ZIP sites, pasted poor-man's briefs (brochures), and design-DNA imports from liked websites.
- Outputs deploy anywhere static or small-backend friendly: GitHub Pages, Netlify, Vercel, Fly.io, Render, or a small VPS — chosen by the hosting advisor against a stated budget.
- Users evaluate results in the live preview, the code editor with compiler diagnostics, the audit pane, and version history before exporting or publishing.

## Capabilities and Constraints

- Generation: chat (BYOK providers incl. local Ollama), deterministic templates (4 industries × token palettes), import (ZIP/DOCX/PDF/Markdown/code), design-DNA palette extraction.
- Full-stack: stack advisor (Static/SQLite/PostgreSQL/MongoDB × Express/FastAPI) with reasons and confidence; generated backends use Argon2id hashing, httpOnly-cookie sessions, parameterized queries, env-only secrets.
- Media: AI image generation via the user's key (OpenAI/Gemini/OpenRouter), Openverse stock search, and user uploads — always embedded self-hosted with alt text and dimensions.
- Platform: GitHub connect/push/history/restore and Pages publishing via a user PAT; local checkpoints; ZIP export; GitHub Actions deploy workflows generated per hosting plan.
- Extensions: GitHub skills appended to the AI system prompt; MCP connector registry with handshake tests (full tool execution requires a server-side bridge — not vendored).
- Constraints: static demo has no server (accounts require self-hosting); browser-direct provider calls depend on provider CORS; generated backends need real secrets/database provisioning by the user (runbook provided); no email verification/password reset by email in the zero-dependency server (admin CLI exists).

## Brand Commitments

- Name: SiteForge. Voice: direct, technical, no hype — copy states mechanisms and trade-offs honestly, including limitations.
- Identity assets: star mark, zinc-black surfaces, single restrained amber accent reserved for brand, focus and active indicators.
- Binding references for quality: senior dev-tool interfaces (Linear/Vercel register) — flat, hairline borders, dense-but-calm hierarchy, one accent used sparingly.

## Evidence on Hand

- Working public demo: https://harshit-3114.github.io/site-forge/ (builder + landing page), GitHub repo Harshit-3114/site-forge with CI.
- 116 automated tests (generator, audit, provider/GitHub adapters with mocks, backend code generation with syntax checks, auth server integration) — run via `npm test`.
- Persona fixtures in `test/hardening.test.mjs` and flow definitions in `docs/USER-FLOWS.md`; architecture and threat model in `docs/ARCHITECTURE.md` and `docs/SECURITY.md`.
- No invented testimonials, pricing, or metrics: claims in marketing copy must trace to the above or be labelled illustrative.

## Product Principles

1. **Show value before asking for anything** — the demo opens on a gate only to protect synced data; generated sites never wall their content behind builder-side auth.
2. **The builder keeps custody of quality** — models write code; the platform enforces headers, validates files, and audits every result.
3. **Judge, don't guess silently** — stack, database and hosting choices state their reasons and confidence, and the user can override.
4. **Local-first, portable always** — everything exports (ZIP/GitHub); no lock-in to SiteForge hosting, because there is none.
5. **Honest limits in the interface** — unsupported providers, CORS blocks, and self-host requirements are stated plainly where they occur.

## Accessibility & Inclusion

- WCAG-minded baseline enforced by the built-in audit: labelled inputs, heading order, landmarks, skip link, focus-visible rings, contrast checks on imported palettes, reduced-motion support. Target WCAG 2.2 AA for the builder UI and generated sites.
