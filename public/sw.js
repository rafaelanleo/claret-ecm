// Service worker: carga instantánea y funcionamiento sin cobertura en el campo, y avisos.
const V = "claret-v4";
const SHELL = ["/", "/manifest.webmanifest?v=3", "/icon-180.png?v=3", "/icon-512.png?v=3", "/fonts/barlow-700.woff2", "/fonts/barlow-800.woff2"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request; if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Escudos de ECM: caché primero (no cambian).
  if (url.hostname === "juegosdeportivos.ecmadrid.org") {
    e.respondWith(caches.open(V + "-img").then(async (c) => (await c.match(req)) || fetch(req).then((r) => { c.put(req, r.clone()); return r; })));
    return;
  }
  if (url.origin !== location.origin) return;
  // Datos de equipos: red primero; sin cobertura, la última copia.
  if (url.pathname === "/api/team") {
    e.respondWith(fetch(req).then((r) => { if (r.ok) caches.open(V).then((c) => c.put(req, r.clone())); return r; }).catch(() => caches.match(req)));
    return;
  }
  if (url.pathname.startsWith("/api/")) return;
  // Página, fuentes e iconos: se sirven al instante desde la caché y se refrescan por detrás.
  e.respondWith(caches.open(V).then(async (c) => {
    const key = req.mode === "navigate" ? "/" : req;
    const cached = await c.match(key);
    const red = fetch(req).then((r) => { if (r.ok) c.put(key, r.clone()); return r; }).catch(() => cached);
    return cached || red;
  }));
});
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "Claret A", {
    body: d.body || "", tag: d.tag || "claret", icon: "/icon-180.png?v=3", badge: "/icon-180.png?v=3", data: { url: d.url || "/" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((ws) => {
    for (const w of ws) if ("focus" in w) return w.focus();
    return self.clients.openWindow((e.notification.data && e.notification.data.url) || "/");
  }));
});
