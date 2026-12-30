// Secure by construction.
//
// Every generated site ships its hardening as files, not advice:
// a Content-Security-Policy and the standard security headers for
// both Netlify (_headers) and Vercel (vercel.json). The generated
// pages themselves follow the companion rules enforced by audit.js:
// external scripts only from 'self' (so no unsafe-inline anywhere),
// honeypot field on the contact form, rel="noopener" on any
// target="_blank" link, charset always declared.

export function contentSecurityPolicy() {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    'upgrade-insecure-requests',
  ].join('; ');
}

export function securityHeaders() {
  return [
    ['Content-Security-Policy', contentSecurityPolicy()],
    ['Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload'],
    ['X-Content-Type-Options', 'nosniff'],
    ['X-Frame-Options', 'DENY'],
    ['Referrer-Policy', 'strict-origin-when-cross-origin'],
    ['Permissions-Policy', 'camera=(), microphone=(), geolocation=()'],
  ];
}

/** Netlify / Cloudflare Pages format. */
export function netlifyHeadersFile() {
  const lines = ['/*'];
  for (const [key, value] of securityHeaders()) lines.push(`  ${key}: ${value}`);
  return `${lines.join('\n')}\n`;
}

/** Vercel format. */
export function vercelHeadersFile() {
  return JSON.stringify(
    {
      headers: [
        {
          source: '/(.*)',
          headers: securityHeaders().map(([key, value]) => ({ key, value })),
        },
      ],
    },
    null,
    2,
  ) + '\n';
}

/** Short human notes used in the generated README and the audit panel. */
export const SECURITY_NOTES = [
  'CSP allows scripts and styles from your own origin only — no inline script, no CDN.',
  'HSTS preloads HTTPS for two years; X-Content-Type-Options stops MIME sniffing.',
  'The contact form carries a hidden honeypot field; bots fill it, humans never see it.',
  'frame-ancestors none + X-Frame-Options DENY block clickjacking embeds.',
];
