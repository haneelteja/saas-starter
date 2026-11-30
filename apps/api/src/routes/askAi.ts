import { randomUUID } from "node:crypto";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { createAdminClient, holdOrgSends, refundMessageQuota, reserveMessageQuota } from "@app/db";
import { getAiCompleter } from "@app/providers";
import { estimateTokens, getAiConnections, selectProviderAndModel } from "../aiRouter.js";
import { checkAiUsageLimit, recordAiUsage } from "../aiUsage.js";
import { requireProjectWrite } from "../authz.js";
import { sendDbError } from "../errors.js";
import { enforceActorLimits } from "../userRateLimit.js";

const input = z.object({ prompt: z.string().trim().min(1).max(4000) });

/**
 * A complete, small example of a feature built on the starter. Copy this file as the pattern for your own:
 *
 *  1. Who may do it: the project is read as the signed-in person (row-level security), so someone without access gets a 404; spending credits also needs write access (an owner or admin).
 *  2. How often: a per-person rate limit.
 *  3. Credits: one unit is taken from the organization's plan BEFORE the work, atomically and once (the message id makes
 *     a retry safe). If the plan is used up or has ended, usage is put on hold, which also raises the "needs attention"
 *     notice and the alert. If the work then fails, the unit is given back.
 *  4. The work: the organization's own LLM key (or the platform's, if offered), the best model for the task.
 *  5. Usage is recorded for the platform's per-customer AI allowance.
 */
export const askAiRoutes: FastifyPluginAsync = async (app) => {
  app.post("/projects/:id/ai/ask", async (req, reply) => {
    const { id } = req.params as { id: string };
    const { prompt } = input.parse(req.body);

    const { data: project, error } = await req.supabase.from("projects").select("id, org_id").eq("id", id).maybeSingle();
    if (error) return sendDbError(reply, error);
    if (!project) return reply.code(404).send({ error: "not_found" });
    const orgId = (project as { org_id: string }).org_id;

    // Spending the organization's credits is a change, not a read: owners and admins only (viewers can read, not spend).
    if (!(await requireProjectWrite(req, reply, id))) return reply;
    if (!(await enforceActorLimits(req, reply, [{ action: "ask_ai", actor: `user:${req.userId}`, max: 20, windowSeconds: 60 }]))) return reply;

    const admin = createAdminClient();
    const charge = randomUUID();
    const quota = await reserveMessageQuota(admin, orgId, charge);
    if (quota !== "ok") {
      if (quota === "expired" || quota === "exhausted") await holdOrgSends(admin, orgId, quota);
      const message = quota === "expired" ? "Your plan has ended. Renew it on the Billing page to continue." : quota === "exhausted" ? "You have used all your credits. Choose a plan on the Billing page." : "Usage is on hold. Resume it on the Billing page.";
      return reply.code(402).send({ error: "plan_limit", reason: quota, message });
    }

    // Anything that goes wrong from here gives the credit back.
    const giveBack = async () => {
      if (!(await refundMessageQuota(admin, charge))) req.log.warn({ orgId, charge }, "could not give a credit back");
    };
    try {
      const cap = await checkAiUsageLimit(orgId);
      if (!cap.ok) {
        await giveBack();
        return reply.code(429).send({ error: "ai_limit", message: `This organization has used its ${cap.limit} AI calls for the month.` });
      }
      const connections = await getAiConnections(admin, orgId);
      if (!connections.length) {
        await giveBack();
        return reply.code(400).send({ error: "no_ai", message: "Connect an AI provider under Organization first." });
      }
      const maxTokens = 800;
      const picked = await selectProviderAndModel(admin, connections, "copilot_chat", estimateTokens(prompt, maxTokens));
      const complete = getAiCompleter(picked.provider);
      if (!complete) {
        await giveBack();
        return reply.code(400).send({ error: "no_ai", message: "That AI provider is not supported." });
      }
      const answer = await complete(picked.credentials, { system: "You are a helpful assistant. Answer briefly.", user: prompt, maxTokens });
      await recordAiUsage(orgId, id, req.log);
      return { answer, provider: picked.provider };
    } catch (err) {
      await giveBack();
      req.log.error({ err, projectId: id }, "ask-ai failed");
      return reply.code(502).send({ error: "ai_failed", message: "The AI provider could not answer. Your credit was not used. Please try again." });
    }
  });
};
