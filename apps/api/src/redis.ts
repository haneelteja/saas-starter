import Redis from "ioredis";

let shared: Redis | null = null;

/** One general-purpose Redis connection for small key/value needs in the API
 * (OAuth state nonces, request rate limiting). BullMQ's queue keeps its own
 * connection (schedulerQueue.ts). */
export function getRedis(): Redis {
  if (shared) return shared;
  const url = process.env.REDIS_URL;
  if (!url) throw new Error("REDIS_URL is not set");
  shared = new Redis(url, { maxRetriesPerRequest: null });
  return shared;
}
