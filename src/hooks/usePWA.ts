import { useState, useEffect, useCallback } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

// A new service worker activates at once (skipWaiting) and takes over open pages; offer a reload when it does.
// Only if a worker controlled the page at load: the first install isn't an update.
const hadController = !!navigator.serviceWorker?.controller;
let updated = false;
const onUpdate = new Set<() => void>();
function markUpdated() {
  if (!hadController || updated) return;
  updated = true;
  onUpdate.forEach((notify) => notify());
}
navigator.serviceWorker?.addEventListener("controllerchange", markUpdated);

// On reopen, the new worker often takes over during the navigation, before any of this code runs, so
// controllerchange is missed. Check instead whether this page's own bundle is still precached: Workbox drops
// the previous version's files once the new one is activated.
// ponytail: the race was never shown on a device; it showed up only in a local test that turned out to be a 304
// artifact. Delete this check if it ever gets in the way; controllerchange covers updates found while open.
async function checkPageIsCurrent() {
  if (!hadController) return;
  const worker = (await navigator.serviceWorker.ready).active;
  if (worker && worker.state !== "activated") {
    await new Promise((resolve) => worker.addEventListener("statechange", resolve, { once: true }));
  }
  const bundle = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src;
  if (bundle && !(await caches.match(bundle))) markUpdated();
}
void checkPageIsCurrent().catch(() => {});

export function usePWA() {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [canInstall, setCanInstall] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(updated);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  useEffect(() => {
    function handleBeforeInstall(e: Event) {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
      setCanInstall(true);
    }
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", () => setCanInstall(false));

    function handleOnline() { setIsOnline(true); }
    function handleOffline() { setIsOnline(false); }
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    const notifyUpdate = () => setUpdateAvailable(true);
    onUpdate.add(notifyUpdate);
    let updateTimer: ReturnType<typeof setInterval> | undefined;
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.ready.then((reg) => {
        // Look for new versions on open and hourly while the app stays open. The check fails while online when the
        // Cloudflare Access session has expired: the service worker script redirects to the login, which browsers refuse.
        // ponytail: any other failure while online (flaky Wi-Fi, captive portal) also asks to sign in; that's harmless.
        const check = () =>
          reg.update().then(
            () => setNeedsSignIn(false),
            () => setNeedsSignIn(navigator.onLine),
          );
        void check();
        updateTimer = setInterval(check, 60 * 60 * 1000);
      });
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      onUpdate.delete(notifyUpdate);
      clearInterval(updateTimer);
    };
  }, []);

  const install = useCallback(async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === "accepted") setCanInstall(false);
    setInstallPrompt(null);
  }, [installPrompt]);

  const reloadForUpdate = useCallback(() => window.location.reload(), []);
  // The service worker's navigation route skips ?reauth, so this reaches the network and Access can sign in again.
  const signIn = useCallback(() => window.location.assign("/?reauth=1"), []);

  return { canInstall, install, updateAvailable, reloadForUpdate, needsSignIn, signIn, isOnline };
}
