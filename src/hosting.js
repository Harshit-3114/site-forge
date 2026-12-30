// Hosting & CI/CD advisor.
//
// Asks for a budget, recommends a concrete frontend/backend/database
// combination, and generates the deploy workflow + a HOSTING.md
// runbook into the project. Pricing claims are kept to stable,
// well-known free/cheap tiers with a "check current pricing" note —
// the value is the judgement and the ready-to-commit pipeline, not
// a promise that any price never changes.

export function adviseHosting({ budget = '5', traffic = 'low', needsBackend = false, database = null } = {}) {
  const b = String(budget);
  const recommendations = [];
  const notes = [];

  recommendations.push({
    layer: 'Frontend',
    service: 'Cloudflare Pages',
    cost: 'Free',
    why: 'Unlimited bandwidth on the free tier, global CDN, custom domains with HTTPS included.',
  });
  recommendations.push({
    layer: 'Frontend (alt)',
    service: 'GitHub Pages or Netlify',
    cost: 'Free',
    why: 'GitHub Pages is zero-setup if the repo is already there; Netlify ISP-free static hosting with form handling if wanted.',
  });

  let monthlyEstimate = '$0/month';
  if (!needsBackend) {
    notes.push('Static-only: there is nothing to keep awake and no database to pay for. Spend $0 until traffic or features demand otherwise.');
    if (traffic === 'growing') notes.push('Growing traffic is fine here — CDN-backed static hosting absorbs spikes without a bigger bill.');
  } else if (b === '0') {
    recommendations.push({
      layer: 'Backend',
      service: 'Render free web service',
      cost: 'Free (sleeps when idle)',
      why: 'Free tier sleeps after inactivity, so the first request after idle is slow. Fine for demos and low traffic.',
    });
    if (database === 'mongodb') {
      recommendations.push({ layer: 'Database', service: 'MongoDB Atlas M0', cost: 'Free', why: 'Shared free cluster — enough for low-traffic document data.' });
    } else {
      recommendations.push({
        layer: 'Database',
        service: 'Neon PostgreSQL (free tier)',
        cost: 'Free',
        why: 'Serverless Postgres with a generous free tier. Prefer this over SQLite on free hosts: free filesystems are ephemeral, a real Postgres is not.',
      });
      if (database === 'sqlite') notes.push('Your stack judgement picked SQLite (great locally); on free hosting, point DATABASE_URL at Neon and switch the driver — or accept data loss on redeploy. The HOSTING.md runbook flags this trade-off.');
    }
    monthlyEstimate = '$0/month (free tiers, with sleep/limit caveats)';
  } else if (b === '5' || b === '15') {
    recommendations.push({
      layer: 'Backend',
      service: 'Fly.io (1–2 shared-CPU machines)',
      cost: '≈ $2–10/month',
      why: 'Small Machines are always-on, deploy from a Dockerfile in minutes, and scale to 2 machines when traffic grows.',
    });
    if (database === 'mongodb') {
      recommendations.push({ layer: 'Database', service: 'MongoDB Atlas M10 or self-hosted on the same Fly machine', cost: '≈ $0–9/month', why: 'M10 is the first paid shared tier; self-hosting Mongo on Fly is possible but Atlas is less babysitting.' });
    } else if (database === 'sqlite') {
      recommendations.push({ layer: 'Database', service: 'SQLite on a Fly Volume (+ periodic backups)', cost: 'Included', why: 'SQLite is perfect at this size — keep it on a persistent volume and back it up. Move to Neon when writes get serious.' });
    } else {
      recommendations.push({ layer: 'Database', service: 'Neon PostgreSQL', cost: 'Free to ≈ $19/month', why: 'Serverless Postgres: scales storage independently, branches for previews, generous free tier even when the backend is paid.' });
    }
    monthlyEstimate = b === '5' ? '≈ $5/month' : '≈ $10–20/month';
    notes.push('Budget alternative: one Hetzner CX22 VPS (~€4.50/mo) running the API + Postgres in Docker Compose is the cheapest always-on option — more ops responsibility, lowest bill.');
  } else {
    recommendations.push({
      layer: 'Backend',
      service: 'Fly.io (2+ machines) or a small cloud run service',
      cost: '≈ $20–60/month',
      why: 'Headroom for real traffic: multiple always-on machines behind Fly’s proxy, health-checked deploys, zero-downtime rollouts.',
    });
    recommendations.push({
      layer: 'Database',
      service: database === 'mongodb' ? 'MongoDB Atlas (dedicated/various tiers)' : 'Neon / Supabase Pro PostgreSQL',
      cost: 'Included above / ≈ $25/month',
      why: 'Managed backups, point-in-time restore and connection pooling — at this budget, never self-host the database.',
    });
    monthlyEstimate = '≈ $30–80/month depending on traffic';
  }

  if (traffic === 'growing') {
    notes.push('Traffic plan: keep the frontend on the CDN, add a second backend machine before you need it, and watch database connections first — that is where growth hurts first.');
  }
  notes.push('Prices change — confirm current tiers before committing spend. Everything recommended here has a free or near-free way to validate the idea first.');

  return {
    budget: b,
    traffic,
    needsBackend,
    database,
    recommendations,
    notes,
    monthlyEstimate,
    deployTool: !needsBackend ? 'pages' : b === '0' ? 'render-hook' : 'fly',
  };
}

