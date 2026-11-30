import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";

let app: FastifyInstance;
afterEach(async () => app?.close());

describe("response compression", () => {
  it("compresses a large JSON error body for a browser that accepts it, and keeps the envelope fields", async () => {
    app = await buildApp();
    app.get("/big-error", async (_req, reply) => reply.code(409).send({ error: "conflict", message: "x".repeat(2000) }));
    const res = await app.inject({ method: "GET", url: "/big-error", headers: { "accept-encoding": "gzip" } });
    expect(res.statusCode).toBe(409);
    expect(res.headers["content-encoding"]).toBe("gzip");
    const { gunzipSync } = await import("node:zlib");
    expect(JSON.parse(gunzipSync(res.rawPayload).toString())).toMatchObject({ status: "error", errorCode: "API_CONFLICT" });
  });

  it("leaves small responses alone", async () => {
    app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/health", headers: { "accept-encoding": "gzip" } });
    expect(res.headers["content-encoding"]).toBeUndefined();
  });
});
