import { useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { normalizeEquipment } from "@/lib/equipment";

/** Equipment tags as toggle chips, plus a field to add a new tag. `options` are the tags to offer (e.g. the library's). */
export function EquipmentPicker({ value, options, onChange }: {
  value: string[];
  options: string[];
  onChange: (tags: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const all = [...new Set([...options, ...value])].sort();
  const toggle = (tag: string) => onChange(value.includes(tag) ? value.filter((t) => t !== tag) : [...value, tag]);
  const add = () => {
    const [tag] = normalizeEquipment([draft]);
    if (tag && !value.includes(tag)) onChange([...value, tag]);
    setDraft("");
  };

  return (
    <div className="space-y-2">
      {all.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {all.map((tag) => (
            <button
              key={tag}
              type="button"
              aria-pressed={value.includes(tag)}
              onClick={() => toggle(tag)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-xs",
                value.includes(tag) ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground",
              )}
            >
              {tag}
            </button>
          ))}
        </div>
      )}
      <Input
        placeholder="Add equipment, e.g. bench"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
        onBlur={add}
      />
    </div>
  );
}
