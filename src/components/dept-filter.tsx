"use client";

import { X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { DEPARTMENT_OPTIONS } from "@/lib/department";
import { ALL, FilterSelect } from "./dashboard-filters";

/** One department filter (?dept=), for reports that have no other filters. */
export function DeptFilter() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const set = (v: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (v && v !== ALL) next.set("dept", v);
    else next.delete("dept");
    router.push(next.size ? `${pathname}?${next.toString()}` : pathname, { scroll: false });
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <FilterSelect label="Department" allLabel="All departments" value={params.get("dept")} onChange={set} options={DEPARTMENT_OPTIONS} highlight />
      {params.get("dept") && (
        <Button variant="ghost" size="sm" onClick={() => set(null)}>
          <X className="size-4" /> Clear
        </Button>
      )}
    </div>
  );
}
