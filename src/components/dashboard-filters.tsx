"use client";

import { Search, SlidersHorizontal, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DEPARTMENT_OPTIONS } from "@/lib/department";
import { INDIA_STATES } from "@/lib/india-states";
import { OVERALL_STATUS_LABELS, OVERALL_STATUS_ORDER } from "@/lib/status";
import { cn } from "@/lib/utils";

export const ALL = "__all";

const SORTS = [
  { value: "urgent", label: "Sort: most urgent first" },
  { value: "code", label: "Sort: store code" },
  { value: "name", label: "Sort: name" },
  { value: "progress", label: "Sort: progress" },
  { value: "launch", label: "Sort: target launch" },
  { value: "overdue", label: "Sort: most overdue" },
];

/** Sort order of the board or grid. `defaultSort`: the order used when no sort is chosen. */
export function SortSelect({ defaultSort = "code" }: { defaultSort?: "code" | "urgent" }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return (
    <FilterSelect
      label="Sort"
      value={params.get("sort")}
      onChange={(v) => {
        const next = new URLSearchParams(params.toString());
        if (v && v !== ALL) next.set("sort", v);
        else next.delete("sort");
        router.push(`${pathname}?${next.toString()}`, { scroll: false });
      }}
      allLabel={SORTS.find((o) => o.value === defaultSort)?.label}
      options={SORTS.filter((o) => o.value !== defaultSort)}
      className="h-8 bg-card"
    />
  );
}

/** Search and filters of the dashboard. The department filter shows each store through that department's steps. */
export function DashboardFilters({ owners, cities, withDept = true }: { owners: { id: string; name: string }[]; cities: string[]; withDept?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  // Phones: the dropdowns fold away behind "Filters", so the stores show without scrolling.
  const [open, setOpen] = useState(false);

  function set(key: string, value: string | null) {
    const next = new URLSearchParams(params.toString());
    if (value && value !== ALL) next.set(key, value);
    else next.delete(key);
    router.push(`${pathname}?${next.toString()}`, { scroll: false });
  }

  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get("q") ?? "") !== q) set("q", q.trim() || null);
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const active = ["q", "dept", "state", "city", "status", "ownerId", "launchMonth", "board"].some((k) => params.get(k));
  const chosen = ["dept", "state", "city", "status", "ownerId", "launchMonth"].filter((k) => params.get(k)).length;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative w-full sm:w-52">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search code or name" className="pl-8" aria-label="Search by store code or name" />
      </div>
      <Button variant="outline" size="sm" className="h-9 md:hidden" aria-expanded={open} aria-controls="dashboard-filter-selects" onClick={() => setOpen((o) => !o)}>
        <SlidersHorizontal className="size-4" aria-hidden /> {open ? "Hide filters" : `Filters${chosen ? ` (${chosen})` : ""}`}
      </Button>
      <div id="dashboard-filter-selects" className={cn("contents", !open && "max-md:hidden")}>
      {withDept && <FilterSelect label="Department" allLabel="All departments" value={params.get("dept")} onChange={(v) => set("dept", v)} options={DEPARTMENT_OPTIONS} highlight />}
      <FilterSelect label="State" value={params.get("state")} onChange={(v) => set("state", v)} options={INDIA_STATES.map((s) => ({ value: s.code, label: s.name }))} />
      <FilterSelect label="City" allLabel="All cities" value={params.get("city")} onChange={(v) => set("city", v)} options={cities.map((c) => ({ value: c, label: c }))} />
      <FilterSelect
        label="Status"
        allLabel="All statuses"
        value={params.get("status")}
        onChange={(v) => set("status", v)}
        options={[{ value: "NONE", label: "Location filing" }, ...OVERALL_STATUS_ORDER.map((s) => ({ value: s, label: OVERALL_STATUS_LABELS[s] }))]}
      />
      <FilterSelect label="Store owner" allLabel="All owners" value={params.get("ownerId")} onChange={(v) => set("ownerId", v)} options={owners.map((o) => ({ value: o.id, label: o.name }))} />
      <FilterSelect label="Launch month" allLabel="Any launch month" value={params.get("launchMonth")} onChange={(v) => set("launchMonth", v)} options={launchMonths()} />
      </div>
      {active && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setQ("");
            // Keep the chosen view (board or detailed) and sort; clear the filters.
            const keep = new URLSearchParams();
            for (const k of ["view", "sort"]) if (params.get(k)) keep.set(k, params.get(k) as string);
            router.push(keep.size ? `${pathname}?${keep.toString()}` : pathname, { scroll: false });
          }}
        >
          <X className="size-4" /> Clear
        </Button>
      )}
    </div>
  );
}

/** Launch-month choices: 3 months back to 12 months ahead. */
function launchMonths(): { value: string; label: string }[] {
  const now = new Date();
  return Array.from({ length: 16 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 3 + i, 1);
    return {
      value: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      label: `Launch: ${d.toLocaleString("en-IN", { month: "short", year: "numeric" })}`,
    };
  });
}

export function FilterSelect({
  label,
  value,
  onChange,
  options,
  allLabel,
  className,
  highlight,
}: {
  label: string;
  value: string | null;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  allLabel?: string;
  className?: string;
  /** Tint the box once a value is chosen (the department filter). */
  highlight?: boolean;
}) {
  return (
    <Select value={value ?? ALL} onValueChange={onChange}>
      <SelectTrigger className={cn("w-auto min-w-28 bg-card", value && "border-foreground/30 font-medium", highlight && value && "border-violet-300 bg-violet-50 text-violet-900", className)} aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{allLabel ?? `All ${label.toLowerCase()}s`}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
