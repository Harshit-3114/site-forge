// Rate limiter with pluggable backends.
//
// Default: in-memory sliding windows (per-process — right for local
// dev and single-instance self-hosting).
// Production: set UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
// and limits become shared across instances via Redis (INCR + PTTL
// pipeline). Any Redis failure falls back to the in-memory limiter
// rather than failing open or closed — availability wins, and the
// fallback is still a hard limit per process.

export function createRateLimiter({
  redisUrl = '',
  redisToken = '',
  fetchImpl = fetch,
  now = () => Date.now(),
} = {}) {
  const memory = new Map(); // key -> number[] timestamps
  const useRedis = Boolean(redisUrl && redisToken);

  async function checkMemory(key, limit, windowSec) {
    const t = now();
    const windowMs = windowSec * 1000;
    const hits = (memory.get(key) ?? []).filter((x) => t - x < windowMs);
    hits.push(t);
    memory.set(key, hits);
    const allowed = hits.length <= limit;
    return {
      allowed,
      limit,
      remaining: Math.max(0, limit - hits.length),
      resetAt: new Date((hits[0] ?? t) + windowMs).toISOString(),
      backend: 'memory',
    };
  }

  async function checkRedis(key, limit, windowSec) {
    const redisKey = `rl:${key}`;
    const res = await fetchImpl(`${String(redisUrl).replace(/\/+$/, '')}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${redisToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([['INCR', redisKey], ['PTTL', redisKey]]),
    });
    if (!res.ok) throw new Error(`Redis HTTP ${res.status}`);
    const payload = await res.json();
    const count = Number(payload?.[0]?.result ?? 0);
    let ttlMs = Number(payload?.[1]?.result ?? -1);
    if (count === 1 || ttlMs === -1) {
      // First hit in this window (or a key that lost its TTL): set it.
      await fetchImpl(`${String(redisUrl).replace(/\/+$/, '')}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${redisToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([['EXPIRE', redisKey, String(windowSec)]]),
      });
      ttlMs = windowSec * 1000;
    }
    return {
      allowed: count <= limit,
      limit,
      remaining: Math.max(0, limit - count),
      resetAt: new Date(now() + Math.max(0, ttlMs)).toISOString(),
      backend: 'redis',
    };
  }

  return {
    backend: useRedis ? 'redis' : 'memory',
    async check(key, limit, windowSec) {
      if (useRedis) {
        try {
          return await checkRedis(key, limit, windowSec);
        } catch {
          return checkMemory(key, limit, windowSec);
        }
      }
      return checkMemory(key, limit, windowSec);
    },
  };
}

export function rateLimitHeaders(result) {
  return {
    'X-RateLimit-Limit': String(result.limit),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': result.resetAt,
  };
}
