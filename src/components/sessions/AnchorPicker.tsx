import type { Exercise } from "@/types";
import { ExerciseSelector } from "@/components/workouts/ExerciseSelector";
import { MAX_POOL } from "@/lib/planner";
import { X } from "lucide-react";

/** The Anchor pool as removable chips plus a search to add one (up to 6). */
export function AnchorPicker({ exercises, value, onChange }: {
  exercises: Exercise[];
  value: number[];
  onChange: (ids: number[]) => void;
}) {
  const name = (id: number) => exercises.find((e) => e.id === id)?.name ?? "Unknown";
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {value.map((id) => (
          <span key={id} className="inline-flex items-center gap-1 rounded-full border border-primary bg-primary/10 py-1 pl-2.5 pr-1 text-xs">
            {name(id)}
            <button type="button" aria-label={`Remove ${name(id)}`} onClick={() => onChange(value.filter((v) => v !== id))} className="rounded-full p-0.5 hover:bg-primary/20">
              <X className="size-3" />
            </button>
          </span>
        ))}
      </div>
      {value.length < MAX_POOL && (
        <ExerciseSelector exercises={exercises.filter((e) => !e.archivedAt)} excludeIds={value} onSelect={(e) => onChange([...value, e.id!])} />
      )}
    </div>
  );
}
