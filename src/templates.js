// The site generator.
//
// A brief in — a complete, deployable static site out. Everything is
// deterministic: the same brief and seed always produce byte-identical
// files, which is what makes the output testable and the audit score
// meaningful. "Shuffle copy" just changes the seed.
//
// Output files: index.html, styles.css, script.js, _headers,
// vercel.json, sitemap.xml, robots.txt, README.md.
import { PALETTES, rootTokens } from './tokens.js';
import { netlifyHeadersFile, vercelHeadersFile, SECURITY_NOTES } from './security.js';
import { adviseStack, adviceSummary } from './stackAdvisor.js';
import { backendFiles } from './backend.js';

export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function trimText(text, max) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** Small deterministic PRNG (mulberry32) seeded from the brief. */
function seededRng(seedText) {
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    h ^= seedText.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(items, rng) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const INDUSTRIES = {
  local: {
    label: 'Local business',
    eyebrow: 'Local favourite',
    defaultTagline: 'Quality work, done properly, close to home',
    servicesTitle: 'What we do',
    services: [
      { t: 'Consultation & estimates', d: 'Honest advice and a clear, written estimate before any work begins. No surprises later.' },
      { t: 'Skilled local team', d: 'A small, experienced crew who take pride in finishing the job right first time.' },
      { t: 'Same-week appointments', d: 'Flexible scheduling for homes and businesses, with out-of-hours slots on request.' },
      { t: 'Tidy, respectful work', d: 'We protect your space, clean up after ourselves, and leave everything as we found it.' },
      { t: 'Guaranteed workmanship', d: 'Every job is backed by our workmanship guarantee — if something is not right, we return and fix it.' },
      { t: 'Fair, transparent pricing', d: 'Itemised quotes, no hidden extras, and payment terms agreed up front.' },
    ],
    galleryTitle: 'Recent work',
    gallery: ['Latest project', 'Before & after', 'Team at work', 'Finished result', 'Detail close-up', 'Happy customer'],
    testimonialsTitle: 'Kind words',
    testimonials: [
      { q: 'Showed up on time, did immaculate work, and left the place spotless. We would not call anyone else now.', n: 'Priya S.', r: 'Homeowner' },
      { q: 'Clear quote, fair price, and finished a day early. Rare these days — highly recommended.', n: 'Daniel M.', r: 'Small business owner' },
      { q: 'They explained every option without pressure and the result exceeded what we hoped for.', n: 'Anita R.', r: 'Regular customer' },
    ],
    pricingTitle: 'Simple pricing',
    pricing: [
      { name: 'Starter', price: 'From ₹999', note: 'Single visit', features: ['Initial assessment', 'Minor fixes included', '7-day follow-up check'], featured: false },
      { name: 'Standard', price: 'From ₹2,499', note: 'Most popular', features: ['Full service visit', 'Priority scheduling', '90-day workmanship guarantee'], featured: true },
      { name: 'Plus', price: 'Custom quote', note: 'Larger projects', features: ['Site survey & written plan', 'Dedicated coordinator', '12-month guarantee'], featured: false },
    ],
    faqTitle: 'Common questions',
    faqs: [
      { q: 'How quickly can you start?', a: 'Most standard jobs are scheduled within the week. Larger projects are planned with a confirmed start date once the estimate is accepted.' },
      { q: 'Do you charge for estimates?', a: 'Initial consultations and ballpark estimates are free. Detailed written quotes for larger work are credited back when you proceed.' },
      { q: 'What areas do you cover?', a: 'We serve the surrounding area within roughly 25 km. For bigger projects we are happy to travel further — just ask.' },
      { q: 'How do payments work?', a: 'We invoice on completion for standard work, with card, bank transfer and cash accepted. Larger projects are split into agreed stages.' },
    ],
  },
  agency: {
    label: 'Agency / studio',
    eyebrow: 'Design & digital studio',
    defaultTagline: 'Brands and websites people remember',
    servicesTitle: 'What we do',
    services: [
      { t: 'Brand identity', d: 'Strategy-led identities — logo, type, colour and voice — built as a system your whole team can use.' },
      { t: 'Web design & build', d: 'Fast, accessible marketing sites designed around your goals, not a template.' },
      { t: 'Content & campaigns', d: 'Launch campaigns and content systems that keep your pipeline fed between launches.' },
      { t: 'SEO & analytics', d: 'Technical SEO, structured data and honest reporting, so you can see what is working.' },
      { t: 'Care plans', d: 'Hosting, security updates, backups and small changes handled for a flat monthly fee.' },
      { t: 'Conversion audits', d: 'A structured teardown of your current site with prioritised, costed fixes.' },
    ],
    galleryTitle: 'Selected work',
    gallery: ['Brand launch', 'E-commerce redesign', 'Campaign site', 'Product launch', 'Editorial series', 'Mobile experience'],
    testimonialsTitle: 'Clients say',
    testimonials: [
      { q: 'They rebuilt our site and enquiries doubled within a quarter. The process was calm, clear and fast.', n: 'Marcus L.', r: 'Founder, logistics startup' },
      { q: 'Finally a studio that talks outcomes, not awards. Every decision was explained and measured.', n: 'Elena V.', r: 'Marketing director' },
      { q: 'Our new identity system made a two-year-old company look established overnight.', n: 'Tom & Sara B.', r: 'Founders, hospitality group' },
    ],
    pricingTitle: 'Engagements',
    pricing: [
      { name: 'Site refresh', price: 'From ₹49,000', note: '2–3 weeks', features: ['Design refresh of existing site', 'Copy polish included', 'Launch + 30 days support'], featured: false },
      { name: 'Full build', price: 'From ₹1,49,000', note: '4–8 weeks', features: ['Brand + website from scratch', 'CMS & training session', '90 days of care'], featured: true },
      { name: 'Care plan', price: '₹9,999/mo', note: 'Ongoing', features: ['Hosting & security updates', 'Monthly report', 'Small changes included'], featured: false },
    ],
    faqTitle: 'Working with us',
    faqs: [
      { q: 'How long does a typical project take?', a: 'A focused marketing site takes 4–8 weeks from kickoff to launch, depending on content readiness and feedback speed.' },
      { q: 'Do you write the copy?', a: 'We offer copywriting as part of full builds. If you have writers in-house, we design around their drafts.' },
      { q: 'Will we be able to update the site ourselves?', a: 'Yes — every build includes a short training session and a handover document. Care plans are there if you would rather not.' },
      { q: 'What do you need from us to start?', a: 'A 45-minute discovery call, access to brand assets if you have them, and one decision-maker for feedback rounds.' },
    ],
  },
  portfolio: {
    label: 'Portfolio',
    eyebrow: 'Portfolio',
    defaultTagline: 'I build reliable software and the details most people skip',
    servicesTitle: 'Selected work',
    services: [
      { t: 'Featured project one', d: 'What it does, the stack, and the outcome — replace this placeholder with your strongest work first.' },
      { t: 'Featured project two', d: 'Lead with the result: who it served, what changed, and how it was measured.' },
      { t: 'Featured project three', d: 'A problem you owned end-to-end, with the constraints that made it interesting.' },
      { t: 'Process & craft', d: 'How you work: planning, testing, accessibility and security checks before anything ships.' },
    ],
    galleryTitle: 'Highlights',
    gallery: ['Project screenshot', 'Design detail', 'Dashboard view', 'Mobile view', 'Workshop notes', 'Award / press'],
    testimonialsTitle: 'Kind words',
    testimonials: [
      { q: 'Rare combination of engineering rigor and design taste. Shipped ahead of schedule, zero drama.', n: 'Former manager', r: 'Engineering lead' },
      { q: 'Communicates clearly, tests properly, and treats accessibility as a requirement, not an afterthought.', n: 'Collaborator', r: 'Product designer' },
      { q: 'Our go-to person when the work has to be right, not just done.', n: 'Client', r: 'Operations head' },
    ],
    pricingTitle: 'Ways to work together',
    pricing: [
      { name: 'Freelance build', price: 'Project-based', note: 'Fixed scope & price', features: ['Discovery + written plan', 'Weekly progress demos', 'Handover & docs included'], featured: true },
      { name: 'Consulting', price: 'Hourly', note: 'Audits & reviews', features: ['Code / product review', 'Performance & security audit', 'Written recommendations'], featured: false },
      { name: 'Full-time', price: 'Open to roles', note: 'From 2027', features: ['Product engineering', 'AI/ML + full-stack', 'Available on notice'], featured: false },
    ],
    faqTitle: 'Questions',
    faqs: [
      { q: 'What is your core stack?', a: 'TypeScript and React on the front end, Python/FastAPI and Node on the back end, with PostgreSQL and Docker underneath.' },
      { q: 'Are you open to new projects?', a: 'Yes — short freelance builds and consulting audits. Use the form below with a sentence about the goal and timeline.' },
      { q: 'Do you work remotely?', a: 'Fully remote-friendly, with overlap hours across IST and EU/US mornings for handoffs.' },
      { q: 'Where is your code?', a: 'Everything public lives on GitHub. Links are in the footer; private client work stays private.' },
    ],
  },
  saas: {
    label: 'SaaS product',
    eyebrow: 'Product',
    defaultTagline: 'The workflow tool your team will actually enjoy',
    servicesTitle: 'Features',
    services: [
      { t: 'Automations that stick', d: 'Connect the tools you already use and let routine work run itself — with an audit trail.' },
      { t: 'Realtime collaboration', d: 'See who is doing what, comment in context, and never lose a decision to a chat scroll.' },
      { t: 'Reports people read', d: 'Scheduled digests and dashboards built from your data, not vanity charts.' },
      { t: 'Security by default', d: 'SSO, granular roles, encryption in transit and at rest, and SOC 2-ready logging.' },
      { t: 'API & webhooks', d: 'A documented API with sandbox keys, so integrations take hours, not sprints.' },
      { t: 'Support that answers', d: 'Real humans, median first response under two hours on business days.' },
    ],
    galleryTitle: 'Inside the product',
    gallery: ['Dashboard', 'Workflow builder', 'Reports', 'Mobile app', 'Integrations', 'Admin console'],
    testimonialsTitle: 'Teams say',
    testimonials: [
      { q: 'We replaced three tools with this in a week. The onboarding alone paid for the year.', n: 'Head of Operations', r: 'Series B SaaS, 120 staff' },
      { q: 'The first tool our team opens every morning and the last one they complain about.', n: 'Engineering Manager', r: 'Fintech platform' },
      { q: 'Support answered in 20 minutes with a fix and a follow-up the next day. Unheard of.', n: 'Founder', r: 'Agency, 25 staff' },
    ],
    pricingTitle: 'Pricing',
    pricing: [
      { name: 'Starter', price: '₹999/user/mo', note: 'Small teams', features: ['Up to 10 seats', 'Core automations', 'Email support'], featured: false },
      { name: 'Growth', price: '₹2,499/user/mo', note: 'Most popular', features: ['Unlimited seats & workflows', 'API + webhooks', 'Priority support'], featured: true },
      { name: 'Enterprise', price: 'Custom', note: 'SSO & SLA', features: ['SSO/SAML & SCIM', 'Dedicated success manager', '99.9% uptime SLA'], featured: false },
    ],
    faqTitle: 'Questions',
    faqs: [
      { q: 'Is there a free trial?', a: 'Yes — 14 days, full Growth features, no card required. Most teams connect a real workflow by day two.' },
      { q: 'How does billing work?', a: 'Monthly or annual per seat, prorated automatically. Cancel anytime; exports remain available for 90 days.' },
      { q: 'Can we migrate from our current tool?', a: 'Our team handles migrations on Growth and Enterprise plans, including history import and a short team training.' },
      { q: 'Where is data stored?', a: 'Encrypted at rest in your choice of region (EU/US/IN), with daily backups and GDPR-ready data controls.' },
    ],
  },
};

export const DEFAULT_SECTIONS = {
  services: true,
  gallery: true,
  testimonials: true,
  pricing: false,
  faq: true,
  contact: true,
};

function cssFor(palette) {
  return `${rootTokens(palette)}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body {
  margin: 0; background: var(--bg); color: var(--ink);
  font-family: var(--font-body); font-size: 1rem; line-height: 1.65;
  -webkit-font-smoothing: antialiased;
}
::selection { background: var(--accent); color: var(--accent-ink); }
a { color: var(--accent); }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; border-radius: 4px; }
.container { width: min(100% - 3rem, var(--container)); margin-inline: auto; }
.skip-link {
  position: absolute; left: 1rem; top: -4rem; z-index: 50;
  background: var(--accent); color: var(--accent-ink);
  padding: .6rem 1rem; border-radius: var(--radius-sm); font-weight: 600;
  transition: top .2s ease;
}
.skip-link:focus { top: 1rem; }
.site-header {
  position: sticky; top: 0; z-index: 40;
  background: color-mix(in srgb, var(--bg) 88%, transparent);
  backdrop-filter: blur(10px); border-bottom: 1px solid var(--line);
}
.header-row { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding-block: .9rem; }
.brand { display: inline-flex; align-items: center; gap: .6rem; color: var(--ink); text-decoration: none; font-family: var(--font-display); font-weight: 700; font-size: 1.15rem; }
.brand-mark {
  display: grid; place-items: center; width: 2rem; height: 2rem; border-radius: 8px;
  background: var(--accent); color: var(--accent-ink); font-weight: 800;
}
.nav-toggle { display: none; }
.nav { display: flex; gap: 1.4rem; }
.nav a { color: var(--muted); text-decoration: none; font-weight: 500; }
.nav a:hover { color: var(--ink); }
.hero { padding-block: clamp(3rem, 9vw, 6.5rem) var(--section-pad); }
.hero-grid { display: grid; grid-template-columns: 1.15fr .85fr; gap: clamp(2rem, 5vw, 4rem); align-items: center; }
.eyebrow {
  display: inline-block; text-transform: uppercase; letter-spacing: .14em;
  font-size: .78rem; font-weight: 700; color: var(--accent);
  border: 1px solid var(--line); border-radius: 999px; padding: .3rem .8rem; margin-bottom: 1.2rem;
}
h1, h2, h3 { font-family: var(--font-display); line-height: 1.15; margin: 0 0 1rem; }
h1 { font-size: clamp(2.2rem, 5.2vw, 3.6rem); letter-spacing: -0.01em; }
h2 { font-size: clamp(1.7rem, 3.4vw, 2.4rem); }
h3 { font-size: 1.15rem; }
.hero-sub { color: var(--muted); font-size: 1.12rem; max-width: 36rem; }
.hero-actions { display: flex; flex-wrap: wrap; gap: .8rem; margin-top: 1.8rem; }
.btn {
  display: inline-flex; align-items: center; gap: .5rem;
  padding: .8rem 1.5rem; border-radius: 999px; font-weight: 600;
  text-decoration: none; border: 1px solid var(--line); cursor: pointer;
  font-family: var(--font-body); font-size: 1rem;
}
.btn-primary { background: var(--accent); color: var(--accent-ink); border-color: transparent; }
.btn-primary:hover { filter: brightness(1.08); }
.btn-ghost { color: var(--ink); background: transparent; }
.btn-ghost:hover { border-color: var(--accent); }
.hero-art {
  aspect-ratio: 4 / 3; border-radius: var(--radius); display: grid; place-items: center;
  background:
    radial-gradient(circle at 25% 20%, var(--accent-2) 0%, transparent 55%),
    radial-gradient(circle at 80% 85%, var(--accent) 0%, transparent 50%),
    var(--surface-2);
  border: 1px solid var(--line);
}
.hero-art span { font-family: var(--font-display); font-size: clamp(4rem, 10vw, 7rem); font-weight: 800; color: var(--ink); opacity: .92; }
.hero-art-img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: var(--radius); border: 1px solid var(--line); display: block; }
.tile-art-img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; display: block; }
.section { padding-block: var(--section-pad); border-top: 1px solid var(--line); }
.section-head { max-width: 42rem; margin-bottom: 2.2rem; }
.section-head p { color: var(--muted); margin: 0; }
.grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.2rem; }
.card {
  background: var(--surface); border: 1px solid var(--line);
  border-radius: var(--radius); padding: 1.5rem;
}
.card p { color: var(--muted); margin: 0; }
.card .num { color: var(--accent); font-weight: 800; font-family: var(--font-display); }
.gallery-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.2rem; }
.tile {
  margin: 0; border-radius: var(--radius); overflow: hidden;
  border: 1px solid var(--line); background: var(--surface-2);
}
.tile-art { aspect-ratio: 4 / 3; display: grid; place-items: center; font-family: var(--font-display); font-size: 2rem; font-weight: 700; color: var(--ink); }
.tile:nth-child(6n+1) .tile-art { background: linear-gradient(135deg, var(--accent-2), var(--surface-2)); }
.tile:nth-child(6n+2) .tile-art { background: linear-gradient(135deg, var(--accent), var(--surface-2)); }
.tile:nth-child(6n+3) .tile-art { background: linear-gradient(135deg, var(--surface-2), var(--accent-2)); }
.tile:nth-child(6n+4) .tile-art { background: linear-gradient(135deg, var(--surface), var(--accent)); }
.tile:nth-child(6n+5) .tile-art { background: linear-gradient(135deg, var(--accent-2), var(--accent)); }
.tile:nth-child(6n) .tile-art { background: linear-gradient(135deg, var(--surface-2), var(--surface)); }
.tile figcaption { padding: .9rem 1.1rem; color: var(--muted); font-weight: 500; }
blockquote {
  margin: 0; background: var(--surface); border: 1px solid var(--line);
  border-radius: var(--radius); padding: 1.5rem;
}
blockquote p { margin-top: 0; font-size: 1.05rem; }
blockquote footer { color: var(--muted); font-size: .92rem; }
.pricing-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.2rem; align-items: stretch; }
.price-card { display: flex; flex-direction: column; }
.price-card.featured { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.price { font-family: var(--font-display); font-size: 1.6rem; font-weight: 700; }
.price-note { color: var(--muted); margin-bottom: 1rem; }
.price-card ul { margin: 0 0 1.4rem; padding-left: 1.2rem; color: var(--muted); }
.price-card .btn { margin-top: auto; justify-content: center; }
.price-card.featured .btn { background: var(--accent); color: var(--accent-ink); border-color: transparent; }
.faq-list { display: grid; gap: .8rem; max-width: 48rem; }
details {
  background: var(--surface); border: 1px solid var(--line);
  border-radius: var(--radius-sm); padding: 1rem 1.3rem;
}
summary { font-weight: 600; cursor: pointer; }
details p { color: var(--muted); margin-bottom: 0; }
.form-wrap { display: grid; grid-template-columns: .9fr 1.1fr; gap: clamp(2rem, 5vw, 4rem); align-items: start; }
.form { display: grid; gap: 1rem; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); padding: 1.6rem; }
.field label { display: block; font-weight: 600; margin-bottom: .4rem; }
.field input, .field textarea {
  width: 100%; padding: .75rem .9rem; border-radius: var(--radius-sm);
  border: 1px solid var(--line); background: var(--bg); color: var(--ink);
  font-family: var(--font-body); font-size: 1rem;
}
.field textarea { min-height: 8rem; resize: vertical; }
.form-status { color: var(--accent-2); font-weight: 600; min-height: 1.4em; margin: 0; }
.hp { position: absolute; left: -9999px; width: 1px; height: 1px; overflow: hidden; }
.site-footer { border-top: 1px solid var(--line); padding-block: 2.2rem; color: var(--muted); }
.footer-row { display: flex; flex-wrap: wrap; gap: 1rem 2rem; align-items: center; justify-content: space-between; }
.footer-row nav { display: flex; gap: 1.2rem; }
.footer-row a { color: var(--muted); text-decoration: none; }
.footer-row a:hover { color: var(--ink); }
.reveal { opacity: 0; transform: translateY(14px); transition: opacity .5s ease, transform .5s ease; }
.reveal.in { opacity: 1; transform: none; }
@media (max-width: 900px) {
  .hero-grid, .form-wrap { grid-template-columns: 1fr; }
  .grid, .gallery-grid, .pricing-grid { grid-template-columns: repeat(2, 1fr); }
}
@media (max-width: 640px) {
  .grid, .gallery-grid, .pricing-grid { grid-template-columns: 1fr; }
  .nav-toggle {
    display: inline-flex; align-items: center; gap: .4rem;
    background: transparent; color: var(--ink); border: 1px solid var(--line);
    border-radius: var(--radius-sm); padding: .5rem .9rem; font-family: var(--font-body); font-weight: 600; cursor: pointer;
  }
  .nav {
    display: none; position: absolute; left: 0; right: 0; top: 100%;
    flex-direction: column; padding: 1rem 1.5rem 1.3rem;
    background: var(--surface); border-bottom: 1px solid var(--line);
  }
  .nav.open { display: flex; }
}
@media (prefers-reduced-motion: reduce) {
  html { scroll-behavior: auto; }
  .reveal { opacity: 1; transform: none; transition: none; }
}
`;
}

function siteScript(advice = {}) {
  const contactSubmit = advice.needsBackend ? `
      if (!form.checkValidity()) { form.reportValidity(); return; }
      var data = {};
      new FormData(form).forEach(function (value, key) { data[key] = value; });
      fetch('/api/${advice.resource}', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(data)
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (payload) {
          if (!res.ok) throw new Error(payload.error || 'Could not send. Please try again.');
          if (status) status.textContent = 'Thanks — we have received it.';
          form.reset();
        });
      }).catch(function (err) {
        if (status) status.textContent = err.message;
      });
` : `
      if (!form.checkValidity()) { form.reportValidity(); return; }
      // TODO: point this at your form endpoint (Web3Forms, Formspree,
      // or your own API) and POST the FormData there.
      if (status) status.textContent = 'Thanks — we will reply within one business day.';
      form.reset();
`;
  const authHandler = advice.auth ? `
  // Sign-in / registration against the generated API (httpOnly cookie).
  // If a session already exists, say so in both forms.
  fetch('/api/me', { credentials: 'same-origin' })
    .then(function (res) { return res.ok ? res.json() : null; })
    .then(function (data) {
      if (data && data.user) {
        document.querySelectorAll('[data-auth-status]').forEach(function (s) {
          s.textContent = 'Signed in as ' + data.user.email;
        });
      }
    })
    .catch(function () {});

  document.querySelectorAll('[data-auth-form]').forEach(function (f) {
    f.addEventListener('submit', function (event) {
      event.preventDefault();
      if (!f.checkValidity()) { f.reportValidity(); return; }
      var mode = f.getAttribute('data-auth-form');
      var status = f.querySelector('[data-auth-status]');
      var data = {};
      new FormData(f).forEach(function (value, key) { data[key] = value; });
      fetch('/api/auth/' + mode, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(data)
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (payload) {
          if (!res.ok) throw new Error(payload.error || 'Something went wrong.');
          if (status) status.textContent = mode === 'login' ? 'Signed in — welcome back.' : 'Account created — welcome.';
          f.reset();
        });
      }).catch(function (err) {
        if (status) status.textContent = err.message;
      });
    });
  });
` : '';
  return `// Generated for this site. Deliberately tiny: no dependencies, no tracking.
(function () {
  'use strict';

  // Footer year.
  var yearEl = document.querySelector('[data-year]');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  // Mobile navigation toggle.
  var toggle = document.querySelector('[data-nav-toggle]');
  var nav = document.getElementById('site-nav');
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
    });
    nav.addEventListener('click', function (event) {
      if (event.target.closest('a')) {
        nav.classList.remove('open');
        toggle.setAttribute('aria-expanded', 'false');
      }
    });
  }

  // Reveal on scroll — skipped entirely for reduced-motion users.
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var revealEls = document.querySelectorAll('.reveal');
  if (!reduceMotion && 'IntersectionObserver' in window) {
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12 });
    revealEls.forEach(function (el) { observer.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add('in'); });
  }

  // Contact form.
  // The hidden honeypot field catches bots: if it is filled, we reply
  // with a friendly success message and send nothing anywhere.
  var form = document.querySelector('[data-contact-form]');
  if (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var status = form.querySelector('[data-form-status]');
      var honeypot = form.querySelector('[name="company_website"]');
      if (honeypot && honeypot.value) {
        if (status) status.textContent = 'Thanks — your message has been received.';
        form.reset();
        return;
      }
      ${contactSubmit}    });
  }

${authHandler}})();
`;
}

function faviconUri(palette, businessName) {
  const letter = (businessName.match(/[a-z0-9]/i)?.[0] ?? 'S').toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${palette.accent}"/><text x="32" y="44" font-family="Arial, sans-serif" font-size="34" font-weight="700" text-anchor="middle" fill="${palette.accentInk}">${letter}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function jsonLd(brief, name, tagline) {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name,
    slogan: tagline,
    email: brief.email,
  };
  if (brief.city) {
    data.address = { '@type': 'PostalAddress', addressLocality: brief.city };
  }
  // "<" must never reach the HTML parser raw inside a script block:
  // a name containing "</script>" would otherwise terminate it early.
  return JSON.stringify(data, null, 2).replaceAll('<', '\\u003c');
}

