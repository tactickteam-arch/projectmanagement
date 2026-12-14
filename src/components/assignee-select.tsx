"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, ApiError } from "@/lib/client-api";
import { cn } from "@/lib/utils";

export interface AssigneeOption {
  id: string;
  name: string;
  /** Departments ("STORE_OWNER" for the store's owner). */
  teams: string[];
  /** e.g. "Interiors", "Store owner", "HQ". */
  label: string;
}

const NONE = "__none__";

/** People of the given teams first, then everyone else (for the responsible-person lists). */
export function splitByTeam(options: AssigneeOption[], teams: readonly string[]) {
  const inTeam = options.filter((o) => o.teams.some((t) => teams.includes(t)));
  return { inTeam, others: options.filter((o) => !inTeam.includes(o)) };
}

/**
 * Choose the person responsible for a step (HQ, the regional manager or a store creator) or for a
 * snag (`endpoint`). People in the step's own teams are listed first; anyone who can see the store
 * can be chosen.
 */
export function AssigneeSelect({
  moduleId,
  endpoint,
  stepName,
  current,
  options,
  stepTeams,
  teamGroupLabel = "This step's team",
  allowNone = true,
  className,
}: {
  moduleId?: string;
  /** PATCH target; defaults to the step's /api/modules/:id/assignee. */
  endpoint?: string;
  stepName: string;
  current: { id: string; name: string } | null;
  options: AssigneeOption[];
  stepTeams: readonly string[];
  teamGroupLabel?: string;
  /** Offer "Not assigned" (steps); snags always need a person. */
  allowNone?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const { inTeam, others } = splitByTeam(options, stepTeams);
  // A responsible person who can no longer see the store (or is inactive) still shows by name.
  const missing = current && !options.some((o) => o.id === current.id) ? current : null;

  async function choose(value: string) {
    const assigneeId = value === NONE ? null : value;
    if (assigneeId === (current?.id ?? null)) return;
    setBusy(true);
    try {
      await api(endpoint ?? `/api/modules/${moduleId}/assignee`, {
        method: "PATCH",
        body: { assigneeId },
      });
      const who = options.find((o) => o.id === assigneeId)?.name;
      toast.success(who ? `${who} is now responsible for ${stepName}` : `Nobody is responsible for ${stepName} now`);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not change the responsible person");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Select value={current?.id ?? NONE} onValueChange={choose} disabled={busy}>
      <SelectTrigger size="sm" className={cn("w-full min-w-40 overflow-hidden", !current && "text-amber-800", className)} aria-label={`Responsible person for ${stepName}`}>
        {busy ? (
          <span className="flex items-center gap-1.5">
            <Loader2 className="size-3.5 animate-spin" /> Saving…
          </span>
        ) : (
          // Only the name in the box (the list also shows each person's team).
          <SelectValue placeholder="Not assigned">
            <span className="truncate">{current?.name ?? "Not assigned"}</span>
          </SelectValue>
        )}
      </SelectTrigger>
      <SelectContent>
        {allowNone ? (
          <SelectItem value={NONE}>Not assigned</SelectItem>
        ) : (
          !current && (
            <SelectItem value={NONE} disabled>
              Not assigned
            </SelectItem>
          )
        )}
        {missing && <SelectItem value={missing.id}>{missing.name}</SelectItem>}
        {inTeam.length > 0 && (
          <>
            {(allowNone || !current || missing) && <SelectSeparator />}
            <SelectGroup>
              <SelectLabel>{teamGroupLabel}</SelectLabel>
              {inTeam.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.name} <span className="text-muted-foreground">· {o.label}</span>
                </SelectItem>
              ))}
            </SelectGroup>
          </>
        )}
        {others.length > 0 && (
          <>
            {(inTeam.length > 0 || allowNone || !current || missing) && <SelectSeparator />}
            <SelectGroup>
              <SelectLabel>Everyone else on this store</SelectLabel>
              {others.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.name} <span className="text-muted-foreground">· {o.label}</span>
                </SelectItem>
              ))}
            </SelectGroup>
          </>
        )}
      </SelectContent>
    </Select>
  );
}
