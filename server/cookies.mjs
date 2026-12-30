// Cookie framework helpers (pure, testable).
//
// Two cookies:
 //   sf_session — opaque session token, httpOnly (never JS-readable)
//   sf_csrf    — CSRF token, readable by same-origin JS so it can be
//                echoed as the X-CSRF-Token header (double-submit)
//
// Flags: HttpOnly where appropriate, SameSite=Lax, Path=/, Max-Age,
// and Secure whenever the deployment is production/HTTPS. With
// `__Host-` prefixing (secure contexts) browsers additionally require
// Path=/ and no Domain attribute, which we always satisfy.

export const SESSION_COOKIE = 'sf_session';
export const CSRF_COOKIE = 'sf_csrf';
export const CSRF_HEADER = 'x-csrf-token';

/** Parse a Cookie request header into a plain object. */
export function parseCookies(header) {
  const out = {};
  for (const part of String(header ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(value);
      } catch {
        out[key] = value;
      }
    }
  }
  return out;
}

function flags({ secure = false, maxAge = 604800, httpOnly = true, sameSite = 'Lax' } = {}) {
  const parts = ['Path=/', `Max-Age=${Math.round(maxAge)}`, `SameSite=${sameSite}`];
  if (httpOnly) parts.push('HttpOnly');
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/** Set-Cookie value for the session cookie. */
export function sessionCookie(token, { secure = false, maxAge = 604800, hostPrefix = false } = {}) {
  const name = hostPrefix && secure ? `__Host-${SESSION_COOKIE}` : SESSION_COOKIE;
  return `${name}=${encodeURIComponent(token)}; ${flags({ secure, maxAge, httpOnly: true })}`;
}

/** Set-Cookie value for the readable CSRF cookie. */
export function csrfCookie(token, { secure = false, maxAge = 604800, hostPrefix = false } = {}) {
  const name = hostPrefix && secure ? `__Host-${CSRF_COOKIE}` : CSRF_COOKIE;
  return `${name}=${encodeURIComponent(token)}; ${flags({ secure, maxAge, httpOnly: false })}`;
}

/** Clearing cookie value (expired immediately). */
export function clearCookie(name, { hostPrefix = false, secure = false } = {}) {
  const finalName = hostPrefix && secure ? `__Host-${name}` : name;
  return `${finalName}=; ${flags({ secure, maxAge: 0 })}`;
}

/** Read a cookie value by name from a parsed jar or raw header. */
export function cookieValue(source, name) {
  if (!source) return null;
  if (typeof source === 'string') return parseCookies(source)[name] ?? null;
  return source[name] ?? null;
}

/**
 * Double-submit CSRF check: the header token must match the cookie.
 * Accepts plain objects (parsed cookies / headers) for testability.
 */
export function csrfValid(cookies, headers) {
  const fromCookie = cookieValue(cookies, CSRF_COOKIE);
  const fromHeader = headers?.[CSRF_HEADER] ?? headers?.['x-csrf-token'] ?? null;
  if (!fromCookie || !fromHeader) return false;
  const a = String(fromCookie);
  const b = String(fromHeader);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
