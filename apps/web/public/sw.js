/* App service worker. It does two things only: show alerts sent from the server, and show a plain "offline"
   page when a page cannot be loaded without a connection. It never stores API responses or anything personal. */
const CACHE = "app-shell-v1";
const OFFLINE_URL = "/offline";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(OFFLINE_URL)).then(() => self.skipWaiting()));
});

// The stored offline page is refreshed now and then, so it never points at files an older release removed.
const REFRESH_AFTER_MS = 12 * 60 * 60 * 1000;
let lastRefresh = Date.now();
function refreshOfflinePage() {
  lastRefresh = Date.now();
  return caches
    .open(CACHE)
    .then((cache) => fetch(OFFLINE_URL, { cache: "reload" }).then((res) => (res.ok ? cache.put(OFFLINE_URL, res) : undefined)))
    .catch(() => undefined);
}

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("app-shell-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(refreshOfflinePage)
      .then(() => self.clients.claim())
  );
});

// Only whole-page loads: if the network fails, show the offline page. Everything else goes straight to the network.
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.mode !== "navigate") return;
  event.respondWith(
    fetch(req).then(
      (res) => {
        if (Date.now() - lastRefresh > REFRESH_AFTER_MS) event.waitUntil(refreshOfflinePage());
        return res;
      },
      () => caches.match(OFFLINE_URL).then((r) => r || Response.error())
    )
  );
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: "Notification", body: event.data ? event.data.text() : "" };
  }
  const title = typeof data.title === "string" && data.title ? data.title : "Notification";
  // The address is only ever a path on this site: resolve it and check where it really points.
  let url = "/dashboard";
  try {
    const u = new URL(typeof data.url === "string" ? data.url : "/dashboard", self.location.origin);
    if (u.origin === self.location.origin) url = u.pathname + u.search + u.hash;
  } catch (e) {
    /* keep the default */
  }
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body : "",
      tag: typeof data.tag === "string" ? data.tag : undefined,
      icon: "/pwa-icon/192",
      badge: "/pwa-icon/96?badge=1",
      data: { url },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/dashboard", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const c of clients) {
        if (new URL(c.url).origin === self.location.origin && "focus" in c) {
          // navigate() is refused for a tab this worker does not control yet; open a window instead then.
          return c
            .focus()
            .then(() => ("navigate" in c ? c.navigate(target) : undefined))
            .catch(() => self.clients.openWindow(target));
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
