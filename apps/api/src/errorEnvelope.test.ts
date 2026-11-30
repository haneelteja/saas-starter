import { describe, expect, it } from "vitest";
import Fastify from "fastify";
import { errorCodeFor, registerErrorEnvelope } from "./errorEnvelope.js";

describe("errorCodeFor", () => {
  it("uses the route's own word in capitals, or the status", () => {
    expect(errorCodeFor(400, "validation_error")).toBe("API_VALIDATION_ERROR");
    expect(errorCodeFor(403, "forbidden")).toBe("API_FORBIDDEN");
    expect(errorCodeFor(500, "internal_error")).toBe("API_INTERNAL_ERROR");
    expect(errorCodeFor(404, "Not Found")).toBe("API_NOT_FOUND");
    expect(errorCodeFor(418, undefined)).toBe("API_REQUEST_FAILED");
  });
});

describe("error envelope", () => {
  const build = async () => {
    const app = Fastify();
    registerErrorEnvelope(app);
    app.get("/ok", async () => ({ status: "ok" }));
    app.get("/bad", async (_req, reply) => reply.code(409).send({ error: "conflict", message: "Taken." }));
    app.get("/keeps", async (_req, reply) => reply.code(402).send({ error: "held", status: "held" }));
    app.get("/text", async (_req, reply) => reply.code(400).type("text/plain").send("plain"));
    return app;
  };

  it("adds the common fields to an error response and keeps the route's own", async () => {
    const res = await (await build()).inject({ url: "/bad" });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ status: "error", errorCode: "API_CONFLICT", error: "conflict", message: "Taken." });
    expect(typeof res.json().timestamp).toBe("string");
    expect(typeof res.json().requestId).toBe("string");
  });

  it("leaves successes, non-JSON bodies and a route's own status alone", async () => {
    const app = await build();
    expect((await app.inject({ url: "/ok" })).json()).toEqual({ status: "ok" });
    expect((await app.inject({ url: "/text" })).body).toBe("plain");
    expect((await app.inject({ url: "/keeps" })).json()).toMatchObject({ status: "held", errorCode: "API_HELD" });
  });

  it("answers an unknown route with a message and a code", async () => {
    const res = await (await build()).inject({ url: "/nope" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ status: "error", errorCode: "API_NOT_FOUND" });
  });
});
