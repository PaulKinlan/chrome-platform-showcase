// The demo now uses ../sw.js. Browsers that still have this older worker fetch
// this file when they check for an update, and it removes itself.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.registration.unregister()));
