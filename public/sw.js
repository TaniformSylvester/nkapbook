/* NkapBook service worker. Hand-written and small on purpose. */
const VERSION = "nk-v1";
const STATIC = `${VERSION}-static`;
const PAGES = `${VERSION}-pages`;
const PRECACHE = ["/offline", "/brand/nkapbook-logo.svg", "/brand/nkapbook-symbol.svg", "/icons/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(STATIC).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Private member pages and API calls are never cached.
  if (url.pathname.startsWith("/m/") || url.pathname.startsWith("/api/")) return;

  // Build assets are content-hashed: cache first.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/brand/") || url.pathname.startsWith("/icons/")) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(STATIC).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Official app pages: network first, fall back to the last copy, then the offline page.
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && url.pathname.startsWith("/app")) {
            const copy = res.clone();
            caches.open(PAGES).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match("/offline"))),
    );
  }
});

// Signing out clears cached official pages from this phone.
self.addEventListener("message", (e) => {
  if (e.data === "clear-pages") caches.delete(PAGES);
});

// Phone alerts for officials (e.g. a member reported a MoMo payment).
self.addEventListener("push", (e) => {
  let msg = { title: "NkapBook", body: "", url: "/app" };
  try {
    msg = { ...msg, ...(e.data ? e.data.json() : {}) };
  } catch {
    /* keep the default */
  }
  e.waitUntil(self.registration.showNotification(msg.title, {
    body: msg.body,
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag: msg.tag || undefined,
    data: { url: msg.url },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  // only ever open a page of this site
  const target = new URL((e.notification.data && e.notification.data.url) || "/app", self.location.origin);
  if (target.origin !== self.location.origin) return;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => "focus" in c && "navigate" in c);
      if (!open) return self.clients.openWindow(target.href);
      return open.navigate(target.href).then((w) => (w || open).focus()).catch(() => self.clients.openWindow(target.href));
    }),
  );
});
