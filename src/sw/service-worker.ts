/// <reference lib="WebWorker" />
import { precacheAndRoute } from "workbox-precaching";

declare const self: ServiceWorkerGlobalScope;

precacheAndRoute(self.__WB_MANIFEST);

// Activate new versions at once instead of waiting in reg.waiting (the page offers a reload).
// Safe only while there's no code splitting: an open old page never asks for chunks the new precache dropped.
self.addEventListener("install", () => {
  void self.skipWaiting();
});
