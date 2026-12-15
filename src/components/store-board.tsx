import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { formatDate } from "@/lib/format";
import { GLANCE_LABELS, type GlanceDot, type GlanceState, type StoreGlance } from "@/lib/glance";
import type { StoreSummary } from "@/lib/queries";
import type { Rag } from "@/lib/status";
import { cn } from "@/lib/utils";

/** Colours of the at-a-glance states. The state is always written next to the colour. */
const STATE_STYLE: Record<GlanceState, { pill: string; dot: string; edge: string }> = {
  RED: { pill: "bg-red-50 text-red-800 ring-red-200", dot: "bg-status-blocked", edge: "border-l-status-blocked" },
  AMBER: { pill: "bg-amber-50 text-amber-900 ring-amber-300", dot: "bg-status-progress", edge: "border-l-status-progress" },
  GREEN: { pill: "bg-emerald-50 text-emerald-800 ring-emerald-200", dot: "bg-status-completed", edge: "border-l-status-completed" },
  DONE: { pill: "bg-emerald-700 text-white ring-emerald-700", dot: "bg-emerald-600", edge: "border-l-emerald-600" },
  ON_HOLD: { pill: "bg-orange-50 text-orange-800 ring-orange-200", dot: "bg-orange-400", edge: "border-l-orange-400" },
  DROPPED: { pill: "bg-zinc-200 text-zinc-700 ring-zinc-300", dot: "bg-zinc-400", edge: "border-l-zinc-400" },
};

const RAG_STATE: Record<Rag, GlanceState> = { R: "RED", A: "AMBER", G: "GREEN" };

/** "Red · late 3 days" — the state word, then the reason in plain words. */
export function GlancePill({ state, text, className }: { state: GlanceState; text?: string | null; className?: string }) {
  const s = STATE_STYLE[state];
  return (
    <span className={cn("inline-flex max-w-full items-baseline gap-1.5 rounded-xl px-2.5 py-0.5 text-xs ring-1 ring-inset", s.pill, className)}>
      <span className={cn("size-2 shrink-0 self-center rounded-full", state === "DONE" ? "bg-white" : s.dot)} aria-hidden />
      <span className="shrink-0 font-semibold">{GLANCE_LABELS[state]}</span>
      {text && <span className="min-w-0">· {text}</span>}
    </span>
  );
}

/** The same pill for one step's RAG colour (My tasks). Nothing while the step is not reached yet. */
export function StepRagPill({ rag, text }: { rag: Rag | null; text: string }) {
  if (!rag) return null;
  return <GlancePill state={RAG_STATE[rag]} text={text} />;
}

/** Every launch step as a dot (● done, ○ to do), the current step highlighted, a small gap between SOP stages. */
export function StepDots({ dots, state, size = "sm", className }: { dots: GlanceDot[]; state: GlanceState; size?: "sm" | "md"; className?: string }) {
  const done = dots.filter((d) => d.done).length;
  const cur = dots.find((d) => d.current);
  const dim = size === "md" ? "size-2.5 sm:size-3" : "size-[7px]";
  return (
    <span
      role="img"
      aria-label={`${done} of ${dots.length} steps done${cur ? `. Now: ${cur.code} ${cur.name}` : ""}`}
      className={cn("inline-flex items-center", size === "md" ? "gap-[3px] sm:gap-1" : "gap-[3px]", className)}
    >
      {dots.map((d, i) => (
        <span
          key={d.moduleType}
          title={`${d.code} ${d.name}: ${d.done ? "done" : d.current ? "now" : "to do"}`}
          className={cn(
            "shrink-0 rounded-full",
            dim,
            i > 0 && dots[i - 1].stage !== d.stage && (size === "md" ? "ml-1.5 sm:ml-2" : "ml-1"),
            d.current
              ? cn(STATE_STYLE[state].dot, "ring-2 ring-foreground/70 ring-offset-1 ring-offset-card")
              : d.done
                ? state === "DONE"
                  ? "bg-emerald-600"
                  : "bg-slate-600"
                : "border border-slate-400 bg-card",
          )}
        />
      ))}
    </span>
  );
}

/** Who the current step is waiting on, and what for. */
function WaitingOn({ g }: { g: StoreGlance }) {
  if (!g.waitingOn) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="min-w-0">
      <span className={cn("font-medium", g.waitingOn === "Not assigned" && "text-amber-800")}>{g.waitingOn}</span>
      {g.waitingNote && <span className="block truncate text-xs text-muted-foreground">{g.waitingNote}</span>}
    </span>
  );
}

function Launch({ g }: { g: StoreGlance }) {
  return <span className={cn(g.launched && "font-medium text-emerald-700")}>{g.launchDate ? formatDate(g.launchDate) : "—"}</span>;
}

/**
 * HQ home: one row per store — the steps as dots, the step it is on now, who it waits on, the
 * launch date and one status. A card on phones, one line per store on wide screens. Tap a row to
 * open the store.
 */
