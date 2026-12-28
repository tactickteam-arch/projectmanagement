import { MapPinOff } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { StoreMapLoader } from "@/components/store-map-loader";
import type { OverallStatus } from "@/generated/prisma/enums";
import { requirePageUser } from "@/lib/auth/dal";
import { GLANCE_LABELS, type GlanceState } from "@/lib/glance";
import { listStoreSummaries, type StoreSummary } from "@/lib/queries";
import { OVERALL_STATUS_LABELS, OVERALL_STATUS_ORDER } from "@/lib/status";
import { cn } from "@/lib/utils";

export const metadata = { title: "Map view" };

const STAGE_COLORS: Record<OverallStatus | "NONE", string> = {
  NONE: "#9ca3af",
  LOCATION_FINALISED: "#64748b",
  PREMISES_CLEARED: "#8b5cf6",
  TOKEN_PAID: "#6366f1",
  KEYS_RECEIVED: "#0ea5e9",
  FITOUT_IN_PROGRESS: "#f59e0b",
  READY_FOR_LAUNCH: "#10b981",
  LAUNCHED: "#047857",
  ON_HOLD: "#f97316",
  DROPPED: "#52525b",
};

const RAG_COLORS: Record<GlanceState, string> = { RED: "#dc2626", AMBER: "#f59e0b", GREEN: "#16a34a", DONE: "#0284c7", ON_HOLD: "#f97316", DROPPED: "#71717a" };
const RAG_WORDS: Record<GlanceState, string> = {
  RED: "a step is late or blocked",
  AMBER: "due soon, or waiting for an approval",
  GREEN: "on track",
  DONE: "launched",
  ON_HOLD: "set by HQ",
  DROPPED: "set by HQ",
};

/**
 * Spec: "India map with a pin per store, coloured by overall status". Asked for on 23 Dec 2026: a
 * clearer key, in 2–3 columns with bigger text. Pins can also be coloured Red / Amber / Green.
 */
export default async function MapPage({ searchParams }: PageProps<"/hq/map">) {
  const user = await requirePageUser(["SUPER_ADMIN", "REGIONAL_MANAGER", "TEAM_MEMBER"]);
  const sp = await searchParams;
  const byRag = sp.colour === "rag";
  const stores = await listStoreSummaries(user);
  const pinned = stores.filter((s) => s.lat !== null && s.lng !== null);
  const missing = stores.filter((s) => s.lat === null || s.lng === null);

  const stageOf = (s: StoreSummary) => s.overallStatus ?? "NONE";
  const key: { id: string; label: string; words?: string; color: string; count: number }[] = byRag
    ? (Object.keys(RAG_COLORS) as GlanceState[])
        .map((st) => ({ id: st, label: GLANCE_LABELS[st], words: RAG_WORDS[st], color: RAG_COLORS[st], count: stores.filter((s) => s.glance.state === st).length }))
        .filter((k) => k.count > 0 || ["RED", "AMBER", "GREEN", "DONE"].includes(k.id))
    : (["NONE", ...OVERALL_STATUS_ORDER] as (OverallStatus | "NONE")[]).map((st, i) => ({
        id: st,
        // The launch stages are numbered in order; On hold and Dropped are not stages.
        label: `${st === "ON_HOLD" || st === "DROPPED" ? "" : `${i + 1}. `}${st === "NONE" ? "Location filing" : OVERALL_STATUS_LABELS[st]}`,
        color: STAGE_COLORS[st],
        count: stores.filter((s) => stageOf(s) === st).length,
      }));

  const toggle = (
    <nav aria-label="Colour the pins by" className="inline-flex rounded-lg border bg-muted/60 p-0.5 text-sm">
      {[
        { on: !byRag, href: "/hq/map", label: "Stage" },
        { on: byRag, href: "/hq/map?colour=rag", label: "Red / Amber / Green" },
      ].map((v) => (
        <Link key={v.label} href={v.href} aria-current={v.on ? "page" : undefined} className={cn("rounded-md px-3 py-1 font-medium", v.on ? "bg-card shadow-sm ring-1 ring-border" : "text-muted-foreground hover:text-foreground")}>
          {v.label}
        </Link>
      ))}
    </nav>
  );

  return (
    <>
      <PageHeader title="Map view" description={`${pinned.length} of ${stores.length} store${stores.length === 1 ? "" : "s"} pinned. Map data © OpenStreetMap contributors.`} actions={toggle} />

      <section aria-labelledby="map-key" className="mb-4 rounded-xl border bg-card p-4 shadow-xs">
        <h2 id="map-key" className="mb-3 text-sm font-semibold">
          Key · pins coloured by {byRag ? "Red / Amber / Green" : "stage"}
        </h2>
        <ul className="grid grid-cols-2 gap-x-6 gap-y-2.5 md:grid-cols-3">
          {key.map((k) => (
            <li key={k.id} className={cn("flex items-center gap-2.5 text-[15px]", k.count === 0 && "text-muted-foreground")}>
              <span className={cn("size-4 shrink-0 rounded-full ring-2 ring-white shadow-[0_0_0_1px_rgb(0_0_0/0.15)]", k.count === 0 && "opacity-45")} style={{ background: k.color }} aria-hidden />
              <span className="min-w-0">
                <span className="font-medium">{k.label}</span>
                {k.words && <span className="block text-xs text-muted-foreground">{k.words}</span>}
              </span>
              <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums">{k.count}</span>
            </li>
          ))}
        </ul>
      </section>

      <StoreMapLoader
        stores={pinned.map((s) => ({
          id: s.id,
          name: s.name,
          storeCode: s.storeCode,
          city: s.city,
          lat: s.lat as number,
          lng: s.lng as number,
          progress: s.progressPercent,
          statusLabel: byRag ? `${GLANCE_LABELS[s.glance.state]} · ${s.glance.stateText}` : s.overallStatus ? OVERALL_STATUS_LABELS[s.overallStatus] : "Location filing",
          color: byRag ? RAG_COLORS[s.glance.state] : STAGE_COLORS[stageOf(s)],
        }))}
      />
      {missing.length > 0 && (
        <div className="mt-4 rounded-xl border border-dashed bg-card p-4">
          <p className="mb-2 flex items-center gap-2 text-sm font-medium">
            <MapPinOff className="size-4 text-muted-foreground" aria-hidden /> Not on the map yet (no pin): {missing.length}
          </p>
          <ul className="flex flex-wrap gap-2">
            {missing.map((s) => (
              <li key={s.id}>
                <Link href={`/stores/${s.id}`} className="inline-flex items-center gap-1.5 rounded-full border bg-muted/40 px-3 py-1 text-sm hover:bg-muted">
                  <span className="size-2.5 rounded-full" style={{ background: byRag ? RAG_COLORS[s.glance.state] : STAGE_COLORS[stageOf(s)] }} aria-hidden />
                  {s.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
