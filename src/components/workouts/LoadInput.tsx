import { Input } from "@/components/ui/input";
import { BAND_LEVELS } from "@/lib/load";
import type { TargetUnit } from "@/types";

const selectClass = "w-full rounded-md border bg-transparent px-3 py-2 text-sm";

export const UNIT_LABELS: Record<TargetUnit, string> = { kg: "Weight (kg)", s: "Time (s)", band: "Band level" };

/** The load field for a unit: kg or seconds as a number, band as one of the 5 levels. Empty string = none. */
export function LoadInput({ unit, value, onChange, placeholder }: {
  unit: TargetUnit;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  if (unit === "band") {
    return (
      <select value={value} onChange={(e) => onChange(e.target.value)} className={selectClass}>
        <option value="">Choose band</option>
        {BAND_LEVELS.map((name, i) => (
          <option key={name} value={String(i + 1)}>{name}</option>
        ))}
      </select>
    );
  }
  return <Input type="number" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;
}

export function UnitSelect({ value, onChange }: { value: TargetUnit; onChange: (unit: TargetUnit) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as TargetUnit)} className={selectClass}>
      {(Object.keys(UNIT_LABELS) as TargetUnit[]).map((u) => (
        <option key={u} value={u}>{UNIT_LABELS[u]}</option>
      ))}
    </select>
  );
}
