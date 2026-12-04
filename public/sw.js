// Service worker de Bonii : il n'affiche que les notifications. Aucune mise en cache des pages
// (pas de gestionnaire « fetch » : le hors connexion reste celui de Next).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("push", (event) => {
  let n = {};
  try { n = event.data ? event.data.json() : {}; } catch { n = { body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(n.title || "Bonii", {
    body: n.body || "",
    icon: "/icone-192.png",
    badge: "/badge-96.png",
    tag: n.tag,
    data: { url: n.url || "/" },
  }));
});

// Toucher la notification ouvre la bonne page de Bonii, dans la fenêtre déjà ouverte s'il y en a une.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const fenetres = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const ouverte = fenetres.find((c) => new URL(c.url).origin === url.origin);
    if (ouverte) {
      await ouverte.focus();
      try { return await ouverte.navigate(url.href); } catch { /* fenêtre ouverte avant le service worker */ }
    }
    return self.clients.openWindow(url.href);
  })());
});
