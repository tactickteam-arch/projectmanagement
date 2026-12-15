import { ChevronRight, KeyRound, Store } from "lucide-react";
import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/page-header";
import { GlancePill, StepDots } from "@/components/store-board";
import { requirePageUser } from "@/lib/auth/dal";
import { formatDate } from "@/lib/format";
import { stateName } from "@/lib/india-states";
import { listStoreSummaries } from "@/lib/queries";

export const metadata = { title: "My stores" };

/** Store owner home: for each store, at one look — the step it is on, who it waits on, the launch date and one status. */
export default async function OwnerHome() {
  const user = await requirePageUser(["STORE_OWNER"]);
  const stores = await listStoreSummaries(user, { sort: "urgent" });

  return (
    <>
      <PageHeader title="My stores" description={`${stores.length} store${stores.length === 1 ? "" : "s"} assigned to you`} />
      {stores.length === 0 ? (
        <EmptyState icon={<Store className="size-8" />} title="No stores yet">
          New stores are added by Manju or RK. Stores assigned to you will show here.
        </EmptyState>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {stores.map((s) => {
            const g = s.glance;
            return (
              <li key={s.id} className="min-w-0">
                <Link href={`/stores/${s.id}`} className="block h-full rounded-lg border bg-card p-4 shadow-xs transition-colors hover:border-foreground/20 active:bg-muted/40">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold">{s.name}</p>
                      <p className="text-sm text-muted-foreground">
                        {s.city}, {stateName(s.state)}
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground">{s.storeCode}</p>
                    </div>
                    <ChevronRight className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <GlancePill state={g.state} text={g.stateText} />
                    {g.otherLate > 0 && <span className="text-xs text-red-700">+{g.otherLate} more late or blocked</span>}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <StepDots dots={g.dots} state={g.state} />
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {g.doneCount} of {g.total} steps done
                    </span>
                  </div>
                  <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
                    <dt className="text-muted-foreground">Step now</dt>
                    <dd className="font-medium">{g.current ? `${g.current.code} · ${g.current.name}` : g.launched ? "Launched" : "—"}</dd>
                    <dt className="text-muted-foreground">Waiting on</dt>
                    <dd>
                      {g.waitingOn ?? "—"}
                      {g.waitingNote && <span className="text-muted-foreground"> · {g.waitingNote}</span>}
                    </dd>
                    <dt className="text-muted-foreground">{g.launched ? "Launched" : "Launch"}</dt>
                    <dd>{g.launchDate ? formatDate(g.launchDate) : "—"}</dd>
                  </dl>
                  <p className="mt-3 flex items-center gap-1 text-xs text-muted-foreground">
                    <KeyRound className="size-3.5" aria-hidden />
                    {s.daysSinceHandover !== null ? `${s.daysSinceHandover} day${s.daysSinceHandover === 1 ? "" : "s"} since keys received` : s.actualLaunchDate ? `Soft launched ${formatDate(s.actualLaunchDate)}` : "Keys not received yet"}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
