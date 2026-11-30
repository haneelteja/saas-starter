import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { decryptCredentials, encryptCredentials, envelopeToRow, loadMasterKey, rowToEnvelope } from "@app/db";
import { AI_PROVIDER_IDS, AI_DEFAULT_MODELS, getConnectionTester, isTransientFailure, listAiModels } from "@app/providers";
import { sendDbError } from "../errors.js";

/**
 * Integrations an organization connects with its own keys: today the LLM providers (Anthropic, OpenAI, Gemini,
 * OpenRouter). Credentials are tested before they are saved, stored encrypted (envelope encryption, see
 * packages/db/src/vault.ts) and never sent back to the browser: only a masked hint. To add another kind of
 * integration (email, storage, a CRM...), add its provider ids and tester in packages/providers, add the kind to
 * `KINDS` below, and render it in the Organization page.
 *
 * Every route runs as the signed-in person (row-level security): provider_connections is readable and writable by
 * organization admins only, so a member without that role gets an empty list or a 403. One set of connections is
 * shared by every project in the organization.
 */
const KINDS = ["ai"] as const;
const PROVIDER_IDS = [...AI_PROVIDER_IDS] as const;

const createConnectionInput = z.object({
  kind: z.enum(KINDS),
  provider: z.enum(PROVIDER_IDS),
  accountLabel: z.string().max(120).optional(),
  credentials: z.record(z.string(), z.string()),
});

const updateCredentialsInput = z.object({
  apiKey: z.string().max(500).optional(),
  // "" or null clears it back to the provider's default model.
  model: z.string().max(200).nullable().optional(),
  // Optional, typed for the admin's own reference. "" or null clears it.
  accountEmail: z.union([z.string().trim().email().max(320), z.literal("")]).nullable().optional(),
});

// Columns safe to return to the browser: never the encrypted credential columns.
const SAFE_COLUMNS = "id, org_id, kind, provider, account_label, connected_by_email, status, needs_reconnect_reason, created_at, updated_at";
const ENVELOPE_COLUMNS = "encrypted_credentials, encryption_iv, encryption_tag, encrypted_dek, dek_iv, dek_tag";

/** "sk-or-v1-…a1b2": enough to tell two keys apart, never enough to use one. */
function maskKey(key: string | undefined): string | null {
  if (!key) return null;
  if (key.length <= 8) return "••••";
  const prefix = key.match(/^[a-z]{2,4}(-[a-z0-9]{1,5}){0,2}-/i)?.[0] ?? "";
  return `${prefix}…${key.slice(-4)}`;
}

function masterKey() {
  return loadMasterKey(process.env.CREDENTIAL_VAULT_MASTER_KEY);
}

function readCredentials(row: object): Record<string, string> {
  try {
    return JSON.parse(decryptCredentials(rowToEnvelope(row as never), masterKey()));
  } catch {
    return {};
  }
}

