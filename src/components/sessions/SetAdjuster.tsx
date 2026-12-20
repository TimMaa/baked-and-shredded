import { useState } from "react";
import { Button } from "@/components/ui/button";
import { bandLevelName, DEFAULT_BAND_LEVEL } from "@/lib/load";
import type { LoadType, TargetUnit } from "@/types";
import { Minus, Plus } from "lucide-react";

function Stepper({ label, value, display, onChange, step, min = 0, max = Infinity }: {
  label: string;
  value: number;
  display: string;
  onChange: (value: number) => void;
  step: (value: number, direction: 1 | -1) => number;
  min?: number;
  max?: number;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</span>
      <div className="flex items-center gap-2">
        <Button variant="outline" className="size-12 active:scale-95" aria-label={`Less ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(Math.max(min, step(value, -1)))}>
          <Minus className="size-5" />
        </Button>
        <span className="min-w-24 text-center text-2xl font-bold tabular-nums tracking-[-0.02em]">{display}</span>
        <Button variant="outline" className="size-12 active:scale-95" aria-label={`More ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(Math.min(max, step(value, 1)))}>
          <Plus className="size-5" />
        </Button>
      </div>
    </div>
  );
}

// kg steps like the progression suggestion: 1 kg below 20 kg, 2.5 kg from there.
const kgStep = (w: number, d: 1 | -1) =>
  Math.round((d === 1 ? (w >= 20 ? w + 2.5 : w + 1) : w > 20 ? w - 2.5 : w - 1) * 100) / 100; // no float drift on odd targets

/** What was actually done, as ± steppers starting at the target. Saved in one tap. */
export function SetAdjuster({ targetReps, targetWeight, lastWeight, targetUnit, loadType, onSave }: {
  targetReps: number;
  targetWeight: number | null;
  /** Starting load when there's no target, e.g. last time's weight. */
  lastWeight?: number | null;
  targetUnit: TargetUnit;
  loadType: LoadType;
  onSave: (reps: number, weight: number | null) => void;
}) {
  const [reps, setReps] = useState(targetReps);
  const [weight, setWeight] = useState(targetWeight ?? lastWeight ?? (targetUnit === "s" ? 30 : targetUnit === "band" ? DEFAULT_BAND_LEVEL : 0));
  const showLoad = targetUnit !== "kg" || loadType !== "bodyweight";

  return (
    <div className="space-y-2 rounded-lg bg-foreground/5 p-3">
      {targetUnit !== "s" && (
        <Stepper label="Reps" value={reps} display={String(reps)} onChange={setReps} step={(v, d) => v + d} />
      )}
      {showLoad && targetUnit === "kg" && (
        <Stepper label="Weight" value={weight} display={`${weight} kg`} onChange={setWeight} step={kgStep} />
      )}
      {targetUnit === "band" && (
        <Stepper label="Band" value={weight} display={bandLevelName(weight).replace(" band", "")} onChange={setWeight} step={(v, d) => v + d} min={1} max={5} />
      )}
      {targetUnit === "s" && (
        <Stepper label="Time" value={weight} display={`${weight}s`} onChange={setWeight} step={(v, d) => v + 5 * d} />
      )}
      <Button
        className="h-14 w-full text-lg active:scale-95"
        onClick={() => onSave(targetUnit === "s" ? 1 : reps, targetUnit === "kg" && (!showLoad || (weight === 0 && targetWeight == null)) ? null : weight)}
      >
        Save set
      </Button>
    </div>
  );
}
