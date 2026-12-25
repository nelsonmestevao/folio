// The old Folio kept itself in the browser with a service worker, which would go on serving the old app. A browser
// that still has it fetches this file in its place: it deletes those caches and removes itself.
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));

self.addEventListener("activate", (event) => {
  const forget = async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith("folio-")).map((name) => caches.delete(name)));
    await self.registration.unregister();
  };
  event.waitUntil(forget());
});
