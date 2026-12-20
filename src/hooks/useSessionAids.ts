import { useCallback, useEffect, useRef, useState } from "react";

let audio: AudioContext | null = null;

/** Two short beeps at `at` seconds on the audio clock. Scheduled ahead, so they sound even when timers are throttled. */
function scheduleBeeps(at: number): OscillatorNode[] {
  if (!audio) return [];
  return [0, 0.25].map((offset) => {
    const osc = audio!.createOscillator();
    const gain = audio!.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.3;
    osc.connect(gain).connect(audio!.destination);
    osc.start(at + offset);
    osc.stop(at + offset + 0.15);
    return osc;
  });
}

/** Lets audio play later; call it from a tap. */
function unlockAudio() {
  audio ??= new AudioContext();
  void audio.resume();
}

/** "Go": the two beeps now, plus a buzz. */
export function signalGo() {
  scheduleBeeps(audio?.currentTime ?? 0);
  navigator.vibrate?.([200, 100, 200]);
}

/**
 * Rest countdown after a Set: start(seconds), then `remaining` ticks down; beeps and vibrates once at zero.
 * setLength(seconds) changes the rest, still counted from when it started.
 */
export function useRestTimer() {
  const [startedAt, setStartedAt] = useState(0);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const beeps = useRef<OscillatorNode[]>([]);

  // (Re)schedule the beeps whenever the end moves; drop them when the rest is skipped.
  useEffect(() => {
    beeps.current.forEach((o) => o.stop());
    beeps.current = endsAt !== null && audio ? scheduleBeeps(audio.currentTime + (endsAt - Date.now()) / 1000) : [];
  }, [endsAt]);

  useEffect(() => {
    if (endsAt === null) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= endsAt) {
        // Back after being away: the throttled tick comes late, and a buzz then would mean nothing.
        if (t - endsAt < 2000) navigator.vibrate?.([200, 100, 200]);
        beeps.current = []; // they're playing now: don't cut them off
        setEndsAt(null);
      }
    }, 250);
    return () => clearInterval(id);
  }, [endsAt]);

  const start = useCallback((seconds: number) => {
    unlockAudio(); // called from a tap, so the browser lets audio start

    if (seconds > 0) {
      const t = Date.now();
      setNow(t);
      setStartedAt(t);
      setEndsAt(t + seconds * 1000);
    }
  }, []);

  return {
    remaining: endsAt === null ? 0 : Math.max(0, Math.ceil((endsAt - now) / 1000)),
    start,
    setLength: (seconds: number) => setEndsAt((e) => (e === null ? e : startedAt + seconds * 1000 > Date.now() ? startedAt + seconds * 1000 : null)),
    add: (seconds: number) => setEndsAt((e) => (e === null ? e : Math.max(Date.now(), e + seconds * 1000))),
    skip: () => setEndsAt(null),
  };
}

/** Get-ready countdown before a timed Set: start(seconds, onGo), then `remaining` ticks down and onGo runs at zero. */
export function useCountdown() {
  const [remaining, setRemaining] = useState(0);
  const go = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (remaining <= 0) return;
    const id = setTimeout(() => {
      if (remaining > 1) return setRemaining(remaining - 1);
      setRemaining(0);
      signalGo();
      go.current?.();
    }, 1000);
    return () => clearTimeout(id);
  }, [remaining]);

  return {
    remaining,
    start: (seconds: number, onGo: () => void) => {
      unlockAudio();
      go.current = onGo;
      setRemaining(seconds);
    },
    /** Go at once. */
    skip: () => {
      setRemaining(0);
      signalGo();
      go.current?.();
    },
    cancel: () => setRemaining(0),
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
