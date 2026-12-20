import { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { kitWeights } from "@/lib/load";
import type { WeightKit } from "@/types";

const PREVIEW = 12;

/** kg values as removable chips, plus a number field to add one. */
function KgChips({ label, value, onChange }: { label: string; value: number[]; onChange: (kg: number[]) => void }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const kg = Number(draft);
    if (kg > 0 && !value.includes(kg)) onChange([...value, kg].sort((a, b) => a - b));
    setDraft("");
  };
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        {value.map((kg) => (
          <button
            key={kg}
            type="button"
            aria-label={`Remove ${kg} kg`}
            onClick={() => onChange(value.filter((v) => v !== kg))}
            className="flex items-center gap-1 rounded-full border border-primary bg-primary px-2.5 py-1 text-xs text-primary-foreground"
          >
            {kg} kg <X className="size-3" />
          </button>
        ))}
        <Input
          type="number"
          inputMode="decimal"
          step="any"
          min="0"
          placeholder="+ kg"
          aria-label={`Add to ${label.toLowerCase()}`}
          className="h-7 w-20 text-xs"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
          onBlur={add}
        />
      </div>
    </div>
  );
}

function KitCard({ kit, tags, onChange, onRemove }: {
  kit: WeightKit;
  tags: string[];
  onChange: (kit: WeightKit) => void;
  onRemove: () => void;
}) {
  const weights = kitWeights(kit);
  const options = [...new Set([...tags, kit.equipment])].sort();
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-2">
        <select
          aria-label="Equipment"
          className="rounded-md border bg-background px-2 py-1.5 text-sm"
          value={kit.equipment}
          onChange={(e) => onChange({ ...kit, equipment: e.target.value })}
        >
          {options.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <Button variant="ghost" size="icon-sm" aria-label={`Remove ${kit.equipment} weights`} onClick={onRemove}>
          <Trash2 className="size-3.5" />
        </Button>
      </div>
      <label className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
        Handle or bar (empty if none)
        <Input
          type="number"
          inputMode="decimal"
          step="any"
          min="0"
          className="h-7 w-20 text-xs"
          placeholder="kg"
          value={kit.handle ?? ""}
          onChange={(e) => onChange({ ...kit, handle: Number(e.target.value) > 0 ? Number(e.target.value) : null })}
        />
      </label>
      {kit.handle != null && (
        <KgChips label="Plates (loaded in pairs, one per end)" value={kit.plates} onChange={(plates) => onChange({ ...kit, plates })} />
      )}
      <KgChips label="Fixed weights" value={kit.fixed} onChange={(fixed) => onChange({ ...kit, fixed })} />
      <p className="text-xs">
        {weights.length
          ? <>Makes {weights.slice(0, PREVIEW).join(" · ")}{weights.length > PREVIEW && " …"} kg</>
          : <span className="text-muted-foreground">Add a handle or fixed weights.</span>}
      </p>
    </div>
  );
}

/** The user's Weight kits. Weight increases for Exercises with a kit's Equipment tag only suggest weights it can make. */
export function WeightKitEditor({ value, tags, onChange }: {
  value: WeightKit[];
  tags: string[];
  onChange: (kits: WeightKit[]) => void;
}) {
  const unused = tags.filter((t) => !value.some((k) => k.equipment === t));
  const add = () => {
    const equipment = unused.includes("dumbbell") ? "dumbbell" : unused[0] ?? "dumbbell";
    onChange([...value, { equipment, handle: null, plates: [], fixed: [] }]);
  };
  return (
    <div className="space-y-3">
      {value.map((kit, i) => (
        <KitCard
          key={i}
          kit={kit}
          tags={tags}
          onChange={(k) => onChange(value.map((v, j) => (j === i ? k : v)))}
          onRemove={() => onChange(value.filter((_, j) => j !== i))}
        />
      ))}
      <Button variant="outline" size="sm" onClick={add}>
        <Plus className="size-3.5" /> Add weights
      </Button>
    </div>
  );
}
