import { useCallback, useEffect, useState } from "react";

/** Rest countdown after a Set: start(seconds), then `remaining` ticks down; vibrates once at zero. */
export function useRestTimer() {
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (endsAt === null) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= endsAt) {
        // Back after being away: the throttled tick comes late, and a buzz then would mean nothing.
        if (t - endsAt < 2000) navigator.vibrate?.([200, 100, 200]);
        setEndsAt(null);
      }
    }, 250);
    return () => clearInterval(id);
  }, [endsAt]);

  const start = useCallback((seconds: number) => {
    if (seconds > 0) {
      setNow(Date.now());
      setEndsAt(Date.now() + seconds * 1000);
    }
  }, []);

  return {
    remaining: endsAt === null ? 0 : Math.max(0, Math.ceil((endsAt - now) / 1000)),
    start,
    add: (seconds: number) => setEndsAt((e) => (e === null ? e : Math.max(Date.now(), e + seconds * 1000))),
    skip: () => setEndsAt(null),
  };
}

/** Keeps the screen on while `active`; the browser drops the lock when the app is hidden, so take it again on return. */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const l = await navigator.wakeLock.request("screen");
        if (cancelled) void l.release();
        else lock = l;
      } catch {
        // Denied (e.g. battery saver): the screen just times out as usual.
      }
    };
    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release();
    };
  }, [active]);
}
