const cacheName = "krikbuzz-1";
self.addEventListener("install", (e) =>
  e.waitUntil(
    (async () => {
      const c = await caches.open(cacheName);
      const r = await fetch("/", { cache: "reload" });
      const html = await r.clone().text();
      await c.addAll([
        "/manifest.webmanifest",
        "/icon.svg",
        "/192.png",
        "/512.png",
        ...Array.from(html.matchAll(/"(\/assets\/[^"]+)"/g), (m) => m[1]),
      ]);
      await c.put("/", r);
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (
    url.origin !== location.origin ||
    e.request.method !== "GET" ||
    url.pathname.startsWith("/api/")
  )
    return;
  e.respondWith(
    (async () => {
      try {
        const response = await fetch(e.request);
        if (
          response.ok &&
          (url.pathname === "/" || url.pathname.startsWith("/assets/"))
        ) {
          const c = await caches.open(cacheName);
          await c.put(e.request, response.clone());
        }
        return response;
      } catch {
        return (await caches.match(e.request)) || Response.error();
      }
    })(),
  );
});
self.addEventListener("push", (e) =>
  e.waitUntil(
    self.registration.showNotification("Wicket! • Krikbuzz Live", {
      body: e.data.json().body,
      icon: "/192.png",
    }),
  ),
);
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(clients.openWindow("/"));
});
