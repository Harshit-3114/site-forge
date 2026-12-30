# Personas & user flows

Persona-driven acceptance tests: each persona is an executable brief in `test/personas.test.mjs` (build → audit 100 → expected stack), and each flow maps to automated checks and/or browser-verified steps.

## Personas

| Persona | Goal | Brief signals | Expected judgement |
|---|---|---|---|
| **Asha — freelance agency owner** | Client sites with accounts, delivered fast | "agency client portal with login", accounts | Express + PostgreSQL, auth forms, backend files compile |
| **Ravi — local bakery owner** | Orders and bookings without paying for a server | "cake shop, book a table, orders" | SQLite bookings (or commerce→PostgreSQL via forced data-needs) |
| **Meera — student** | Portfolio to show employers | portfolio text, no account/commerce signals | Static only, no `server/` files |
| **Kabir — SaaS founder** | AI dashboard with paying teams | "machine learning predictions dashboard with login" | FastAPI + PostgreSQL |

## Core flows

### F1 — Sign up → build → export (full server)
1. Open the app — the sign-in gate is first, workspace hidden.
2. Create account (name/email/password) → lands in the builder, signed in.
3. Generate from chat or template brief → preview renders, audit 100/100.
4. Export `.zip` → contains the full site (+ backend when judged).
5. Log out → gate returns; log back in → projects sync from the server.

Coverage: `test/auth-server.test.mjs` (register/session/projects/logout over HTTP), browser-verified sign-up through the gate.

### F2 — Import a brochure → generated site
1. Import a `.docx`/`.pdf`/Markdown brief (or a ZIP of an existing site).
2. Name/tagline/description/email/city extracted; existing code kept and hardened, or a fresh site generated from the brief.
3. Stack judged from the document text; DNA palette applied if colours found.

Coverage: `test/features.test.mjs` (DOCX/PDF/ZIP fixtures, brief extraction).

### F3 — Design DNA → palette
1. Paste a liked site's URL (or its page source where CORS blocks fetching).
2. Typography (display/body stacks) and colour roles (bg/ink/accent) extracted; contrast warnings surfaced.
3. Palette appears in the swatches, selected, and applies to the next generation.

Coverage: `test/features.test.mjs` (extraction fixtures, palette build, contrast).

### F4 — Accounts → backend → hosting plan
1. Brief mentions accounts/orders → advisor judges backend + database with reasons and confidence.
2. Generated backend includes Argon2id auth, httpOnly-cookie sessions, parameterized data layer, schema/init.
3. History → set budget → generate CI/CD: `HOSTING.md` + `.github/workflows/deploy.yml` land in the project with secrets checklist.

Coverage: `test/backend.test.mjs` (advisor table, security assertions, `node --check` + `py_compile` on generated code), `test/features.test.mjs` (hosting workflows/plans).

### F5 — GitHub versioning
1. Connect GitHub with a fine-grained PAT (Metadata + Contents).
2. Create repo & push → commits appear in History.
3. Restore any commit → files return with canonical headers re-applied; local checkpoint saved.
4. Publish via Pages → live URL shown.

Coverage: `test/github.test.mjs` (mocked API: create/push/commits/restore/Pages).

### F6 — Editor with compiler checks
1. Open Code tab → Edit `script.js` → introduce a syntax error.
2. Diagnostics bar shows the error with guidance; Save is blocked.
3. Fix it → diagnostics clear, save snapshots a checkpoint, preview + audit update.

Coverage: `test/features.test.mjs` (validators), browser-verified diagnostics flow.

### F7 — Images (AI / stock / upload)
1. Images tab → pick Hero/Gallery slot.
2. AI: prompt + BYOK image model → generated, downscaled, embedded.
3. Stock: search → pick → embedded with creator/licence credit.
4. Upload: own photo → downscaled and embedded.

Coverage: `test/images.test.mjs` (mocked providers/Openverse, slot insertion, audit stays 100), browser-verified stock search round-trip.

## Running the persona/flow suites

```bash
npm test   # unit + integration suites incl. personas and the auth server
```

Browser-level flows (gate, chat generation, editor diagnostics, image search) are verified against the running full server with Reticle; each release should re-run F1 and F6 at minimum.
