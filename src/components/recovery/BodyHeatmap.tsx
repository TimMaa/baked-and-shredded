import { useState } from "react";
import type { MuscleRecovery, RecoveryStatus } from "@/lib/recovery";
import { getMuscleGroupLabel } from "@/lib/muscleGroups";
import { cn } from "@/lib/utils";
import { BODY, type BodyView } from "./bodyPaths";

// Muscle Recovery as an anatomical body figure, front and back, each muscle group coloured by its status.
// The shapes come from react-native-body-highlighter (bodyPaths.ts); this maps its parts onto the app's groups.

/** Body part slugs (bodyPaths.ts) per muscle group. Shoulders, arms, calves and adductors show on both views.
 *  Ordered big to small: later groups draw on top, so a small muscle's tap padding wins over its big neighbour. */
const GROUP_PARTS: Record<string, string[]> = {
  Chest: ["chest"],
  Back: ["upper-back", "trapezius"],
  Abs: ["abs", "obliques"],
  Glutes: ["gluteal"],
  Quads: ["quadriceps"],
  Hamstrings: ["hamstring"],
  Shoulders: ["deltoids"],
  Calves: ["calves", "tibialis"],
  Lower_Back: ["lower-back"],
  Triceps: ["triceps"],
  Forearms: ["forearm"],
  Biceps: ["biceps"],
  Adductors_Abductors: ["adductors"],
};

/** Invisible stroke around every muscle that also takes taps, in viewBox units (about 5 px each side at phone width). */
const TAP_PADDING = 40;

/** Parts that aren't a muscle group: drawn as the neutral body. */
const NEUTRAL = ["head", "hair", "neck", "hands", "feet", "ankles", "knees"];

const FILL: Record<RecoveryStatus, string> = {
  fresh: "fill-success/45",
  recovering: "fill-warning/85",
  fatigued: "fill-destructive/85",
};

const STATUS_LABEL: Record<RecoveryStatus, string> = { fresh: "fresh", recovering: "recovering", fatigued: "fatigued" };

function ago(hours: number): string {
  if (hours < 1) return "just now";
  if (hours < 24) return `${Math.round(hours)} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

/** One line about a muscle group: "Quads: recovering · worked 1 day ago (Lunge, Football)". */
function describeRecovery(r: MuscleRecovery): string {
  const label = getMuscleGroupLabel(r.group);
  if (r.hoursSinceWorked === null) return `${label}: fresh · not worked in the last 7 days`;
  const by = r.sources.length ? ` (${r.sources.join(", ")})` : "";
  return `${label}: ${STATUS_LABEL[r.status]} · worked ${ago(r.hoursSinceWorked)}${by}`;
}

/** "Fatigued: Quads, Glutes · Recovering: Hamstrings" with every name a button (a big tap target), or that everything is fresh. */
function Summary({ recovery, onSelect }: { recovery: MuscleRecovery[]; onSelect: (group: string) => void }) {
  const parts = (["fatigued", "recovering"] as const)
    .map((status) => ({ status, groups: recovery.filter((r) => r.status === status).map((r) => r.group) }))
    .filter((p) => p.groups.length);
  if (parts.length === 0) return <>Everything is fresh</>;
  return (
    <>
      {parts.map(({ status, groups }, i) => (
        <span key={status}>
          {i > 0 && " · "}
          {status === "fatigued" ? "Fatigued" : "Recovering"}:{" "}
          {groups.map((group, j) => (
            <span key={group}>
              {j > 0 && ", "}
              <button type="button" onClick={() => onSelect(group)} className="-my-2 py-2 underline decoration-dotted underline-offset-4">
                {getMuscleGroupLabel(group)}
              </button>
            </span>
          ))}
        </span>
      ))}
    </>
  );
}

function View({ title, view, byGroup, selected, onSelect }: {
  title: string;
  view: BodyView;
  byGroup: Map<string, MuscleRecovery>;
  selected: string | null;
  onSelect: (group: string) => void;
}) {
  return (
    <figure className="flex flex-1 flex-col items-center gap-1">
      <svg viewBox={view.viewBox} className="h-auto w-full max-w-40" role="group" aria-label={`${title} view`}>
        <g className="fill-muted">
          {NEUTRAL.flatMap((slug) => view.parts[slug] ?? []).map((d, i) => <path key={i} d={d} />)}
        </g>
        {Object.entries(GROUP_PARTS).map(([group, slugs]) => {
          const paths = slugs.flatMap((slug) => view.parts[slug] ?? []);
          if (paths.length === 0) return null;
          const r = byGroup.get(group);
          const isSelected = selected === group;
          return (
            <g
              key={group}
              role="button"
              tabIndex={0}
              aria-label={r ? describeRecovery(r) : getMuscleGroupLabel(group)}
              aria-pressed={isSelected}
              onClick={() => onSelect(group)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(group); } }}
              className={cn(
                "cursor-pointer outline-none transition-opacity focus-visible:opacity-100 [&>path]:[vector-effect:non-scaling-stroke]",
                FILL[r?.status ?? "fresh"],
                selected && !isSelected && "opacity-35",
                isSelected ? "stroke-foreground [&>path]:stroke-[1.5]" : "stroke-background [&>path]:stroke-1",
              )}
            >
              <g fill="none" stroke="transparent" strokeWidth={TAP_PADDING} strokeLinejoin="round" pointerEvents="stroke">
                {paths.map((d, i) => <path key={i} d={d} />)}
              </g>
              {paths.map((d, i) => <path key={i} d={d} />)}
            </g>
          );
        })}
        <path d={view.outline} className="pointer-events-none fill-none stroke-foreground/30 [vector-effect:non-scaling-stroke]" strokeWidth={1} />
      </svg>
      <figcaption className="text-[10px] uppercase tracking-wide text-muted-foreground">{title}</figcaption>
    </figure>
  );
}

/** Today's Muscle Recovery: front and back figures; tapping a muscle shows its status, when it was worked and by what. */
export function BodyHeatmap({ recovery }: { recovery: MuscleRecovery[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const byGroup = new Map(recovery.map((r) => [r.group, r]));
  const toggle = (group: string) => setSelected((s) => (s === group ? null : group));
  const detail = selected ? byGroup.get(selected) : undefined;

  return (
    <div className="space-y-2">
      <div className="flex justify-center gap-2">
        <View title="Front" view={BODY.front} byGroup={byGroup} selected={selected} onSelect={toggle} />
        <View title="Back" view={BODY.back} byGroup={byGroup} selected={selected} onSelect={toggle} />
      </div>
      <div className="flex justify-center gap-3 text-xs text-muted-foreground">
        {(["fresh", "recovering", "fatigued"] as const).map((s) => (
          <span key={s} className="flex items-center gap-1">
            <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden><circle cx="5" cy="5" r="5" className={FILL[s]} /></svg>
            {STATUS_LABEL[s]}
          </span>
        ))}
      </div>
      <p className="min-h-10 text-center text-sm" aria-live="polite">
        {detail ? describeRecovery(detail) : (
          <>
            <Summary recovery={recovery} onSelect={toggle} />
            <span className="block text-xs text-muted-foreground">Tap a muscle for details</span>
          </>
        )}
      </p>
    </div>
  );
}
