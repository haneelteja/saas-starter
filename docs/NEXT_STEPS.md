# Next steps: from this starter to your product

Work through this list in order. Each step says where to look. Tick things off in your own copy as you go.

## A. Get it running (about an hour) — see [SETUP.md](SETUP.md)

- [ ] Create the Supabase project and apply the schema (`npx supabase db push --linked` from `packages/db`). The migrations were assembled from a working app but never run when this starter was made: if one fails, fix that file and carry on.
- [ ] Set up sign-in (email, and Google if wanted) and the redirect URLs in Supabase.
- [ ] Fill in the environment (`.env.example`), generate `CREDENTIAL_VAULT_MASTER_KEY` and the VAPID keys, and run the three apps locally.
- [ ] Make yourself a platform admin (the SQL in SETUP.md, step 4).
- [ ] Configure the platform in `/platform/configurations`: Easebuzz keys, plans and prices, platform email wording, optional platform AI key.
- [ ] Deploy: web on Vercel, API and worker on Render (`render.yaml`). Add uptime monitors for the API `/health`, worker `/` and worker `/tick`.
- [ ] Run the checks at the end of SETUP.md (second account gets a trial, AI key connects, Ask AI works, a test payment adds credits, a test alert arrives).

## B. Make it yours (first day)

- [ ] **Name and look:** set `APP_NAME`, `APP_TAGLINE` (API, worker) and `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_APP_TAGLINE`, `NEXT_PUBLIC_CONTACT_EMAIL` (web). Replace the icon (`apps/web/src/app/icon.svg`, the shapes in `apps/web/src/app/pwa-icon/[size]/route.tsx`, and `LogoMark.tsx`). Brand colours are the CSS variables at the top of `apps/web/src/app/globals.css`.
- [ ] **Package scope:** `@app/*` is a placeholder. Rename it everywhere if you want (`@app/` search and replace, then `pnpm install`).
- [ ] **What you sell:** the plan allowance is counted in "credits". Rename the word in the web app (search "credits") and set the plan sizes and prices in the console. Prices are in rupees (`price_inr`); change the currency in `apps/web/src/lib/useBilling.ts` (`formatInr`) and the gateway code if you leave India.
- [ ] **Legal:** replace `apps/web/src/app/privacy/page.tsx` and `terms/page.tsx` with real text, reviewed.
- [ ] **Emails:** edit the Supabase email templates (`packages/db/supabase/templates`, subjects in `config.toml`), and the welcome email steps in `apps/api/src/platformEmail.ts`.
- [ ] **Delete the example:** `apps/api/src/routes/askAi.ts` (+ test, + its registration in `app.ts`), `apps/web/src/app/(dashboard)/ask-ai/` and its entry in `apps/web/src/lib/nav.ts`, once you have copied what you need from it.
- [ ] **Roles:** decide whether `viewer` and `project_viewer` fit your product. The roles and policies are in `0001_baseline.sql`.

## C. Build your features — see [EXTENDING.md](EXTENDING.md)

For each feature, in this order:

1. A migration with the table and its row-level security (`can_read_project` / `can_write_project`).
2. Row types in `packages/db/src/database.types.ts` and `apps/web/src/lib/types.ts`.
3. API routes in `apps/api/src/routes/`, registered in `app.ts`, with tests (copy the style of `askAi.test.ts`).
4. Pages under `apps/web/src/app/(dashboard)/` and an entry in `lib/nav.ts`.
5. If it uses credits: `reserveMessageQuota` before the work, `refundMessageQuota` if it fails.
6. If it should be switched on per customer: a line in `ORG_FEATURES` (`packages/core/src/features.ts`).
7. If it needs background work or alerts: the worker tick (`apps/worker/src/index.ts`), `pushBilling.ts` as the alert pattern.

## D. Before real customers

- [ ] Test payments end to end in Easebuzz Test mode, then Live (one real small payment).
- [ ] Read through every migration once with your own product in mind; add indexes for your own queries.
- [ ] Set `SENTRY_DSN`; check the logs show request ids on errors.
- [ ] Decide your domain before many people install the app (installs and alerts belong to one address).
- [ ] Back up the Supabase database and keep `CREDENTIAL_VAULT_MASTER_KEY` in a password manager (losing it makes saved customer keys unreadable).
- [ ] Re-run `pnpm -r build && pnpm -r test` and `node scripts/find-dead-exports.mjs` before each release.

## Known limits of this starter

- The migrations have not been run by the people who built the starter (no database was available): treat the first run as part of setup.
- Payments are Easebuzz only (India). Another gateway means replacing `apps/api/src/easebuzz.ts` and the checkout and callback routes in `routes/billing.ts`.
- Integrations are LLM providers only; see EXTENDING.md to add other kinds.
- The `/design` page (UI kit) is for developers: remove it from `nav.ts` for production.
