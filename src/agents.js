// Custom agent team.
//
// SiteForge generation is orchestrated as named agents with distinct
// responsibilities. The text agents (Planner, Designer, Developer,
// Security reviewer) contribute instruction blocks to the provider
// system prompt; the Auditor is deterministic code (the audit +
// validator suite) that also drives the auto-repair loop, so its
// toggle controls that loop rather than prompt text.

export const AGENTS = [
  {
    id: 'planner',
    name: 'Planner',
    role: 'Understands the brief and plans sections + stack',
    instructions: 'Before writing code, silently plan: the business, its audience, the page goal, sections in order, and whether a backend/database is judged necessary. Reflect the plan briefly in "summary".',
  },
  {
    id: 'designer',
    name: 'Designer',
    role: 'Tokens, layout and copy with zero AI slop',
    instructions: 'Hold the design bar: tokens only, specific copy in the business\u2019s own voice, real hierarchy, asymmetry where it serves the content. No purple/blue gradients, orbs, glassmorphism, emoji icons, or generic phrasing.',
  },
  {
    id: 'developer',
    name: 'Developer',
    role: 'Writes complete, runnable files',
    instructions: 'Write complete files, not fragments: semantic HTML, external CSS/JS only, tiny progressive-enhancement JavaScript, everything readable with JavaScript disabled.',
  },
  {
    id: 'security',
    name: 'Security reviewer',
    role: 'Hardening pass on every output',
    instructions: 'Before returning, check: no inline handlers, no javascript: URLs, no secrets in code, rel="noopener" on target="_blank", honeypot on forms. For backends: Argon2id hashing, parameterized queries only, env-only secrets, generic auth errors, rate-limited auth endpoints.',
  },
  {
    id: 'auditor',
    name: 'Auditor',
    role: 'Grades output and drives the auto-repair loop',
    instructions: 'Self-check against the audit list (title/meta/OG/JSON-LD, heading order, labelled inputs, landmarks, CSP-safe code, no external resources) and fix every finding before returning.',
  },
];

export const ALL_AGENT_IDS = AGENTS.map((a) => a.id);

/** Prompt block for the enabled text agents (Auditor is code, not prompt). */
export function agentInstructions(enabledIds = []) {
  const enabled = new Set(enabledIds);
  return AGENTS
    .filter((a) => enabled.has(a.id) && a.id !== 'auditor')
    .map((a) => `- ${a.name} (${a.role}): ${a.instructions}`)
    .join('\n');
}
