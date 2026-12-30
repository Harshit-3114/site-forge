# Changelog

All notable changes to SiteForge. Format: [Keep a Changelog](https://keepachangelog.com/).

## [2.2.0] — 2026-12-30

### Added
- Sign-in/sign-up gate: the app now opens on the gate with the workspace hidden; synced data only loads after login, returning sessions skip it, logout re-locks. The static demo gate offers an explicit guest pass.
- Session controls: list sessions (device, IP, user agent, last seen), revoke individual sessions or all others, change password (revokes other sessions), idle (24h) + absolute (7d) expiry.
- Cookies framework (`server/cookies.mjs`): session + CSRF cookies with httpOnly/SameSite/Secure handling and optional `__Host-` prefixing; double-submit CSRF on every mutating API call plus Origin allowlist checks.
- Redis rate limiting (Upstash REST) with in-memory fallback, applied to auth endpoints and the API globally, with `X-RateLimit-*` headers.
- Login lockout with dummy-hash timing equalisation, common-password deny list, append-only audit log (`data/audit.log`), and an admin reset CLI (`server/reset-password.mjs`).
- Security headers (CSP/HSTS/nosniff/frame protection) on every full-server response, static and API alike.
- Custom agents (Planner, Designer, Developer, Security reviewer, Auditor) with settings toggles, prompt composition, an auditor-gated repair loop, and per-generation agent reporting in chat.
- Intelligence layer: weighted stack-confidence scoring in the advisor, WCAG contrast analysis for imported palettes, relevance-scored stock results.
- Public landing page (`landing.html`), architecture/security/user-flow docs, and this changelog.

### Changed
- Full-server auth now sets both session and CSRF cookies; all mutating client calls go through the CSRF-aware `apiFetch`.

## [2.1.0] — 2026-12-30

### Added
- User accounts for SiteForge itself (self-hosted full server): sign up/log in with scrypt-hashed passwords and httpOnly sessions, per-user project sync, `start-full.bat` launcher.
- Images: AI generation via BYOK (OpenAI/Gemini/OpenRouter), Openverse stock search, and user uploads — downscaled, embedded self-hosted, inserted into hero/gallery slots.

## [2.0.0] — 2026-12-30

### Added
- Chat-first builder: project sidebar, chat thread with starter prompts, BYOK providers (OpenAI, Anthropic, Gemini, Groq, OpenRouter, Ollama, custom), house-rules system prompt with anti-slop bans, audit + one-pass auto-repair.
- Full-stack generation: stack advisor (SQLite/PostgreSQL/MongoDB × Express/FastAPI) with generated backends (Argon2id auth, JWT cookies, parameterized queries, env-only secrets).
- Design DNA import, project/brochure import (ZIP/DOCX/PDF/Markdown), code editor with diagnostics, GitHub connect/push/history/restore/Pages publishing, local checkpoints, CI/CD + hosting-by-budget plans, GitHub skills, MCP connector tests.
- `start.bat` launcher.

## [1.0.0] — 2026-12-30

### Added
- Initial release: prompt-to-website template generator (4 industries × 4 token palettes), live preview, 26-check audit, security headers for generated sites, ZIP export, zero-dependency static app.
