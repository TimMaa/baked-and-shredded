import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ExerciseSelector } from "@/components/workouts/ExerciseSelector";
import { AnchorPicker } from "@/components/sessions/AnchorPicker";
import type { SessionPlanState } from "@/hooks/useSessionPlan";
import { READINESS } from "@/types";
import { fatiguedMuscles, planEquipment, planMinutes, rotationFocus, MIN_POOL, MAX_POOL, TARGET_MINUTES, type PlanItem } from "@/lib/planner";
import { formatSet } from "@/lib/load";
import { getMuscleGroupLabel } from "@/lib/muscleGroups";
import * as gemini from "@/lib/gemini";
import { cn } from "@/lib/utils";
import { Loader2, RefreshCw, Shuffle, Sparkles, Trash2, Ban, TrendingUp, X, ArrowUp, ArrowDown, RotateCcw } from "lucide-react";

const ROLE_LABEL = { warmup: "Warm-up", anchor: "Anchor", rotating: "" } as const;

/** First use: confirm or change the suggested Anchor pool. */
function AnchorSetup({ sp }: { sp: SessionPlanState }) {
  const [ids, setIds] = useState(sp.suggestedAnchors ?? []);
  const valid = ids.length >= MIN_POOL && ids.length <= MAX_POOL;
  return (
    <div className="space-y-3">
      <div>
        <p className="font-semibold">Pick your Anchors</p>
        <p className="text-sm text-muted-foreground">
          Every session starts with 2 of these, the ones done least recently, so they keep coming back and can progress.
          The rest of the session rotates. Pick {MIN_POOL}–{MAX_POOL}; you can change them in Settings.
        </p>
      </div>
      <AnchorPicker exercises={sp.ctx?.data.exercises ?? []} value={ids} onChange={setIds} />
      <Button className="w-full" disabled={!valid} onClick={() => sp.confirmAnchors(ids)}>
        Use these Anchors
      </Button>
    </div>
  );
}