export const connectionRoutes: FastifyPluginAsync = async (app) => {
  app.get("/orgs/:orgId/connections", async (req, reply) => {
    const { orgId } = req.params as { orgId: string };
    const { data, error } = await req.supabase.from("provider_connections").select(`${SAFE_COLUMNS}, ${ENVELOPE_COLUMNS}`).eq("org_id", orgId).order("created_at");
    if (error) return sendDbError(reply, error);
    // The envelope is read only to derive a masked key and the chosen model; the response never carries it.
    return ((data as Record<string, unknown>[]) ?? []).map((row) => {
      const { encrypted_credentials, encryption_iv, encryption_tag, encrypted_dek, dek_iv, dek_tag, ...safe } = row;
      void encrypted_credentials, encryption_iv, encryption_tag, encrypted_dek, dek_iv, dek_tag;
      const credentials = readCredentials(row);
      return { ...safe, key_hint: maskKey(credentials.apiKey), model: credentials.model || null, account_email: credentials.accountEmail || null };
    });
  });

  // Replace the API key and/or change the model. Only the fields sent change; the rest stay.
  app.patch("/orgs/:orgId/connections/:connId/credentials", async (req, reply) => {
    const { orgId, connId } = req.params as { orgId: string; connId: string };
    const body = updateCredentialsInput.parse(req.body);
    const { data: conn, error } = await req.supabase
      .from("provider_connections")
      .select(`id, kind, provider, account_label, ${ENVELOPE_COLUMNS}`)
      .eq("org_id", orgId)
      .eq("id", connId)
      .maybeSingle();
    if (error) return sendDbError(reply, error);
    if (!conn) return reply.code(404).send({ error: "not_found" });
    const c = conn as unknown as { provider: string; account_label: string | null };

    const credentials = readCredentials(conn);
    const apiKey = body.apiKey?.trim();
    if (apiKey) credentials.apiKey = apiKey;
    if (body.model !== undefined) {
      if (body.model?.trim()) credentials.model = body.model.trim();
      else delete credentials.model;
    }
    if (body.accountEmail !== undefined) {
      if (body.accountEmail) credentials.accountEmail = body.accountEmail;
      else delete credentials.accountEmail;
    }

    const tester = getConnectionTester(c.provider);
    const testResult = tester ? await tester(credentials) : { ok: false, error: "No tester registered for this provider" };
    // A new key that fails its test is not saved, so a typo cannot replace a key that might still work.
    if (apiKey && !testResult.ok) return reply.code(400).send({ error: "test_failed", message: testResult.error ?? "The new key did not work." });

    const envelope = encryptCredentials(JSON.stringify(credentials), masterKey());
    const { data: updated, error: updateErr } = await req.supabase
      .from("provider_connections")
      .update({
        ...envelopeToRow(envelope),
        status: testResult.ok ? "connected" : "needs_reconnect",
        needs_reconnect_reason: testResult.ok ? null : (testResult.error ?? null),
        account_label: testResult.accountLabel ?? c.account_label,
      })
      .eq("id", connId)
      .select(SAFE_COLUMNS)
      .single();
    if (updateErr) return sendDbError(reply, updateErr);
    return { ...updated, key_hint: maskKey(credentials.apiKey), model: credentials.model || null, account_email: credentials.accountEmail || null, testResult };
  });

  // Models a provider offers before any connection exists (the Connect dialog). POST so a typed key never lands in a URL or access log.
  app.post("/orgs/:orgId/ai-models", async (req, reply) => {
    const body = z.object({ provider: z.enum(AI_PROVIDER_IDS), apiKey: z.string().max(500).optional() }).parse(req.body);
    try {
      const models = await listAiModels(body.provider, body.apiKey ? { apiKey: body.apiKey } : {});
      return { models, defaultModel: AI_DEFAULT_MODELS[body.provider] ?? null };
    } catch (err) {
      return reply.code(502).send({ error: "model_list_failed", message: err instanceof Error ? err.message : String(err) });
    }
  });

  // Models the connection's provider offers, for the model picker.
  app.get("/orgs/:orgId/connections/:connId/models", async (req, reply) => {
    const { orgId, connId } = req.params as { orgId: string; connId: string };
    const { data: conn, error } = await req.supabase.from("provider_connections").select(`id, kind, provider, ${ENVELOPE_COLUMNS}`).eq("org_id", orgId).eq("id", connId).maybeSingle();
    if (error) return sendDbError(reply, error);
    const c = conn as unknown as { kind: string; provider: string } | null;
    if (!c || c.kind !== "ai") return reply.code(404).send({ error: "not_found" });
    try {
      const models = await listAiModels(c.provider as never, readCredentials(conn as object));
      return { models, defaultModel: AI_DEFAULT_MODELS[c.provider as keyof typeof AI_DEFAULT_MODELS] ?? null };
    } catch (err) {
      return reply.code(502).send({ error: "model_list_failed", message: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post("/orgs/:orgId/connections", async (req, reply) => {
    const { orgId } = req.params as { orgId: string };
    const body = createConnectionInput.parse(req.body);
    if ("accountEmail" in body.credentials) {
      const email = body.credentials.accountEmail.trim();
      if (!email) delete body.credentials.accountEmail;
      else if (!z.string().email().safeParse(email).success) return reply.code(400).send({ error: "validation_error", message: "Account email is not a valid email address." });
      else body.credentials.accountEmail = email;
    }

    // Tested before saving, so credentials known to be bad are never stored and the screen gets feedback at once.
    const tester = getConnectionTester(body.provider);
    const testResult = tester ? await tester(body.credentials) : { ok: false, error: "No tester registered for this provider" };
    const row = envelopeToRow(encryptCredentials(JSON.stringify(body.credentials), masterKey()));

    const { data, error } = await req.supabase
      .from("provider_connections")
      .insert({
        org_id: orgId,
        connected_by_email: req.userEmail,
        kind: body.kind,
        provider: body.provider,
        account_label: body.accountLabel ?? testResult.accountLabel ?? null,
        status: testResult.ok ? "connected" : "disconnected",
        needs_reconnect_reason: testResult.ok ? null : (testResult.error ?? null),
        ...row,
      })
      .select(SAFE_COLUMNS)
      .single();
    if (error) return sendDbError(reply, error);
    return reply.code(201).send({ ...data, testResult });
  });

  app.post("/orgs/:orgId/connections/:connId/test", async (req, reply) => {
    const { orgId, connId } = req.params as { orgId: string; connId: string };
    const { data: conn, error } = await req.supabase.from("provider_connections").select(`id, kind, provider, account_label, ${ENVELOPE_COLUMNS}`).eq("org_id", orgId).eq("id", connId).maybeSingle();
    if (error) return sendDbError(reply, error);
    if (!conn) return reply.code(404).send({ error: "not_found" });
    const c = conn as unknown as { provider: string; account_label: string | null };
    const tester = getConnectionTester(c.provider);
    if (!tester) return reply.code(400).send({ error: "no_tester", message: "No tester registered for this provider" });

    let credentials: Record<string, string>;
    try {
      credentials = JSON.parse(decryptCredentials(rowToEnvelope(conn as never), masterKey()));
    } catch {
      return reply.code(500).send({ error: "decrypt_failed", message: "Could not decrypt stored credentials" });
    }
    let result: Awaited<ReturnType<typeof tester>>;
    try {
      result = await tester(credentials);
    } catch (err) {
      result = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    // A temporary problem (network, rate limit) is shown to the person testing but must not flip a working account to "needs reconnect".
    const temporaryFailure = !result.ok && isTransientFailure(result.error);
    const { data: updated, error: updateErr } = await req.supabase
      .from("provider_connections")
      .update({
        ...(temporaryFailure ? {} : { status: result.ok ? "connected" : "needs_reconnect", needs_reconnect_reason: result.ok ? null : (result.error ?? null) }),
        account_label: result.accountLabel ?? c.account_label,
      })
      .eq("id", connId)
      .select(SAFE_COLUMNS)
      .single();
    if (updateErr) return sendDbError(reply, updateErr);
    return { ...updated, testResult: result };
  });

  app.delete("/orgs/:orgId/connections/:connId", async (req, reply) => {
    const { orgId, connId } = req.params as { orgId: string; connId: string };
    const { error } = await req.supabase.from("provider_connections").delete().eq("org_id", orgId).eq("id", connId);
    if (error) return sendDbError(reply, error);
    return reply.code(204).send();
  });
};

