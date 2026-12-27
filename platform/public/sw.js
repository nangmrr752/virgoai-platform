// Virgo service worker: offline app shell + Web Push.
// API responses are never cached (approvals must be live); only the
// static shell is cached, network-first for navigations so a deploy
// is picked up immediately and the cached shell is the offline
// fallback.
const CACHE = "virgo-shell-v1";
const SHELL = ["/", "/manifest.webmanifest", "/logo.svg"];
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key !== CACHE)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin)
    return;
  if (url.pathname.startsWith("/api/")) return; // live data, never cached
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put("/", copy));
          }
          return response;
        })
        .catch(() => caches.match("/")));
    return;
  }
  event.respondWith(
    caches.match(event.request).then((cached) => cached ||
      fetch(event.request).then((response) => {
        if (response.ok && /\.(js|css|svg|woff2|webmanifest)$/
            .test(url.pathname)) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) =>
            cache.put(event.request, copy));
        }
        return response;
      })));
});
self.addEventListener("push", (event) => {
  let data = { title: "Virgo approvals", body: "Approval waiting",
    link: "/#Respond/mobile" };
  try { data = { ...data, ...event.data.json() }; } catch {}
  event.waitUntil(self.registration.showNotification(data.title, {
    body: data.body,
    icon: "/logo.svg",
    badge: "/logo.svg",
    tag: data.tag || "virgo-approvals",
    data: { link: data.link || "/#Respond/mobile" },
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const link = event.notification.data?.link || "/#Respond/mobile";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          if ("focus" in client) {
            client.navigate(link);
            return client.focus();
          }
        }
        return self.clients.openWindow(link);
      }));
});
