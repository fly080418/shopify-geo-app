/**
 * Lightweight in-process sliding-window rate limiter.
 * Used to slow down admin/agency login and waitlist abuse; Cloud Run runs at
 * most a couple of instances so this complements (not replaces) DB-backed caps.
 */
export type RateLimitResult = { allowed: boolean; remaining: number; retryAfterSeconds: number };

export class MemoryRateLimiter {
  private buckets = new Map<string, number[]>();
  private readonly maxKeys: number;

  constructor(maxKeys = 5000) {
    this.maxKeys = maxKeys;
  }

  consume(key: string, limit: number, windowMs: number, now = Date.now()): RateLimitResult {
    if (limit <= 0 || windowMs <= 0) return { allowed: true, remaining: limit, retryAfterSeconds: 0 };
    const cutoff = now - windowMs;
    let hits = this.buckets.get(key);
    if (hits) {
      hits = hits.filter((t) => t > cutoff);
    } else {
      hits = [];
    }
    if (hits.length >= limit) {
      this.buckets.set(key, hits);
      const retryMs = Math.max(1, (hits[0] ?? now) + windowMs - now);
      return { allowed: false, remaining: 0, retryAfterSeconds: Math.ceil(retryMs / 1000) };
    }
    hits.push(now);
    this.buckets.delete(key);
    this.buckets.set(key, hits);
    if (this.buckets.size > this.maxKeys) {
      const oldest = this.buckets.keys().next().value;
      if (oldest !== undefined) this.buckets.delete(oldest);
    }
    return { allowed: true, remaining: limit - hits.length, retryAfterSeconds: 0 };
  }

  reset(key?: string): void {
    if (key !== undefined) this.buckets.delete(key);
    else this.buckets.clear();
  }

  size(): number {
    return this.buckets.size;
  }
}

/** Shared limiter for admin/agency login attempts (per instance). */
export const authLoginLimiter = new MemoryRateLimiter(2000);