function pagesWorkflow() {
  return `name: Deploy site to GitHub Pages

on:
  push:
    branches: ["main"]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: false

jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: \${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v7
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: "."
      - id: deployment
        uses: actions/deploy-pages@v4
`;
}

function backendWorkflow(advice, hosting) {
  const isPython = advice.backend === 'fastapi';
  const testSteps = isPython
    ? [
        '      - uses: actions/setup-python@v7',
        '        with:',
        '          python-version: "3.12"',
        '      - name: Install dependencies',
        '        run: python -m pip install -r server/requirements.txt',
        '      - name: Compile-check the app',
        '        run: python -m py_compile server/app/main.py',
      ].join('\n')
    : [
        '      - uses: actions/setup-node@v7',
        '        with:',
        '          node-version: "22"',
        '      - name: Install dependencies',
        '        run: npm install --prefix server',
        '      - name: Syntax-check server code',
        '        run: find server/src -name "*.js" -exec node --check {} \\;',
      ].join('\n');

  let deployStep;
  if (hosting.deployTool === 'fly') {
    deployStep = `      - uses: superfly/flyctl-actions/setup-flyctl@v1
      - name: Deploy to Fly.io
        run: flyctl deploy --remote-only
        env:
          FLY_API_TOKEN: \${{ secrets.FLY_API_TOKEN }}`;
  } else if (hosting.deployTool === 'render-hook') {
    deployStep = `      - name: Trigger Render deploy
        run: curl -fsSL -X POST "$RENDER_DEPLOY_HOOK"
        env:
          RENDER_DEPLOY_HOOK: \${{ secrets.RENDER_DEPLOY_HOOK }}`;
  } else {
    deployStep = `      - name: Deploy (TODO: your provider step)
        run: |
          # Swap this step for your host's deploy command using the
          # secrets documented in HOSTING.md (e.g. FLY_API_TOKEN,
          # RENDER_DEPLOY_HOOK, or SSH credentials for a VPS).
          echo "Configure the deploy step — see HOSTING.md"`;
  }

  return `name: CI/CD

on:
  push:
    branches: ["main"]
  pull_request:

permissions:
  contents: read

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
${testSteps}

  deploy:
    needs: test
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
${deployStep}
`;
}

/** The deploy workflow file contents for a project. */
export function deployWorkflow(advice, hosting) {
  return advice.needsBackend ? backendWorkflow(advice, hosting) : pagesWorkflow();
}

