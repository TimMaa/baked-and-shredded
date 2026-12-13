/// <reference lib="WebWorker" />
import { createHandlerBoundToURL, precacheAndRoute } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";

declare const self: ServiceWorkerGlobalScope;

precacheAndRoute(self.__WB_MANIFEST);

// Every app route (/train, /library/workout/3, …) opens from the precache, so a reload works offline and
// with an expired Access session. Two exceptions must reach the network: Access's own paths, and the
// "Sign in" navigation (/?reauth=1), which only works if Access sees it (ADR 0005).
registerRoute(
  new NavigationRoute(createHandlerBoundToURL("/index.html"), {
    denylist: [/^\/cdn-cgi\//, /[?&]reauth=/],
  }),
);

// Activate new versions at once instead of waiting in reg.waiting (the page offers a reload).
// Safe only while there's no code splitting: an open old page never asks for chunks the new precache dropped.
self.addEventListener("install", () => {
  void self.skipWaiting();
});
