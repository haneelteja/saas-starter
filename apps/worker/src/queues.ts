import { Queue } from "bullmq";
import { getRedisConnection } from "./redis.js";

/** The repeating "tick" job that runs every background check. Add your own queues here as your features need them. */
export const SCHEDULER_QUEUE = "scheduler";

let schedulerQueue: Queue | null = null;

export function getSchedulerQueue(): Queue {
  schedulerQueue ??= new Queue(SCHEDULER_QUEUE, { connection: getRedisConnection() });
  return schedulerQueue;
}
