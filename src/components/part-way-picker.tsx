"use client";

import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MIDWAY_DATES, withNeeds, withoutDependents } from "@/lib/midway";
import { cn } from "@/lib/utils";

/** One launch step as the Add store form shows it. */
export interface PartWayStep {
  moduleType: string;
  code: string;
  name: string;
  /** Steps it needs to be done (prerequisites and the steps it completes after). */
  needs: string[];
  /** Steps it needs to start. */
  requires: string[];
}

export interface PartWayGroup {
  title: string;
  types: string[];
}

export interface PartWayValue {
  on: boolean;
  /** Ticked step → its date (YYYY-MM-DD, "" when not given). */
  done: Record<string, string>;
  expectedKeyDate: string;
}

export const EMPTY_PART_WAY: PartWayValue = { on: false, done: {}, expectedKeyDate: "" };

/** Today in India as YYYY-MM-DD (dates cannot be in the future). */
export function todayIst(): string {
  return new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * "Where is this store now?" on the Add store form (HQ only): a new store starts at step 1; a store
 * already under way gets the steps done before the tracker ticked, with their dates.
 */
export function PartWayPicker({
  steps,
  groups,
  value,
  onChange,
  errors,
}: {
  steps: PartWayStep[];
  groups: PartWayGroup[];
  value: PartWayValue;
  onChange: (v: PartWayValue) => void;
  errors: Record<string, string>;
}) {
  const [note, setNote] = useState<string | null>(null);
  const byType = new Map(steps.map((s) => [s.moduleType, s]));
  const label = (t: string) => {
    const s = byType.get(t);
    return s ? `${s.code} ${s.name}` : t;
  };
  const ticked = new Set(Object.keys(value.done));
  const today = todayIst();

  function toggle(t: string, on: boolean) {
    const next = on ? withNeeds([...ticked, t], steps) : withoutDependents(ticked, t, steps);
    const added = [...next].filter((x) => x !== t && !ticked.has(x));
    const removed = [...ticked].filter((x) => x !== t && !next.has(x));
    setNote(
      added.length
        ? `Also ticked, because ${label(t)} needs ${added.length === 1 ? "it" : "them"}: ${added.map(label).join(", ")}.`
        : removed.length
          ? `Also unticked, because ${removed.length === 1 ? "it needs" : "they need"} ${label(t)}: ${removed.map(label).join(", ")}.`
          : null,
    );
    const done = Object.fromEntries([...next].map((x) => [x, value.done[x] ?? ""]));
    onChange({ ...value, done, expectedKeyDate: next.has("KEY_HANDOVER") ? "" : value.expectedKeyDate });
  }

  const startable = steps.filter((s) => !ticked.has(s.moduleType) && s.requires.every((r) => ticked.has(r)));
  const countable = groups.reduce((n, g) => n + g.types.length, 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Where is this store now?</CardTitle>
        <CardDescription>For a store that is already part-way through its launch, tick the steps that are done. HQ only.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div role="radiogroup" aria-label="Where is this store now?" className="grid gap-2 sm:grid-cols-2">
          {[
            { on: false, title: "New store", text: "Starts at step 1, Location filing." },
            { on: true, title: "Already under way", text: "Some steps were done before the tracker." },
          ].map((o) => (
            <button
              key={o.title}
              type="button"
              role="radio"
              aria-checked={value.on === o.on}
              onClick={() => {
                setNote(null);
                onChange(o.on ? { ...value, on: true } : EMPTY_PART_WAY);
              }}
              className={cn(
                "rounded-md border p-3 text-left text-sm transition-colors",
                value.on === o.on ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted",
              )}
            >
              <span className="block font-medium">{o.title}</span>
              <span className="block text-xs text-muted-foreground">{o.text}</span>
            </button>
          ))}
        </div>

        {value.on && (
          <>
            <p className="text-xs text-muted-foreground">
              Ticked steps are saved as done, without approvals, and show &quot;Done before the tracker&quot; in the TAT reports. Ticking a step also ticks the steps
              it needs.
            </p>
            {note && <p className="rounded-md bg-muted px-3 py-2 text-xs">{note}</p>}
            <div className="space-y-4">
              {groups.map((g) => (
                <fieldset key={g.title} className="space-y-2">
                  <legend className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{g.title}</legend>
                  {g.types.map((t) => {
                    const s = byType.get(t);
                    if (!s) return null;
                    const on = ticked.has(t);
                    const rule = MIDWAY_DATES[t];
                    const dateErr = errors[`date.${t}`];
                    return (
                      <div key={t} className={cn("rounded-md border px-3 py-2", on && "border-emerald-300 bg-emerald-50/60")}>
                        <div className="flex items-center gap-2">
                          <Checkbox id={`pw-${t}`} checked={on} onCheckedChange={(c) => toggle(t, c === true)} />
                          <Label htmlFor={`pw-${t}`} className="flex-1 cursor-pointer text-sm font-normal">
                            <span className="mr-1.5 font-mono text-xs text-muted-foreground">{s.code}</span>
                            {s.name}
                          </Label>
                        </div>
                        {on && (
                          <div className="mt-2 flex flex-wrap items-center gap-2 pl-6">
                            <Label htmlFor={`pw-d-${t}`} className="text-xs text-muted-foreground">
                              {rule ? `${rule.label} *` : "Done on (optional)"}
                            </Label>
                            <Input
                              id={`pw-d-${t}`}
                              type="date"
                              max={today}
                              value={value.done[t] ?? ""}
                              aria-invalid={!!dateErr}
                              onChange={(e) => onChange({ ...value, done: { ...value.done, [t]: e.target.value } })}
                              className="h-8 w-auto"
                            />
                            {dateErr && <p className="basis-full text-xs text-destructive">{dateErr}</p>}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </fieldset>
              ))}
            </div>

            {!ticked.has("KEY_HANDOVER") && (
              <div className="space-y-1.5">
                <Label htmlFor="pw-ekd">Expected key date (from the MOU)</Label>
                <Input id="pw-ekd" type="date" value={value.expectedKeyDate} onChange={(e) => onChange({ ...value, expectedKeyDate: e.target.value })} className="w-auto" />
                <p className="text-xs text-muted-foreground">Optional. Plans the T-7 work: sign board and materials are due 7 days before the keys.</p>
                {errors.expectedKeyDate && <p className="text-xs text-destructive">{errors.expectedKeyDate}</p>}
              </div>
            )}

            <div className="rounded-md bg-muted px-3 py-2 text-sm">
              <p>
                <span className="font-medium">{ticked.size}</span> of {countable} steps done before the tracker.
              </p>
              {ticked.size > 0 && startable.length > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">Continues at: {startable.map((s) => label(s.moduleType)).join(", ")}. Their teams are told they can start.</p>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
