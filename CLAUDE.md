# Instructions for a coding agent working in this repo

This is a **starter** for multi-tenant SaaS products. The platform console, client console, sign-in, plans and payments, LLM integrations, alerts and error handling already exist. Your job in a project built from it is to add the **product's own features**, not to rebuild those.

## First, work out where the project is

1. Read `README.md`, then `docs/NEXT_STEPS.md`. It is a checklist from setup to launch. Ask the user which step they are on if the repo does not make it clear (is there a `.env`? are migrations applied? has `Ask AI` been deleted?).
2. If setup is not finished, follow `docs/SETUP.md` and do not start features yet.
3. For a feature, follow `docs/EXTENDING.md`: migration with row-level security, row types, API route with tests, page, nav entry. `apps/api/src/routes/askAi.ts` and `apps/web/src/app/(dashboard)/ask-ai/` are the worked example.

## Rules

- **Never create a table without row-level security** and policies using `can_read_project` / `can_write_project` / `can_admin_org`. Put them in the same migration.
- Routes read and write through `req.supabase` (as the signed-in person). Use `createAdminClient()` only for work no person could do, and check permission first (`requireProjectWrite`).
- Never return a stored secret from the API; return a masked hint. Never put a secret in `NEXT_PUBLIC_*`.
- Credits: `reserveMessageQuota` before the work, `refundMessageQuota` if it fails.
- Errors: send `{ error, message }` with a plain-words message; the envelope adds the rest. Do not leak provider or database error text to the browser.
- Do not touch `0001`–`0007` migrations once applied to a real database: add a new numbered migration instead.
- After changing `packages/*`, run `pnpm -r build` (the apps import their built output).
- Before finishing: `pnpm -r build`, `pnpm -r test`, `pnpm --filter @app/web exec next lint`. The web build needs `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `NEXT_PUBLIC_API_URL` set (any placeholder values).
- Write tests for new routes and logic (vitest; `apps/api/src/test/supabaseMock.ts` fakes the database).

## Do not

- Do not rewrite the platform console, billing, auth, push or error handling unless asked.
- Do not claim the migrations work until they have been run on a real database; the starter's authors could not run them.
- Do not commit `.env` or any key.

## When you finish a task

Say what you changed and what the user should do next: which migration to apply (`npx supabase db push --linked` from `packages/db`), which env vars to set, what to redeploy, and which unchecked item in `docs/NEXT_STEPS.md` comes next.
