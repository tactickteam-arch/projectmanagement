"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { Floor } from "@/generated/prisma/enums";
import { FLOOR_OPTIONS, FLOOR_OTHER_MAX, sortFloors } from "@/lib/floors";

/**
 * Floors the store occupies — any combination of Ground to Fifth Floor and Other (asked for after
 * the 1 Dec 2026 demo; up to the 5th floor decided 14 Dec 2026). Choosing Other asks what it is.
 */
export function FloorPicker({
  value,
  onChange,
  other,
  onOtherChange,
  error,
  otherError,
  idPrefix = "floor",
}: {
  value: Floor[];
  onChange: (v: Floor[]) => void;
  other: string;
  onOtherChange: (v: string) => void;
  error?: string;
  otherError?: string;
  idPrefix?: string;
}) {
  const toggle = (f: Floor, on: boolean) => onChange(sortFloors(on ? [...value, f] : value.filter((x) => x !== f)));
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm leading-none font-medium">Floor(s)</legend>
      <p className="text-xs text-muted-foreground">Tick every floor the store is on.</p>
      <div className="grid grid-cols-2 gap-2">
        {FLOOR_OPTIONS.map((o) => {
          const id = `${idPrefix}-${o.value.toLowerCase()}`;
          const checked = value.includes(o.value);
          return (
            <label
              key={o.value}
              htmlFor={id}
              className={`flex h-9 cursor-pointer items-center gap-2 rounded-md border px-2.5 text-sm transition-colors ${checked ? "border-primary/50 bg-primary/5" : "hover:bg-accent"}`}
            >
              <Checkbox id={id} checked={checked} onCheckedChange={(c) => toggle(o.value, c === true)} />
              {o.label}
            </label>
          );
        })}
      </div>
      {value.includes("OTHER") && (
        <div className="space-y-1">
          <Input
            id={`${idPrefix}-other-details`}
            aria-label="Other floor details"
            value={other}
            maxLength={FLOOR_OTHER_MAX}
            onChange={(e) => onOtherChange(e.target.value)}
            placeholder="Which floor? e.g. Mezzanine, Basement, Terrace"
            aria-invalid={!!otherError || undefined}
          />
          {otherError && <p className="text-xs text-destructive">{otherError}</p>}
        </div>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </fieldset>
  );
}

export const OTHER_FLOOR_ERROR = "Describe the other floor (e.g. Mezzanine, Basement, Terrace)";
