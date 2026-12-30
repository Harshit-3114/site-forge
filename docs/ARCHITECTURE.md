# SiteForge architecture

System, pipeline, session and deployment views. Diagrams are Mermaid (rendered by GitHub).

## System context

```mermaid
flowchart LR
  User["User (browser)"] --> Builder["SiteForge builder<br/>(static app)"]
  Builder -->|BYOK chat + images| Provider["LLM provider<br/>OpenAI · Anthropic · Gemini · Groq · OpenRouter · Ollama"]
  Builder -->|stock search| Openverse["Openverse API"]
  Builder -->|connect · push · history| GitHub["GitHub API"]
  Builder -->|generated backend answers| SiteAPI["Generated site's own API<br/>(Express/FastAPI, deployed by user)"]
  FullServer["Full server (optional)<br/>accounts + sessions + sync"] -->|serves| Builder
  Builder -->|export ZIP / Pages| Hosts["Netlify · Vercel · Fly.io · GitHub Pages"]
```

Key boundary: **SiteForge has no server in static mode.** Credentials (LLM keys, GitHub PAT) live in the browser's localStorage and are sent only to the provider the user chose. The optional full server (`server/app-server.mjs`) is the user's own deployment.

## Generation pipeline (agents)

```mermaid
sequenceDiagram
  participant U as User chat
  participant P as Planner agent
  participant D as Designer + Developer agents
  participant S as Security reviewer agent
  participant A as Auditor (deterministic)
  participant B as Builder (merge + headers)

  U->>P: brief / message
  P->>P: judge stack (advisor) + plan sections
  P->>D: plan + house rules (system prompt)
  D->>S: candidate files (JSON contract)
  S->>S: rule checks (handlers, secrets, honeypot, queries)
  S->>A: files
  A->>A: auditSite + validateProject (100-pt score)
  alt score < 100 and auditor enabled
    A->>D: findings (one repair pass)
    D->>A: changed files
  end
  A->>B: merged files (canonical security headers forced)
  B->>U: preview + summary + agent report
```

Agents are defined in `src/agents.js`. Text agents compose the system prompt (`src/instructions.js`); the Auditor is code (`src/audit.js`, `src/validate.js`) and also gates the repair loop. All toggles live in AI settings.

## Auth & session flow (full server)

```mermaid
sequenceDiagram
  participant C as Browser client
  participant S as Full server
  participant R as Rate limiter (Redis/memory)
  participant DB as store.json

  C->>S: POST /api/auth/register (email, password)
  S->>R: auth:<ip> 20/15min
  S->>S: policy check (length, common-password deny list)
  S->>DB: scrypt hash + user record
  S-->>C: 201 + sf_session (httpOnly) + sf_csrf cookies
  C->>S: GET /api/projects (cookie)
  S-->>C: sync payload
  C->>S: PUT /api/projects/:id + X-CSRF-Token header
  S->>S: Origin check → CSRF double-submit check
  S->>DB: upsert project
  Note over C,S: login failures: dummy-hash verify, lockout after 10 (15 min), generic 401
```

## Deployment topologies

```mermaid
flowchart TB
  subgraph Static["Static (default demo)"]
    Pages["GitHub Pages<br/>builder + landing"]
    Local["localStorage projects<br/>BYOK keys"]
    Pages --- Local
  end
  subgraph Full["Full server (self-hosted)"]
    Node["app-server.mjs<br/>static + /api/*"]
    Data["data/store.json<br/>users · sessions · projects"]
    Audit["data/audit.log"]
    Node --- Data
    Node --- Audit
  end
  subgraph Generated["Generated sites"]
    FE["Static frontend<br/>(CDN)"]
    BE["Express/FastAPI<br/>(Fly/Render/VPS)"]
    DB[("PostgreSQL / SQLite / MongoDB")]
    FE --> BE --> DB
  end
  Full -.optionally hosts.-> Static
```

## Module map

| Module | Responsibility |
|---|---|
| `src/app.js` | UI wiring: projects, chat pipeline, gate/sessions, editor, GitHub, hosting |
| `src/agents.js` | Agent registry (Planner/Designer/Developer/Security/Auditor) |
| `src/instructions.js` | House-rules system prompt composition |
| `src/providers.js` | BYOK chat adapters (OpenAI-compatible, Anthropic, Gemini) |
| `src/images.js` | BYOK image generation, Openverse stock, slot insertion |
| `src/stackAdvisor.js` | Backend/database judgement with weighted scoring + confidence |
| `src/backend.js` | Generated Express/FastAPI backends (server code as templates) |
| `src/templates.js` | Static site generator (tokens, sections, file map) |
| `src/security.js` | CSP + header sets injected into generated sites |
| `src/audit.js` + `src/validate.js` | Deterministic grading + compiler diagnostics |
| `src/styleExtract.js` / `src/briefExtract.js` / `src/importer.js` | DNA extraction, brief extraction, ZIP/DOCX/PDF import |
| `src/hosting.js` | Budget-based hosting advice + deploy workflow + runbook |
| `src/skills.js` / `src/mcp.js` | GitHub SKILL.md import; MCP connector handshake test |
| `src/github.js` / `src/versions.js` / `src/zip.js` | GitHub push/history/restore; local checkpoints; ZIP writer |
| `server/app-server.mjs` | Full server: accounts, sessions, CSRF, rate limits, sync, static |
| `server/cookies.mjs` / `server/rateLimit.mjs` | Cookie framework; Redis/in-memory limiter |
