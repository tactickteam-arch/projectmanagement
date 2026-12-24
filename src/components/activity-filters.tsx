"use client";

import { X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { DEPARTMENT_OPTIONS } from "@/lib/department";
import { INDIA_STATES } from "@/lib/india-states";
import { ALL, FilterSelect } from "./dashboard-filters";

/** Filters of the activity report: store, person, state and which steps to show. */
export function ActivityFilters({ people, stores, states }: { people: { id: string; name: string }[]; stores: { id: string; storeCode: string; name: string }[]; states: string[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  function set(key: string, value: string | null) {
    const next = new URLSearchParams(params.toString());
    if (value && value !== ALL) next.set(key, value);
    else next.delete(key);
    router.push(`${pathname}?${next.toString()}`, { scroll: false });
  }

  const active = ["storeId", "person", "state", "view", "dept"].some((k) => params.get(k));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <FilterSelect
        label="View"
        allLabel="All steps"
        value={params.get("view")}
        onChange={(v) => set("view", v)}
        options={[
          { value: "pending", label: "Pending now" },
          { value: "overdue", label: "Overdue" },
          { value: "completed", label: "Completed" },
          { value: "notstarted", label: "Not started" },
        ]}
      />
      <FilterSelect label="Department" allLabel="All departments" value={params.get("dept")} onChange={(v) => set("dept", v)} options={DEPARTMENT_OPTIONS} highlight />
      <FilterSelect
        label="Person"
        allLabel="Everyone"
        value={params.get("person")}
        onChange={(v) => set("person", v)}
        options={[{ value: "none", label: "Not assigned" }, ...people.map((p) => ({ value: p.id, label: p.name }))]}
      />
      <FilterSelect label="Store" value={params.get("storeId")} onChange={(v) => set("storeId", v)} options={stores.map((s) => ({ value: s.id, label: `${s.storeCode} · ${s.name}` }))} />
      {states.length > 1 && (
        <FilterSelect
          label="State"
          value={params.get("state")}
          onChange={(v) => set("state", v)}
          options={INDIA_STATES.filter((s) => states.includes(s.code)).map((s) => ({ value: s.code, label: s.name }))}
        />
      )}
      {active && (
        <Button variant="ghost" size="sm" onClick={() => router.push(pathname, { scroll: false })}>
          <X className="size-4" /> Clear
        </Button>
      )}
    </div>
  );
}
