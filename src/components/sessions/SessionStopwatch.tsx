import { Button } from "@/components/ui/button";
import { Play, Pause, RotateCcw } from "lucide-react";
import { useCountdown } from "@/hooks/useSessionAids";

/** Seconds to get into position before a timed Set starts from zero. */
const GET_READY_SECONDS = 5;

interface SessionStopwatchProps {
  ms: number;
  running: boolean;
  onStart: () => void;
  onPause: () => void;
  onReset: () => void;
}

export function SessionStopwatch({ ms, running, onStart, onPause, onReset }: SessionStopwatchProps) {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const centiseconds = Math.floor((ms % 1000) / 10);
  const countdown = useCountdown();

  if (countdown.remaining > 0) {
    return (
      <div className="flex flex-col items-center gap-3">
        <div className="text-center" role="timer" aria-live="assertive">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Get ready</p>
          <p className="font-mono text-5xl font-bold tabular-nums text-primary">{countdown.remaining}</p>
        </div>
        <div className="flex items-center gap-3">
          <Button variant="default" className="h-14 min-w-28 text-lg active:scale-95" onClick={countdown.skip}>
            <Play className="size-5" />
            Go now
          </Button>
          <Button variant="ghost" className="h-14 text-lg" onClick={countdown.cancel}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  // From zero: a moment to get into position first. Resuming after a pause starts at once.
  const handleStart = () => (ms === 0 ? countdown.start(GET_READY_SECONDS, onStart) : onStart());

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="font-mono text-3xl font-bold tabular-nums tracking-[-0.02em] text-foreground">
        {String(minutes).padStart(2, "0")}:{String(seconds).padStart(2, "0")}.
        {String(centiseconds).padStart(2, "0")}
      </div>
      <div className="flex items-center gap-3">
        {running ? (
          <Button variant="outline" className="h-14 min-w-28 text-lg active:scale-95" onClick={onPause}>
            <Pause className="size-5" />
            Pause
          </Button>
        ) : (
          <Button variant="default" className="h-14 min-w-28 text-lg active:scale-95" onClick={handleStart}>
            <Play className="size-5" />
            Start
          </Button>
        )}
        <Button variant="ghost" className="h-14 text-lg" onClick={onReset}>
          <RotateCcw className="size-5" />
          Reset
        </Button>
      </div>
    </div>
  );
}

export function formatStopwatchTime(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
