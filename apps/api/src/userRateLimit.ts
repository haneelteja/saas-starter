import type { FastifyReply, FastifyRequest } from "fastify";
import { getRedis } from "./redis.js";

/**
 * Fixed-window counters for actions that are expensive or abusable per
 * *actor* (user, org) rather than per IP — creating orgs, sending invites,
 * emailing test reports. Redis-backed when REDIS_URL is set (shared across
 * instances and restarts); in-memory otherwise (tests, local dev).
 *
 * Fails open on a Redis error: a cache outage shouldn't take these features
 * down, and the global per-IP limiter (app.ts) still applies.
 */
const memory = new Map<string, { count: number; resetAt: number }>();

async function hit(key: string, windowSeconds: number): Promise<number> {
  if (process.env.REDIS_URL) {
    try {
      // One atomic step (the count and its expiry together), and never longer than a second: a Redis outage lets the
      // request through instead of hanging it.
      const redis = getRedis();
      const run = redis.multi().incr(key).expire(key, windowSeconds, "NX").exec();
      const res = await Promise.race([run, new Promise<null>((resolve) => setTimeout(() => resolve(null), 1000))]);
      const count = Number(res?.[0]?.[1]);
      return Number.isFinite(count) ? count : 0;
    } catch {
      return 0;
    }
  }
  const now = Date.now();
  const cur = memory.get(key);
  if (!cur || cur.resetAt <= now) {
    memory.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return 1;
  }
  cur.count += 1;
  return cur.count;
}

export interface ActorLimit {
  /** Stable action name, e.g. "create_org". */
  action: string;
  /** Who is being limited, e.g. `user:${id}` or `org:${id}`. */
  actor: string;
  max: number;
  windowSeconds: number;
}

/** Applies every limit; on the first one exceeded sends a 429 and returns false. */
export async function enforceActorLimits(req: FastifyRequest, reply: FastifyReply, limits: ActorLimit[]): Promise<boolean> {
  for (const l of limits) {
    const count = await hit(`rl:${l.action}:${l.actor}`, l.windowSeconds);
    if (count > l.max) {
      reply.code(429).send({
        error: "rate_limited",
        message: "Too many requests for this action. Please try again later.",
        timestamp: new Date().toISOString(),
        requestId: req.id,
      });
      return false;
    }
  }
  return true;
}

/** Test helper. */
export function resetActorLimitsForTests(): void {
  memory.clear();
}
