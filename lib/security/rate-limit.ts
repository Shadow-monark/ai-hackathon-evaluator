/**
 * In-memory sliding-window rate limiter to mitigate brute-force and submission floods.
 */

interface BucketEntry {
  timestamps: number[];
}

const buckets = new Map<string, BucketEntry>();

export function getClientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "local-client";
}

export function checkRateLimit(params: {
  scope: string;
  key: string;
  maxRequests: number;
  windowMs: number;
}): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const now = Date.now();
  const compositeKey = `${params.scope}:${params.key}`;
  const cutoff = now - params.windowMs;
  const entry = buckets.get(compositeKey) ?? { timestamps: [] };
  entry.timestamps = entry.timestamps.filter((ts) => ts > cutoff);

  if (entry.timestamps.length >= params.maxRequests) {
    const oldest = entry.timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + params.windowMs - now) / 1000));
    buckets.set(compositeKey, entry);
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  entry.timestamps.push(now);
  buckets.set(compositeKey, entry);
  return {
    allowed: true,
    remaining: Math.max(0, params.maxRequests - entry.timestamps.length),
    retryAfterSec: 0,
  };
}

export function resetRateLimitsForTest(): void {
  buckets.clear();
}