function ItemRow({ sp, item, index, editable }: { sp: SessionPlanState; item: PlanItem; index: number; editable: boolean }) {
  const [open, setOpen] = useState(false);
  const [swapping, setSwapping] = useState(false);
  const [busy, setBusy] = useState(false);
  const e = sp.exercise(item.exerciseId);
  const fatigued = item.role === "anchor" && sp.ctx ? fatiguedMuscles(sp.ctx, item.exerciseId) : [];
  const plateauAt = item.role === "anchor" ? sp.plateauOf(item.exerciseId) : null;
  const alternatives = swapping ? sp.alternativesFor(index) : [];

  return (
    <li className="py-2">
      <button
        type="button"
        disabled={!editable}
        onClick={() => { setOpen(!open); setSwapping(false); }}
        className="flex w-full items-baseline justify-between gap-2 text-left"
      >
        <span className="min-w-0">
          {ROLE_LABEL[item.role] && <span className="mr-1.5 text-[10px] font-medium uppercase tracking-wide text-primary">{ROLE_LABEL[item.role]}</span>}
          <span className="text-sm font-medium">{e?.name ?? "Unknown"}</span>
        </span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {item.sets} × {formatSet(item.targetUnit, item.targetReps, item.targetWeight, e?.loadType, e?.unilateral)}
        </span>
      </button>
      {item.change && (
        <p className="mt-0.5 flex items-center justify-end gap-1 text-xs text-muted-foreground">
          {item.change.kind === "up" ? <ArrowUp className="size-3 text-success" /> : item.change.kind === "down" ? <ArrowDown className="size-3 text-warning" /> : <RotateCcw className="size-3" />}
          {item.change.reason}
        </p>
      )}
      {fatigued.length > 0 && (
        <p className="mt-0.5 text-xs text-warning">
          {fatigued.map(getMuscleGroupLabel).join(", ")} still fatigued.{editable && " Tap to swap it for another Anchor."}
        </p>
      )}
      {plateauAt !== null && (
        <div className="mt-1 flex items-center justify-between gap-2 rounded-md bg-muted/50 px-2 py-1 text-xs">
          <span className="flex items-center gap-1"><TrendingUp className="size-3" /> No progress in 3 sessions.{editable ? " Tap it to swap." : " Consider swapping it."}</span>
          <button type="button" aria-label="Dismiss" onClick={() => sp.dismissPlateau(item.exerciseId, plateauAt)} className="p-0.5 text-muted-foreground">
            <X className="size-3" />
          </button>
        </div>
      )}
      {editable && open && (
        <div className="mt-2 space-y-2">
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="outline" onClick={() => setSwapping(!swapping)}><Shuffle className="size-3.5" /> Swap</Button>
            <Button size="sm" variant="outline" onClick={() => sp.remove(index)}><Trash2 className="size-3.5" /> Remove</Button>
            {item.role === "rotating" && (
              <Button size="sm" variant="outline" onClick={() => sp.dontSuggest(index)}><Ban className="size-3.5" /> Don't suggest</Button>
            )}
            {item.role === "rotating" && gemini.isConfigured() && (
              <Button size="sm" variant="outline" disabled={busy} onClick={async () => { setBusy(true); await sp.suggestNew(index); setBusy(false); setOpen(false); }}>
                {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />} Something new
              </Button>
            )}
          </div>
          {swapping && (
            <div className="flex flex-wrap gap-1.5">
              {alternatives.length === 0 && <p className="text-xs text-muted-foreground">Nothing similar left to swap in.</p>}
              {alternatives.map((alt) => (
                <button
                  key={alt.exerciseId}
                  type="button"
                  onClick={() => { sp.swap(index, alt); setOpen(false); setSwapping(false); }}
                  className="rounded-full border px-3 py-1.5 text-xs hover:border-primary hover:bg-accent"
                >
                  {sp.exercise(alt.exerciseId)?.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** Today's Session Plan. Editable on Train; read-only on Today, where `action` links to Train. */
export function SessionPlanCard({ sp, editable, action }: { sp: SessionPlanState; editable: boolean; action?: React.ReactNode }) {
  if (!sp.ctx) return null;
  if (sp.suggestedAnchors) {
    return <Card><CardContent className="pt-4"><AnchorSetup sp={sp} /></CardContent></Card>;
  }
  if (!sp.plan) return null;
  const { plan } = sp;
  const focus = rotationFocus(sp.ctx, plan);
  const equipment = planEquipment(sp.ctx, plan);

  return (
    <Card>
      <CardContent className="space-y-3 pt-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Today's session</p>
            <p className="text-sm text-muted-foreground">
              {plan.items.length} exercises · about {planMinutes(sp.ctx, plan)} min
            </p>
          </div>
          {editable && (
            <div className="flex gap-1" role="radiogroup" aria-label="Target time">
              {TARGET_MINUTES.map((m) => (
                <button
                  key={m}
                  role="radio"
                  aria-checked={plan.targetMinutes === m}
                  onClick={() => sp.setTargetMinutes(m)}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-xs font-medium",
                    plan.targetMinutes === m ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                  )}
                >
                  {m}′
                </button>
              ))}
            </div>
          )}
        </div>
        {editable && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm">How do you feel?</span>
            <div className="flex gap-1" role="radiogroup" aria-label="Readiness">
              {READINESS.map((r) => (
                <button
                  key={r}
                  role="radio"
                  aria-checked={(plan.readiness ?? "normal") === r}
                  onClick={() => sp.setReadiness(r)}
                  className={cn(
                    "rounded-full px-3 py-1.5 text-sm font-medium capitalize",
                    (plan.readiness ?? "normal") === r ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                  )}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
        )}
        {focus.length > 0 && (
          <p className="text-sm">
            <span className="font-medium">Focus:</span> {focus.map(getMuscleGroupLabel).join(" · ")}{" "}
            <span className="text-muted-foreground">(freshest muscles)</span>
          </p>
        )}
        {equipment.length > 0 && (
          <p className="text-sm">
            <span className="font-medium">Equipment:</span>{" "}
            {equipment.map((e) => (e.weights.length ? `${e.tag} ${e.weights.join(" · ")} kg` : e.tag)).join(", ")}
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          {sp.reason.loading ? <span className="inline-flex items-center gap-1"><Loader2 className="size-3 animate-spin" /> Thinking...</span> : sp.reason.text}
        </p>
        {sp.aiError && <p role="alert" className="text-xs text-destructive">{sp.aiError}</p>}
        <ul className="divide-y">
          {plan.items.map((item, i) => (
            <ItemRow key={`${item.exerciseId}-${i}`} sp={sp} item={item} index={i} editable={editable} />
          ))}
        </ul>
        {plan.items.length === 0 && <p className="text-sm text-muted-foreground">Nothing planned. Add an exercise or rebuild.</p>}
        {editable && (
          <div className="space-y-2">
            <ExerciseSelector
              exercises={sp.ctx.data.exercises.filter((e) => !e.archivedAt)}
              excludeIds={plan.items.map((i) => i.exerciseId)}
              onSelect={sp.add}
            />
            <Button variant="outline" size="sm" className="w-full" onClick={sp.rebuild}>
              <RefreshCw className="size-3.5" /> Rebuild (new picks, same Anchors)
            </Button>
          </div>
        )}
        {action}
      </CardContent>
    </Card>
  );
}