function defaultDescription(name, tagline, city, industry) {
  const place = city ? ` in ${city}` : '';
  return `${name} — ${tagline.toLowerCase()}${place}. ${industry.servicesTitle} delivered with care, honest pricing and work we stand behind.`;
}

function sectionHead(id, title, blurbText) {
  return `    <div class="section-head reveal">
      <h2 id="${id}-title">${esc(title)}</h2>
      ${blurbText ? `<p>${esc(blurbText)}</p>` : ''}
    </div>`;
}

/**
 * Build the complete file map for a brief.
 * brief: { businessName, tagline, description, industry, paletteId,
 *          email, city, seed, sections }
 */
export function buildSite(brief = {}) {
  const industry = INDUSTRIES[brief.industry] ?? INDUSTRIES.local;
  const palette = brief.palette ?? PALETTES[brief.paletteId] ?? PALETTES.industrial;
  const sections = { ...DEFAULT_SECTIONS, ...(brief.sections ?? {}) };
  const name = (brief.businessName || 'Your Business').trim();
  const city = (brief.city || '').trim();
  const email = (brief.email || 'hello@example.com').trim();
  const tagline = (brief.tagline || '').trim() || industry.defaultTagline;
  let description = (brief.description || '').trim() || defaultDescription(name, tagline, city, industry);
  if (description.length < 50) {
    description = `${description} ${name} serves ${city || 'local'} customers with reliable, fairly priced work and honest advice.`;
  }
  description = trimText(description, 160);
  const advice = adviseStack({
    text: `${name} ${tagline} ${description}`,
    dataNeeds: brief.dataNeeds,
    industry: brief.industry,
  });

  const rng = seededRng(`${name}|${brief.industry ?? 'local'}|${brief.seed ?? 1}`);
  const services = industry.services;
  const testimonials = shuffled(industry.testimonials, rng).slice(0, 3);
  const gallery = industry.gallery;
  const monogram = (name.match(/[a-z0-9]/i)?.[0] ?? 'S').toUpperCase();

  const title = trimText(`${name} — ${tagline}`, 60);
  const navLinks = [
    ...(sections.services ? [[`#${brief.industry === 'portfolio' ? 'work' : 'services'}`, industry.servicesTitle]] : []),
    ...(sections.gallery ? [['#gallery', industry.galleryTitle]] : []),
    ...(sections.testimonials ? [['#reviews', industry.testimonialsTitle]] : []),
    ...(sections.pricing ? [['#pricing', industry.pricingTitle]] : []),
    ...(sections.faq ? [['#faq', industry.faqTitle]] : []),
    ...(advice.auth ? [['#account', 'Account']] : []),
    ...(sections.contact ? [['#contact', 'Contact']] : []),
  ];

  const servicesId = brief.industry === 'portfolio' ? 'work' : 'services';
  const servicesHtml = sections.services ? `
  <section class="section" id="${servicesId}" aria-labelledby="services-title">
    <div class="container">
${sectionHead('services', industry.servicesTitle, `${name} — ${tagline.toLowerCase()}.`)}
      <div class="grid">
${services.map((s, i) => `        <article class="card reveal">
          <p class="num" aria-hidden="true">${String(i + 1).padStart(2, '0')}</p>
          <h3>${esc(s.t)}</h3>
          <p>${esc(s.d)}</p>
        </article>`).join('\n')}
      </div>
    </div>
  </section>` : '';

  const galleryHtml = sections.gallery ? `
  <section class="section" id="gallery" aria-labelledby="gallery-title">
    <div class="container">
${sectionHead('gallery', industry.galleryTitle, '')}
      <div class="gallery-grid">
${gallery.map((label, i) => `        <figure class="tile reveal">
          <div class="tile-art" role="img" aria-label="${esc(label)} — ${esc(name)}">${esc(monogram)}</div>
          <figcaption>${esc(label)}</figcaption>
        </figure>`).join('\n')}
      </div>
    </div>
  </section>` : '';

  const testimonialsHtml = sections.testimonials ? `
  <section class="section" id="reviews" aria-labelledby="reviews-title">
    <div class="container">
${sectionHead('reviews', industry.testimonialsTitle, '')}
      <div class="grid">
${testimonials.map((t) => `        <blockquote class="reveal">
          <p>“${esc(t.q)}”</p>
          <footer><strong>${esc(t.n)}</strong> · ${esc(t.r)}</footer>
        </blockquote>`).join('\n')}
      </div>
    </div>
  </section>` : '';

  const pricingHtml = sections.pricing ? `
  <section class="section" id="pricing" aria-labelledby="pricing-title">
    <div class="container">
${sectionHead('pricing', industry.pricingTitle, 'No hidden extras — the number we quote is the number you pay.')}
      <div class="pricing-grid">
${industry.pricing.map((p) => `        <article class="card price-card reveal${p.featured ? ' featured' : ''}">
          <h3>${esc(p.name)}</h3>
          <p class="price">${esc(p.price)}</p>
          <p class="price-note">${esc(p.note)}</p>
          <ul>
${p.features.map((f) => `            <li>${esc(f)}</li>`).join('\n')}
          </ul>
          <a class="btn ${p.featured ? '' : 'btn-ghost'}" href="#contact">Start with ${esc(p.name)}</a>
        </article>`).join('\n')}
      </div>
    </div>
  </section>` : '';

  const faqHtml = sections.faq ? `
  <section class="section" id="faq" aria-labelledby="faq-title">
    <div class="container">
${sectionHead('faq', industry.faqTitle, '')}
      <div class="faq-list">
${industry.faqs.map((f) => `        <details class="reveal">
          <summary>${esc(f.q)}</summary>
          <p>${esc(f.a)}</p>
        </details>`).join('\n')}
      </div>
    </div>
  </section>` : '';

  const accountHtml = advice.auth ? `
  <section class="section" id="account" aria-labelledby="account-title">
    <div class="container">
${sectionHead('account', 'Your account', 'Sign in or create an account. Passwords are hashed server-side — never stored in plain text.')}
      <div class="form-wrap">
        <form class="form reveal" data-auth-form="login" action="/api/auth/login" method="post">
          <h3>Sign in</h3>
          <div class="field">
            <label for="a-email">Email</label>
            <input id="a-email" name="email" type="email" autocomplete="email" required>
          </div>
          <div class="field">
            <label for="a-password">Password</label>
            <input id="a-password" name="password" type="password" autocomplete="current-password" required>
          </div>
          <button class="btn btn-primary" type="submit">Sign in</button>
          <p class="form-status" data-auth-status role="status"></p>
        </form>
        <form class="form reveal" data-auth-form="register" action="/api/auth/register" method="post">
          <h3>Create account</h3>
          <div class="field">
            <label for="r-name">Name</label>
            <input id="r-name" name="name" type="text" autocomplete="name">
          </div>
          <div class="field">
            <label for="r-email">Email</label>
            <input id="r-email" name="email" type="email" autocomplete="email" required>
          </div>
          <div class="field">
            <label for="r-password">Password <span class="hint-inline">(10+ characters)</span></label>
            <input id="r-password" name="password" type="password" autocomplete="new-password" minlength="10" required>
          </div>
          <button class="btn btn-ghost" type="submit">Create account</button>
          <p class="form-status" data-auth-status role="status"></p>
        </form>
      </div>
    </div>
  </section>` : '';

  const contactHtml = sections.contact ? `
  <section class="section" id="contact" aria-labelledby="contact-title">
    <div class="container">
      <div class="form-wrap">
        <div class="reveal">
          <h2 id="contact-title">Get in touch</h2>
          <p>Tell us what you need and we will reply within one business day. Prefer email? Write to <a href="mailto:${esc(email)}">${esc(email)}</a>.</p>
        </div>
        <form class="form reveal" data-contact-form action="/contact" method="post">
          <div class="field">
            <label for="f-name">Your name</label>
            <input id="f-name" name="name" type="text" autocomplete="name" required>
          </div>
          <div class="field">
            <label for="f-email">Email</label>
            <input id="f-email" name="email" type="email" autocomplete="email" required>
          </div>
          <div class="field">
            <label for="f-message">How can we help?</label>
            <textarea id="f-message" name="message" required></textarea>
          </div>
          <div class="hp" aria-hidden="true">
            <label>Company website <input name="company_website" type="text" tabindex="-1" autocomplete="off"></label>
          </div>
          <button class="btn btn-primary" type="submit">Send message</button>
          <p class="form-status" data-form-status role="status"></p>
        </form>
      </div>
    </div>
  </section>` : '';

  const indexHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="theme-color" content="${palette.bg}">
  <link rel="canonical" href="https://example.com/">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="https://example.com/">
  <meta name="twitter:card" content="summary">
  <link rel="icon" href="${faviconUri(palette, name)}">
  <link rel="stylesheet" href="styles.css">
  <script type="application/ld+json">
${jsonLd(brief, name, tagline)}
  </script>
</head>
<body>
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="site-header">
    <div class="container header-row">
      <a class="brand" href="#top" aria-label="${esc(name)} — home"><span class="brand-mark" aria-hidden="true">${esc(monogram)}</span>${esc(name)}</a>
      <button class="nav-toggle" type="button" data-nav-toggle aria-expanded="false" aria-controls="site-nav">Menu</button>
      <nav class="nav" id="site-nav" aria-label="Primary">
${navLinks.map(([href, label]) => `        <a href="${href}">${esc(label)}</a>`).join('\n')}
      </nav>
    </div>
  </header>
  <main id="main">
    <section class="hero" id="top" aria-labelledby="hero-title">
      <div class="container hero-grid">
        <div>
          <p class="eyebrow">${esc(industry.eyebrow)}${city ? ` · ${esc(city)}` : ''}</p>
          <h1 id="hero-title">${esc(tagline)}</h1>
          <p class="hero-sub">${esc(description)}</p>
          <div class="hero-actions">
            ${sections.contact ? '<a class="btn btn-primary" href="#contact">Get in touch</a>' : ''}
            ${sections.services ? `<a class="btn btn-ghost" href="#${servicesId}">${esc(industry.servicesTitle)}</a>` : ''}
          </div>
        </div>
        <div class="hero-art reveal" role="img" aria-label="Brand artwork for ${esc(name)}"><span aria-hidden="true">${esc(monogram)}</span></div>
      </div>
    </section>
${servicesHtml}
${galleryHtml}
${testimonialsHtml}
${pricingHtml}
${faqHtml}
${accountHtml}
${contactHtml}
  </main>
  <footer class="site-footer">
    <div class="container footer-row">
      <p>© <span data-year>2026</span> ${esc(name)}. All rights reserved.</p>
      <nav aria-label="Footer">
        <a href="mailto:${esc(email)}">Email</a>
        <a href="#top">Back to top</a>
      </nav>
    </div>
  </footer>
  <script src="script.js" defer></script>
</body>
</html>
`;

  const backendReadmeSection = advice.needsBackend ? `
## Backend & database (included)

${adviceSummary(advice)}

Setup: see \`server/README.md\` — copy \`server/.env.example\` to \`server/.env\`, set a long random \`JWT_SECRET\` (\`openssl rand -hex 32\`) and your database connection string, install dependencies, initialise the database, start the API. Secrets stay server-side; \`.env\` is gitignored. Passwords are hashed with Argon2id; sessions are httpOnly cookies; every query is parameterized.
` : '';

  const siteReadme = `# ${name} — website

Generated with [SiteForge](https://github.com/Harshit-3114/site-forge). Edit \`index.html\` for content; colours, type and spacing live in \`styles.css\` as tokens (\`:root\` at the top of the file).

## Deploy (pick one)

- **Netlify / Cloudflare Pages** — drag this folder onto the deploy page. \`_headers\` applies the security headers automatically.
- **Vercel** — \`vercel.json\` carries the same headers. Run \`vercel deploy\` in this folder.
- **GitHub Pages** — push to a repo and enable Pages. Note: Pages ignores \`_headers\`/\`vercel.json\`, so add a CSP \`<meta>\` tag if you need one there.

## Before launch — checklist

- [ ] Replace \`https://example.com\` (canonical, sitemap, robots.txt) with your real domain.
- [ ] Wire the contact form: point \`script.js\` at Web3Forms/Formspree/your API. Keep the honeypot field (\`company_website\`) — it stops spam bots silently.
- [ ] Replace gallery tiles and hero artwork with real photos (add width/height attributes to avoid layout shift).
- [ ] Run it through a security/SEO audit (e.g. web-auditor) and aim for zero high-severity findings.

## Security posture baked in

${SECURITY_NOTES.map((n) => `- ${n}`).join('\n')}
${backendReadmeSection}`;

  const files = {
    'index.html': indexHtml,
    'styles.css': cssFor(palette),
    'script.js': siteScript(advice),
    '_headers': netlifyHeadersFile(),
    'vercel.json': vercelHeadersFile(),
    'sitemap.xml': `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <!-- Replace example.com with your domain, and update lastmod on every deploy. -->
  <url>
    <loc>https://example.com/</loc>
    <lastmod>2026-01-01</lastmod>
  </url>
</urlset>
`,
    'robots.txt': `User-agent: *
Allow: /

Sitemap: https://example.com/sitemap.xml
`,
    'README.md': siteReadme,
  };

  if (advice.needsBackend) {
    Object.assign(files, backendFiles(advice));
    files['.gitignore'] = 'node_modules/\n.env\n*.db\n__pycache__/\n.venv/\n';
  }
  return files;
}

/** Inline CSS/JS into the HTML so the builder can preview via srcdoc. */
export function inlineForPreview(files) {
  let html = files['index.html'] ?? '';
  if (files['styles.css']) {
    html = html.replace(
      '<link rel="stylesheet" href="styles.css">',
      `<style>\n${files['styles.css']}\n</style>`,
    );
  }
  if (files['script.js']) {
    html = html.replace(
      '<script src="script.js" defer></script>',
      `<script>\n${files['script.js']}\n</script>`,
    );
  }
  return html;
}
