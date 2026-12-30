# Security model

SiteForge itself (builder + optional full server) and the sites it generates are both security-sensitive. This document is the threat model, the controls implemented, and — honestly — what is **not** covered.

## Assets

| Asset | Where it lives | Impact if compromised |
|---|---|---|
| User passwords | Hashed (never plaintext) in the full server's `data/store.json` | Account takeover on that server |
| Session tokens | httpOnly cookie in browser; SHA-256 hash at rest on server | Account takeover until revoked/expired |
| LLM API keys (BYOK) | Browser localStorage only | Provider billing abuse against the user |
| GitHub PAT | Browser localStorage only | Repo write access as the user |
| Synced project data | Full server `data/store.json`; generated sites' databases | Data leak / tampering |
| Generated-site secrets | User's own server `.env` | Full compromise of that site's backend |

## Threats & controls (implemented)

| Threat | Control |
|---|---|
| Credential stuffing / brute force | Rate limiting (Redis via Upstash REST when configured, in-memory otherwise): 20 auth attempts / 15 min / IP; per-account lockout after 10 failures (15 min); scrypt verify against a dummy hash for unknown users blunts timing enumeration |
| Weak passwords | Minimum 10 chars, max 128, common-password deny list, must not contain the email local-part |
| Password storage breach | scrypt (N=16384, r=8, p=1, per-user salt) — plaintext never stored or logged |
| Session hijacking (XSS cookie theft) | `sf_session` is httpOnly; tokens are opaque, hashed at rest, single-purpose, 7-day absolute + 24h idle expiry; per-session revoke + revoke-all-others |
| CSRF | Double-submit `sf_csrf` token required on every mutating API call (compared constant-time-ish), plus Origin-vs-Host allowlist check as defence in depth |
| Clickjacking / sniffing / downgrade | `X-Frame-Options: DENY`, CSP `frame-ancestors 'none'`, `nosniff`, HSTS, `Referrer-Policy`, `Permissions-Policy` on every response (static + API) |
| XSS in generated sites | Builder forces canonical headers; generated code rules ban inline handlers and `javascript:` URLs; the auditor fails such output; model-supplied `_headers`/`vercel.json` are overwritten unconditionally |
| SQL injection (generated backends) | Parameterized queries only — enforced by prompt rules, templates, and audit checks on generated output |
| Secrets in client bundles | Generated `.env.example` placeholders only; real `.env` generated never; root `.gitignore` covers `data/`; the builder UI never embeds keys |
| Rate-limit bypass via multi-instance | Redis-backed limiter when `UPSTASH_REDIS_REST_URL/TOKEN` are set; in-memory fallback is per-process (documented limitation below) |
| Auditability | Append-only `data/audit.log` for auth events (register/login/lockout/logout/password change/session revoke/rate-limit) — no passwords, tokens or keys logged |

## Cookies framework (`server/cookies.mjs`)

- `sf_session`: httpOnly, `SameSite=Lax`, `Path=/`, `Max-Age` 7 days, `Secure` in production/HTTPS; optional `__Host-` prefix (`COOKIE_HOST_PREFIX=1`, secure contexts only).
- `sf_csrf`: readable same-origin cookie echoed as `X-CSRF-Token` (double-submit pattern); rotated on every login/register.

## Known limitations (residual risks)

- **No email verification or email-based password reset** in the zero-dependency server (no mailer). Recovery is the admin CLI: `node server/reset-password.mjs <email> <new-password>` (trusted local access). Deployments needing email flows should put a mail-capable auth service in front.
- **JSON-file store** (`data/store.json`) suits single-instance self-hosting, not horizontal scale. Writes are atomic (tmp + rename); back the file (and `audit.log`) up. For scale, swap the store layer for PostgreSQL.
- **In-memory rate limiting** is per-process when Redis is not configured; on multi-instance deployments, configure Upstash Redis or the limits multiply by instance count.
- **BYOK keys in localStorage** are readable by any XSS on the builder origin. The builder ships a strict CSP in full-server mode; on static hosting, treat the builder origin accordingly (it is the app's own code — no third-party scripts are loaded).
- **GitHub push uses the Contents API** (one commit per file) with a user PAT scoped by the user — scope tokens narrowly (fine-grained: Metadata Read + Contents Read&Write, selected repos).
- **MCP connectors** are handshake-tested from the browser; full tool execution requires a server-side bridge (CORS + session handling) and is not claimed as vendored functionality.
- **"Bulletproof" does not exist.** This is defence-in-depth with documented trade-offs, tested by an integration suite (auth flow, CSRF, lockout, sessions, headers) plus unit tests for the limiter/cookie/agent logic. Review `docs/ARCHITECTURE.md` before deploying anywhere sensitive.

## Reporting

Open a private GitHub Security Advisory on the repository, or a regular issue if it is not sensitive. Please do not include real credentials in reports. The full server's default bind has no TLS termination — put it behind HTTPS (reverse proxy or platform TLS) in production so `Secure` cookies and HSTS actually apply end-to-end.