export function StoreBoard({ stores }: { stores: StoreSummary[] }) {
  return (
    <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
      <div className="board-row board-head hidden border-b bg-muted/50 px-4 py-2.5 text-xs font-medium text-muted-foreground xl:grid" aria-hidden>
        <span data-a="store">Store</span>
        <span data-a="dots">Launch steps · step now</span>
        <span data-a="wait">Waiting on</span>
        <span data-a="launch">Launch</span>
        <span data-a="status">Status</span>
      </div>
      <ul className="divide-y">
        {stores.map((s) => {
          const g = s.glance;
          return (
            <li key={s.id}>
              <Link
                href={`/stores/${s.id}`}
                className={cn(
                  "board-row border-l-4 px-4 py-3 text-sm transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                  STATE_STYLE[g.state].edge,
                )}
              >
                <span data-a="store" className="flex min-w-0 items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block font-semibold">{s.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {s.city} · <span className="font-mono text-[11px]">{s.storeCode}</span>
                    </span>
                  </span>
                  <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground md:hidden" aria-hidden />
                </span>
                <span data-a="dots" className="flex items-center gap-2">
                  <StepDots dots={g.dots} state={g.state} />
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {g.doneCount}/{g.total}
                  </span>
                </span>
                <span data-a="now" className="min-w-0">
                  <span className="text-xs text-muted-foreground xl:sr-only">Step now: </span>
                  {g.current ? (
                    <span className="font-medium">
                      <span className="mr-1 text-xs text-muted-foreground">{g.current.code}</span>
                      {g.current.name}
                    </span>
                  ) : (
                    <span className="font-medium">{g.launched ? "Launched" : "—"}</span>
                  )}
                </span>
                <span data-a="wait" className="flex min-w-0 items-baseline gap-1">
                  <span className="shrink-0 text-xs text-muted-foreground xl:sr-only">Waiting on: </span>
                  <WaitingOn g={g} />
                </span>
                <span data-a="launch" className="whitespace-nowrap">
                  <span className="text-xs text-muted-foreground xl:sr-only">{g.launched ? "Launched: " : "Launch: "}</span>
                  <Launch g={g} />
                </span>
                <span data-a="status" className="flex min-w-0 flex-col items-start gap-0.5 md:items-end xl:items-start">
                  <span className="sr-only">Status: </span>
                  <GlancePill state={g.state} text={g.stateText} />
                  {g.otherLate > 0 && <span className="text-[11px] text-red-700">+{g.otherLate} more late or blocked</span>}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Board filter chips: URL value, state, and what the state means in words. */
export const BOARD_FILTERS: { key: string; state: GlanceState; words: string | null }[] = [
  { key: "red", state: "RED", words: "late or blocked" },
  { key: "amber", state: "AMBER", words: "due soon or waiting" },
  { key: "green", state: "GREEN", words: "on track" },
  { key: "done", state: "DONE", words: "launched" },
  { key: "hold", state: "ON_HOLD", words: null },
  { key: "dropped", state: "DROPPED", words: null },
];

/** Count of stores per state; each chip filters the board (tap it again to show every store). */
export function BoardSummary({ stores, active, hrefFor }: { stores: StoreSummary[]; active: string | null; hrefFor: (key: string | null) => string }) {
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Stores by status">
      {BOARD_FILTERS.map((f) => {
        const n = stores.filter((s) => s.glance.state === f.state).length;
        if (n === 0 && !f.words) return null;
        const on = active === f.key;
        return (
          <li key={f.key}>
            <Link
              href={hrefFor(on ? null : f.key)}
              aria-current={on ? "true" : undefined}
              className={cn(
                "inline-flex min-h-9 items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-sm shadow-xs transition-colors hover:bg-muted/50",
                on && "border-foreground/60 ring-2 ring-foreground/20",
                n === 0 && "text-muted-foreground",
              )}
            >
              <span className={cn("size-2.5 rounded-full", STATE_STYLE[f.state].dot)} aria-hidden />
              <span className="font-semibold tabular-nums">{n}</span>
              <span>
                <span className="font-medium">{GLANCE_LABELS[f.state]}</span>
                {f.words && <span className="text-muted-foreground"> · {f.words}</span>}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Top of the store page: where the store is, what is next and who it is waiting on. */
export function StoreNow({ storeId, g }: { storeId: string; g: StoreGlance }) {
  const stepLink = (st: { moduleType: string; code: string; name: string }) => (
    <Link href={`/stores/${storeId}/modules/${st.moduleType}`} className="font-medium hover:underline">
      <span className="mr-1 font-mono text-xs text-muted-foreground">{st.code}</span>
      {st.name}
    </Link>
  );
  return (
    <section aria-labelledby="store-now-title" className={cn("rounded-lg border border-l-4 bg-card p-4 shadow-xs", STATE_STYLE[g.state].edge)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="store-now-title" className="flex flex-wrap items-center gap-2 text-sm font-medium text-muted-foreground">
          Where it is now <GlancePill state={g.state} text={g.stateText} className="text-sm" />
          {g.otherLate > 0 && <span className="text-xs font-normal text-red-700">+{g.otherLate} more late or blocked</span>}
        </h2>
        <span className="text-sm tabular-nums text-muted-foreground">
          {g.doneCount} of {g.total} steps done
        </span>
      </div>
      <StepDots dots={g.dots} state={g.state} size="md" className="mt-3 flex-wrap" />
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Step now</dt>
          <dd className="mt-0.5">{g.current ? stepLink(g.current) : <span className="font-medium">{g.launched ? "Launched" : "—"}</span>}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Waiting on</dt>
          <dd className="mt-0.5">
            <span className={cn("font-medium", g.waitingOn === "Not assigned" && "text-amber-800")}>{g.waitingOn ?? "—"}</span>
            {g.waitingNote && <span className="text-muted-foreground"> · {g.waitingNote}</span>}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">Next</dt>
          <dd className="mt-0.5">{g.next ? stepLink(g.next) : <span className="text-muted-foreground">—</span>}</dd>
        </div>
      </dl>
    </section>
  );
}
