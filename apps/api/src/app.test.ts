import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";

describe("buildApp error handler", () => {
  it("our error handler runs on a route registered after the app is built, and hides the cause", async () => {
    const app = await buildApp();
    app.get("/boom", async () => {
      throw new Error("secret internal detail");
    });
    const res = await app.inject({ method: "GET", url: "/boom" });
    expect(res.statusCode).toBe(500);
    const body = res.json();
    // Only our handler produces this shape; Fastify's own default is {statusCode, error: "Internal Server Error", message}.
    expect(body.error).toBe("internal_error");
    // The cause is only ever sent outside production, and never in the message people read.
    expect(body.message).toBe("Something went wrong. Please try again.");
    await app.close();
  });

  it("a malformed JSON body is the caller's mistake: a 400, not a server error", async () => {
    const app = await buildApp();
    const res = await app.inject({ method: "POST", url: "/v1/orgs", headers: { "content-type": "application/json" }, payload: "{not valid json" });
    expect(res.statusCode).toBe(400);
    await app.close();
  });
});
