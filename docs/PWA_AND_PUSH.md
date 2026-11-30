# Installable app and phone alerts

The web app installs from the browser on Android (and desktop) and can send alerts to a phone. There is no store listing and no native app.

## What people see

- **Install:** Chrome on Android offers "Install app" (also in the bell menu when the browser allows it). The installed app opens full screen on `/dashboard` with the app icon.
- **Alerts:** open the bell menu, tap "Get alerts on this device", allow notifications. "Send a test" checks it. "Choose what you get" sets which alerts they receive, which projects stay quiet, and whether names and details are hidden on the lock screen. One set of choices covers all of a person's devices (`push_preferences`).
- **Offline:** if a page cannot load, a plain "You're offline" page appears. Nothing else is stored on the device: no API data.
- **iPhone:** alerts only work for an app added to the Home screen (Share, Add to Home Screen) on iOS 16.4 or newer. The menu says so.

## One-time setup

1. Apply the schema (`push_subscriptions`, `push_preferences`, `push_state` are in `0007_push_alerts.sql`).
2. `npx web-push generate-vapid-keys` once. Keep the private key secret.
3. Set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (and optionally `VAPID_SUBJECT`) on **both** the API and the worker, then redeploy both. Changing the keys later stops every device's alerts until people turn them off and on again.
4. Open the app, turn alerts on, tap "Send a test".

## How it works

- The browser gives the API a subscription (an address on Google's, Mozilla's, Apple's or Microsoft's push service plus keys). `POST /v1/push/subscriptions` stores it for that person after checking the address belongs to one of those services (so the server cannot be pointed at an internal address).
- The only alert the starter sends is "usage stopped" (plan used up or ended, or put on hold): `apps/worker/src/pushBilling.ts` checks each tick and tells an organization's owners and admins once per stop. The first look after a deploy only records who is already stopped, so nobody gets a storm of old news. Add your own alerts the same way (see `docs/EXTENDING.md`).
- A device that has unsubscribed (the push service says 404 or 410) is removed.
- `GET /v1/push/config` tells the browser the public key and whether alerts are available. `POST /v1/push/test` sends a test to the caller's own devices (10 per hour).
- The service worker (`apps/web/public/sw.js`) shows alerts and the offline page, and nothing else: it never stores API responses.
- `push_state` keeps where an alert worker stopped looking (so it survives Redis being emptied); add a cursor row of your own when you add an event-driven alert.

## Files

| File | What it does |
|---|---|
| `apps/web/src/app/manifest.ts` | Name, colours, start page, icons |
| `apps/web/src/app/pwa-icon/[size]/route.tsx` | Icons as PNG (180, 192, 512, a maskable one, and a one-colour badge) |
| `apps/web/public/sw.js` | Shows alerts, offline page |
| `apps/web/src/components/PwaSetup.tsx`, `DeviceAlerts.tsx`, `AlertSettingsDialog.tsx`, `lib/pushClient.ts` | Registers the worker, install offer, the alerts switch and settings |
| `apps/api/src/routes/push.ts` | Subscribe, unsubscribe, test, config, preferences |
| `apps/worker/src/pushBilling.ts` | Finds usage stops and sends |
| `packages/providers/src/webPush.ts` | Signs and sends one alert, allowed push-service hosts |
| `packages/core/src/pushPrefs.ts` | The choices, shared by the API and the worker |