/** HOSTING.md runbook contents. */
export function hostingPlanMd({ projectName = 'Your site', advice, hosting }) {
  const rows = hosting.recommendations
    .map((r) => `| ${r.layer} | ${r.service} | ${r.cost} | ${r.why} |`)
    .join('\n');
  const dbStep = !advice.needsBackend
    ? 'There is no database to provision — the site is static files.'
    : advice.database === 'mongodb'
      ? 'Create the cluster, whitelist 0.0.0.0/0 only if your host has no static egress (restrict afterwards), and copy the connection string into the `MONGODB_URI` secret.'
      : advice.database === 'sqlite'
        ? 'SQLite lives on the server filesystem: create a persistent volume/disk, point `SQLITE_PATH` at it, run the init script once, and schedule backups of the file. On serverless/ephemeral hosts, migrate to hosted Postgres instead — see the plan notes.'
        : 'Create the database, then run the init script against it (`npm run db:init` or your migration tool) with `DATABASE_URL` set. Prefer a pooled connection string from your provider.';
  const envRows = advice.needsBackend
    ? [
        '| `DATABASE_URL` / `MONGODB_URI` | Server secret | Database connection string |',
        '| `JWT_SECRET` | Server secret | `openssl rand -hex 32` — long and random, rotate if leaked |',
        '| `CORS_ORIGIN` | Config | Your real frontend origin (https://…), not localhost |',
        ...(hosting.deployTool === 'fly' ? ['| `FLY_API_TOKEN` | GitHub secret | Fly deploy token (CI only) |'] : []),
        ...(hosting.deployTool === 'render-hook' ? ['| `RENDER_DEPLOY_HOOK` | GitHub secret | Render deploy-hook URL (CI only) |'] : []),
      ].join('\n')
    : 'None — static sites have no server secrets.';

  return `# Hosting & CI/CD plan — ${projectName}

Generated by SiteForge from your budget. Confirm current pricing on each provider before committing spend — tiers change often.

## Recommendation (budget ${hosting.budget === '0' ? '$0' : `~$${hosting.budget}/month`}, ${hosting.traffic} traffic)

Estimated running cost: **${hosting.monthlyEstimate}**

| Layer | Service | Cost | Why this one |
|---|---|---|---|
${rows}

## Stack being hosted

${advice.needsBackend ? `- Backend: **${advice.backend === 'fastapi' ? 'FastAPI (Python)' : 'Express (Node)'}** — see \`server/README.md\` for setup and endpoints.` : '- Static frontend only — no backend to run.'}
- Database: **${advice.database ?? 'none'}**
- Judgement: ${advice.reasons.join(' ')}

## CI/CD pipeline

\`.github/workflows/deploy.yml\` (committed with this plan):

${advice.needsBackend
    ? '- **Test job** on every push/PR: installs server dependencies and syntax-checks the backend.\n- **Deploy job** on pushes to `main` only: runs your provider\'s deploy step using the secrets below. Swap the marked step if you choose a different host.'
    : '- **Deploy job** on pushes to `main`: packages this repo and publishes it to GitHub Pages automatically. No secrets, no servers.'}

## Launch steps

1. **Accounts** — create accounts at the services above (frontend host, backend host, database provider if separate). Apply for the free/cheap tiers in the table.
2. **Database** — ${dbStep}
3. **Secrets** — set these where they belong (GitHub repo Settings → Secrets and variables → Actions for CI; your backend host's env settings for runtime):

| Secret | Where | Notes |
|---|---|---|
${envRows}

4. **Domain + HTTPS** — point your domain (or use the provider subdomain to start), enable HTTPS everywhere. The auth cookie\'s \`Secure\` flag needs HTTPS in production.
5. **Push** — commit this plan and the workflow, push to \`main\`, and watch the Actions tab. First deploy either goes live or fails loudly with the missing secret named — that is the point of the pipeline.
6. **Verify** — open the live site, create a test account (if applicable), submit the form, and check the record landed in the database.

## Notes & trade-offs

${hosting.notes.map((n) => `- ${n}`).join('\n')}
- Rollback: every deploy is a git commit — redeploy any previous commit from the Actions tab (GitHub Pages / Fly / Render all keep recent deploys one click away).
- Backups: managed databases handle this; for self-hosted SQLite or a VPS database, schedule a nightly dump before you need it.
`;
}
