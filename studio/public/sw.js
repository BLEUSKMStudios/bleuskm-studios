// BLEUSKM Studio OS: shows notifications, and a plain page when offline.
// Nothing private is ever stored on the device by this file.
const OFFLINE = "/offline.html";
self.addEventListener("install", (e) => { e.waitUntil(caches.open("offline-1").then((c) => c.add(OFFLINE)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", (e) => {
  if (e.request.mode === "navigate") e.respondWith(fetch(e.request).catch(() => caches.match(OFFLINE)));
});
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* shown as a plain notice */ }
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || "BLEUSKM", {
      body: d.body || "You have a new message.", tag: d.tag || undefined, renotify: !!d.tag,
      icon: "/icons/icon-192.png", badge: "/icons/badge-96.png", data: { url: d.url },
    }),
    self.navigator.setAppBadge ? self.navigator.setAppBadge().catch(() => {}) : undefined,
  ]));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const path = typeof e.notification.data?.url === "string" && e.notification.data.url.startsWith("/messages") ? e.notification.data.url : "/messages";
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of open) { try { await c.focus(); await c.navigate(path); return; } catch { /* try the next window */ } }
    await self.clients.openWindow(path);
  })());
});
