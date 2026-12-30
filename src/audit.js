// Site audit over a generated file map.
//
// The same categories and instincts as the web-auditor CLI (SEO,
// UX/accessibility, security, performance), adapted to run on files
// instead of a live crawl: no network, no browser, instant feedback
// while building. Every check is pass/fail with a severity; failures
// cost points (high 15, medium 8, low 4) off a 100-point score.

const PENALTY = { high: 15, medium: 8, low: 4 };

function tagsOf(html, tag) {
  return [...html.matchAll(new RegExp(`<${tag}\\b([^>]*)>`, 'gi'))].map((m) => m[1]);
}

function attr(tagAttrs, name) {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tagAttrs);
  return m ? m[1] : null;
}

export function auditSite(files) {
  const html = files['index.html'] ?? '';
  const headersText = `${files._headers ?? ''}\n${files['vercel.json'] ?? ''}`;
  const checks = [];
  const add = (category, id, label, severity, passed, detail) => {
    checks.push({ category, id, label, severity, passed, detail });
  };

  // ---------- SEO ----------
  add('SEO', 'doctype', 'HTML5 doctype declared', 'medium', /^<!doctype html>/i.test(html.trim()), 'Add <!DOCTYPE html> as the first line.');
  add('SEO', 'lang', 'Document language declared', 'medium', /<html[^>]+lang=/i.test(html), 'Add lang="en" (or your language) to <html> for screen readers and search engines.');

  const title = (/<title>([^<]*)<\/title>/i.exec(html)?.[1] ?? '').trim();
  add('SEO', 'title', 'Title tag present', 'high', title.length > 0, 'Every page needs a unique title.');
  add('SEO', 'title-length', 'Title length 10–60 characters', 'low', title.length >= 10 && title.length <= 60, `Title is ${title.length} characters — aim for 10–60.`);

  const metaDesc = attr(tagsOf(html, 'meta').find((t) => /name="description"/i.test(t)) ?? '', 'content') ?? '';
  add('SEO', 'meta-description', 'Meta description present', 'medium', metaDesc.length > 0, 'Used in search snippets and link previews.');
  add('SEO', 'meta-description-length', 'Meta description 50–160 characters', 'low', metaDesc.length >= 50 && metaDesc.length <= 160, `Description is ${metaDesc.length} characters — aim for 50–160.`);

  add('SEO', 'viewport', 'Viewport meta tag', 'high', tagsOf(html, 'meta').some((t) => /name="viewport"/i.test(t)), 'Without it, mobile rendering breaks.');
  add('SEO', 'canonical', 'Canonical URL set', 'medium', tagsOf(html, 'link').some((t) => /rel="canonical"/i.test(t)), 'Prevents duplicate-content ambiguity. Replace example.com with your domain before launch.');
  add('SEO', 'og', 'Open Graph title & description', 'medium', /property="og:title"/i.test(html) && /property="og:description"/i.test(html), 'Controls how links unfurl when shared.');

  let jsonLdOk = false;
  const ldMatch = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/i.exec(html);
  if (ldMatch) {
    try {
      JSON.parse(ldMatch[1]);
      jsonLdOk = true;
    } catch {
      jsonLdOk = false;
    }
  }
  add('SEO', 'json-ld', 'Valid structured data (JSON-LD)', 'low', jsonLdOk, 'Parseable LocalBusiness schema helps local search.');

  // ---------- UX & accessibility ----------
  const h1Count = (html.match(/<h1\b/gi) ?? []).length;
  add('UX & Accessibility', 'single-h1', 'Exactly one H1', 'medium', h1Count === 1, `Found ${h1Count} H1 elements — every page needs exactly one.`);

  const headingLevels = [...html.matchAll(/<h([1-6])\b/gi)].map((m) => Number(m[1]));
  let skipped = false;
  for (let i = 1; i < headingLevels.length; i++) {
    if (headingLevels[i] - headingLevels[i - 1] > 1) skipped = true;
  }
  add('UX & Accessibility', 'heading-order', 'Heading levels never skip', 'medium', !skipped, 'An h1 jumping straight to h3 breaks the document outline for screen readers.');

  const imgs = tagsOf(html, 'img');
  add('UX & Accessibility', 'img-alt', 'All images have alt text', 'high', imgs.every((t) => attr(t, 'alt') !== null), 'Screen readers and SEO both rely on alt text.');
  add('UX & Accessibility', 'img-dimensions', 'Images declare width/height (no CLS)', 'medium', imgs.every((t) => attr(t, 'width') !== null && attr(t, 'height') !== null), 'Missing dimensions cause layout shift while images load.');

  const inputIds = tagsOf(html, 'input')
    .map((t) => attr(t, 'id'))
    .filter(Boolean)
    .filter((id) => !/company/i.test(id));
  const labelFors = new Set([...html.matchAll(/<label[^>]+for="([^"]+)"/gi)].map((m) => m[1]));
  add('UX & Accessibility', 'form-labels', 'Every form input has a label', 'high', inputIds.every((id) => labelFors.has(id)), 'Unlabelled inputs fail accessibility checks and confuse users.');

  add('UX & Accessibility', 'skip-link', 'Skip-to-content link', 'low', /class="skip-link"/.test(html), 'Keyboard users should bypass the navigation.');
  const landmarks = /<header\b/i.test(html) && /<main\b/i.test(html) && /<footer\b/i.test(html);
  add('UX & Accessibility', 'landmarks', 'Semantic landmarks (header/main/footer)', 'medium', landmarks, 'Landmarks let assistive technology navigate the page structure.');

  // ---------- Security ----------
  add('Security', 'csp', 'Content-Security-Policy ships with the site', 'high', /content-security-policy/i.test(headersText), 'The generated _headers / vercel.json must set a CSP that allows only self scripts and styles.');
  add('Security', 'hsts', 'HSTS header set', 'medium', /strict-transport-security/i.test(headersText), 'Forces HTTPS for two years (with preload).');
  add('Security', 'nosniff', 'X-Content-Type-Options: nosniff', 'medium', /x-content-type-options/i.test(headersText), 'Stops MIME-type sniffing attacks.');
  add('Security', 'frame-protection', 'Clickjacking protection (frame-ancestors / X-Frame-Options)', 'medium', /frame-ancestors/i.test(headersText) || /x-frame-options/i.test(headersText), 'Prevents your site being embedded in a hostile frame.');
  add('Security', 'honeypot', 'Contact form honeypot present', 'medium', /name="company_website"/.test(html), 'A hidden field bots fill and humans never see — silent spam filter.');
  add('Security', 'no-inline-handlers', 'No inline event handlers', 'high', !/\son(click|load|error|mouseover|input|submit)\s*=/i.test(html), 'Inline handlers widen XSS surface and break under a strict CSP.');
  add('Security', 'no-js-hrefs', 'No javascript: links', 'high', !/href="javascript:/i.test(html), 'javascript: URLs are an XSS smell and fail CSPs.');

  const blankTargets = tagsOf(html, 'a').filter((t) => /target="_blank"/i.test(t));
  add(
    'Security',
    'noopener',
    'target="_blank" links carry rel="noopener"',
    'medium',
    blankTargets.every((t) => /rel="[^"]*noopener/i.test(t)),
    'Without noopener, the new page can script-control your tab (reverse tabnapping).',
  );

  add('Security', 'charset', 'Charset declared', 'medium', /<meta[^>]+charset=/i.test(html), 'Prevents charset-confusion XSS.');

  // ---------- Performance ----------
  add('Performance', 'favicon', 'Favicon present', 'low', tagsOf(html, 'link').some((t) => /rel="[^"]*icon/i.test(t)), 'A favicon finishes the tab and the bookmark.');
  const externalResources = [
    ...tagsOf(html, 'script').map((t) => attr(t, 'src')),
    ...tagsOf(html, 'link')
      .filter((t) => /rel="stylesheet"/i.test(t))
      .map((t) => attr(t, 'href')),
    ...imgs.map((t) => attr(t, 'src')),
  ].filter((src) => src && /^https?:\/\//i.test(src));
  add('Performance', 'no-external-resources', 'No third-party scripts/styles/images', 'medium', externalResources.length === 0, `${externalResources.length} external resource(s) — every one is a DNS+TLS cost and a supply-chain risk.`);
  add('Performance', 'defer', 'Scripts deferred or at end of body', 'low', tagsOf(html, 'script').every((t) => /defer/i.test(t) || attr(t, 'type') === 'application/ld+json' || !attr(t, 'src')), 'Render-blocking scripts delay first paint.');
  add('Performance', 'no-inline-style-tag', 'Styles in an external stylesheet', 'low', !/<style[\s>]/i.test(html), 'External CSS caches across pages and keeps the CSP strict. (The builder preview inlines styles; exported files do not.)');

  const failed = checks.filter((c) => !c.passed);
  const penalty = failed.reduce((sum, c) => sum + (PENALTY[c.severity] ?? 0), 0);
  const score = Math.max(0, 100 - penalty);

  const byCategory = {};
  for (const c of checks) {
    byCategory[c.category] ??= { total: 0, passed: 0 };
    byCategory[c.category].total++;
    if (c.passed) byCategory[c.category].passed++;
  }

  return { score, checks, failed, byCategory };
}
