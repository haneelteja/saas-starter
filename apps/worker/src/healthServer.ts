import { createServer } from "node:http";

/** The scheduler runs every 5 minutes; this much silence means it has stopped. */
export const TICK_STALE_MS = 15 * 60 * 1000;

let lastTickAt = Date.now(); // starting counts as a sign of life, so a fresh start is not reported as stale

/** Called after each scheduler tick finishes. */
export function recordTick(now = Date.now()): void {
  lastTickAt = now;
}

/** Whether the scheduler has ticked recently, and how long ago (seconds). */
export function tickStatus(now = Date.now(), last = lastTickAt): { ok: boolean; secondsSinceTick: number } {
  return { ok: now - last <= TICK_STALE_MS, secondsSinceTick: Math.round((now - last) / 1000) };
}

/**
 * Render's free plan only runs Web Services, which get spun down after 15 min
 * with no inbound HTTP traffic — unlike Background Workers (Starter plan and
 * up), which stay alive with no traffic at all. To run this BullMQ consumer
 * on the free plan, it binds a port and answers health checks like a web
 * service; an external uptime pinger (UptimeRobot/cron-job.org) hits it more
 * often than the 15-min idle window so the process — and the BullMQ workers
 * running inside it — never stops.
 *
 * "/" only says the process is up. "/tick" says the scheduler is actually working: 503 when it has not ticked
 * for 15 minutes, so an uptime monitor pointed at it alerts when sending has silently stopped.
 */
export function startHealthServer() {
  const port = Number(process.env.PORT) || 10000;
  const server = createServer((req, res) => {
    if (req.url?.split("?")[0] === "/tick") {
      const s = tickStatus();
      res.writeHead(s.ok ? 200 : 503, { "content-type": "application/json" });
      res.end(JSON.stringify(s));
      return;
    }
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("ok");
  });
  server.listen(port);
  return server;
}
