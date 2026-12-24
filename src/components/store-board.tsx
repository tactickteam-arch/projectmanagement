import { AlertTriangle, Check, ChevronRight, CircleDashed, Hourglass, UserX } from "lucide-react";
import Link from "next/link";
import { daysBetween, parseDateOnly, todayInIndia } from "@/lib/dates";
import type { DeptStepState, DeptView } from "@/lib/department";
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

const AVATAR = ["bg-indigo-100 text-indigo-700", "bg-sky-100 text-sky-700", "bg-teal-100 text-teal-700", "bg-violet-100 text-violet-700", "bg-rose-100 text-rose-700", "bg-lime-100 text-lime-800", "bg-orange-100 text-orange-700", "bg-fuchsia-100 text-fuchsia-700"];

/** Initials in a coloured circle; the same name always gets the same colour. */
export function Initials({ name, className }: { name: string; className?: string }) {
  const clean = name.replace(/\(.*?\)/g, "").replace(/[^\p{L}\s]/gu, " ").trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  const text = ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  let h = 0;
  for (const ch of clean) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <span className={cn("grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-semibold", AVATAR[h % AVATAR.length], className)} aria-hidden>
      {text}
    </span>
  );
}

/** Who the current step is waiting on, and what for. */
function WaitingOn({ g }: { g: StoreGlance }) {
  if (!g.waitingOn) return <span className="text-muted-foreground">—</span>;
  const nobody = g.waitingOn === "Not assigned";
  return (
    <span className="flex min-w-0 items-center gap-2">
      {nobody ? (
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-amber-100 text-amber-700" aria-hidden>
          <UserX className="size-3.5" />
        </span>
      ) : (
        <Initials name={g.waitingOn} />
      )}
      <span className="min-w-0">
        <span className={cn("block truncate font-medium", nobody && "text-amber-800")}>{g.waitingOn}</span>
        {g.waitingNote && <span className="block truncate text-xs text-muted-foreground">{g.waitingNote}</span>}
      </span>
    </span>
  );
}

function Launch({ g, today }: { g: StoreGlance; today: Date }) {
  if (!g.launchDate) return <span className="text-muted-foreground">—</span>;
  const n = daysBetween(today, parseDateOnly(g.launchDate));
  return (
    <span className="xl:block">
      <span className={cn("xl:block", g.launched && "font-medium text-emerald-700")}>{formatDate(g.launchDate)}</span>
      {!g.launched && g.state !== "DROPPED" && (
        <span className={cn("text-xs xl:block", n < 0 ? "text-red-700" : "text-muted-foreground")}>
          <span className="xl:hidden" aria-hidden>
            {" · "}
          </span>
          {n < 0 ? `target passed ${-n}d ago` : n === 0 ? "today" : `in ${n} day${n === 1 ? "" : "s"}`}
        </span>
      )}
    </span>
  );
}

const DEPT_STATE: Record<DeptStepState, { chip: string; seg: string; Icon: typeof Check; word: string }> = {
  done: { chip: "bg-emerald-50 text-emerald-800 ring-emerald-200", seg: "bg-emerald-500", Icon: Check, word: "done" },
  late: { chip: "bg-red-50 text-red-800 ring-red-200", seg: "bg-red-500", Icon: AlertTriangle, word: "late" },
  now: { chip: "bg-sky-50 text-sky-800 ring-sky-200", seg: "bg-sky-500", Icon: Hourglass, word: "with them now" },
  waiting: { chip: "bg-muted text-muted-foreground ring-border", seg: "bg-slate-300", Icon: CircleDashed, word: "not reached yet" },
};

/** "Q Interiors vendor quotation" → "Interiors vendor quotation" (step codes have no spaces). */
const withoutCode = (step: string | null) => (step ? step.slice(step.indexOf(" ") + 1) : "an earlier step");

/**
 * Under a board row when a department is picked: a small bar with one block per step of the
 * department (green done, red late, blue with them now, grey not reached), then the late steps and
 * the steps with them now, each linked to the step.
 */
function DeptStrip({ storeId, view, edge }: { storeId: string; view: DeptView; edge: string }) {
  const shown = view.steps.filter((s) => s.state === "late" || s.state === "now");
  const notReached = view.steps.filter((s) => s.state === "waiting").length;
  return (
    <div className={cn("flex flex-wrap items-center gap-x-2 gap-y-1.5 border-l-4 bg-violet-50/50 px-4 py-2 text-xs", edge)}>
      <span className="mr-1 inline-flex items-center gap-2 font-medium text-violet-900">
        {view.label}
        <span className="flex gap-0.5" role="img" aria-label={`${view.done} of ${view.total} of its steps done`}>
          {view.steps.map((s) => (
            <span key={s.moduleType} className={cn("h-2 w-3 rounded-[3px]", DEPT_STATE[s.state].seg)} title={`${s.code} ${s.name}: ${DEPT_STATE[s.state].word}`} />
          ))}
        </span>
        <span className="font-normal text-muted-foreground tabular-nums">
          {view.done}/{view.total} done
        </span>
      </span>
      {shown.map((s) => {
        const c = DEPT_STATE[s.state];
        const why = s.state === "late" ? (s.pendingStage === "earlier" ? `late ${s.daysLate}d, held up by ${withoutCode(s.viaStep)}` : `late ${s.daysLate}d`) : c.word;
        return (
          <Link
            key={s.moduleType}
            href={`/stores/${storeId}/modules/${s.moduleType}`}
            className={cn("inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 ring-1 ring-inset hover:underline", c.chip)}
            title={`${s.code} ${s.name}: ${why}`}
          >
            <c.Icon className="size-3 shrink-0" aria-hidden />
            <span className="truncate">
              {s.name} <span className="font-medium">· {why}</span>
            </span>
          </Link>
        );
      })}
      {!shown.length && <span className="text-muted-foreground">{view.done === view.total ? "All of its steps are done." : "Nothing late or waiting on them."}</span>}
      {shown.length > 0 && notReached > 0 && <span className="text-muted-foreground">+{notReached} not reached yet</span>}
    </div>
  );
}

/**
 * HQ home: one row per store — the steps as dots, the step it is on now, who it waits on, the
 * launch date and one status. A card on phones, one line per store on wide screens. Tap a row to
 * open the store. With a department picked, each row also lists that department's steps.
 */
export function StoreBoard({ stores, dept, bare }: { stores: StoreSummary[]; dept?: Map<string, DeptView> | null; bare?: boolean }) {
  const today = todayInIndia();
  return (
    <div className={cn("overflow-hidden bg-card", !bare && "rounded-lg border shadow-xs")}>
      <div className="board-row board-head hidden border-b bg-muted/40 px-4 py-2.5 text-xs font-medium tracking-wide text-muted-foreground uppercase xl:grid" aria-hidden>
        <span data-a="store">Store</span>
        <span data-a="dots">Launch steps · step now</span>
        <span data-a="wait">Waiting on</span>
        <span data-a="launch">Launch</span>
        <span data-a="status">Status</span>
      </div>
      <ul className="divide-y">
        {stores.map((s) => {
          const g = s.glance;
          const dv = dept?.get(s.id) ?? null;
          return (
            <li key={s.id}>
              <Link
                href={`/stores/${s.id}`}
                className={cn(
                  "board-row border-l-4 px-4 py-3 text-sm transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                  STATE_STYLE[g.state].edge,
                  dv && "hover:bg-violet-50/60",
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
                      <span className="mr-1 font-mono text-xs text-muted-foreground">{g.current.code}</span>
                      {g.current.name}
                    </span>
                  ) : (
                    <span className="font-medium">{g.launched ? "Launched" : "—"}</span>
                  )}
                </span>
                <span data-a="wait" className="flex min-w-0 items-center gap-1">
                  <span className="shrink-0 text-xs text-muted-foreground xl:sr-only">Waiting on: </span>
                  <WaitingOn g={g} />
                </span>
                <span data-a="launch" className="whitespace-nowrap">
                  <span className="text-xs text-muted-foreground xl:sr-only">{g.launched ? "Launched: " : "Launch: "}</span>
                  <Launch g={g} today={today} />
                </span>
                <span data-a="status" className="flex min-w-0 flex-col items-start gap-0.5 md:items-end xl:items-start">
                  <span className="sr-only">Status: </span>
                  <GlancePill state={g.state} text={g.stateText} />
                  {g.otherLate > 0 && <span className="text-[11px] text-red-700">+{g.otherLate} more late or blocked</span>}
                </span>
              </Link>
              {dv && <DeptStrip storeId={s.id} view={dv} edge={STATE_STYLE[g.state].edge} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Key to the board: what the dots and colours mean. */
export function BoardLegend() {
  const dot = (cls: string) => <span className={cn("inline-block size-2 rounded-full", cls)} aria-hidden />;
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">{dot("bg-slate-600")} done</span>
      <span className="inline-flex items-center gap-1.5">{dot("border border-slate-400 bg-card")} to do</span>
      <span className="inline-flex items-center gap-1.5">{dot("bg-status-progress ring-2 ring-foreground/70 ring-offset-1")} the step it is on now</span>
      <span className="inline-flex items-center gap-1.5">{dot("bg-status-blocked")} Red: a step is late or blocked</span>
      <span className="inline-flex items-center gap-1.5">{dot("bg-status-progress")} Amber: due within 3 days, late to start, or waiting for an approval or payment</span>
      <span className="inline-flex items-center gap-1.5">{dot("bg-status-completed")} Green: on track</span>
    </div>
  );
}

/** Top of the store page: where the store is, what is next and who it is waiting on. */
export function StoreNow({ storeId, g, action }: { storeId: string; g: StoreGlance; action?: React.ReactNode }) {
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
        <span className="flex items-center gap-3">
          <span className="text-sm tabular-nums text-muted-foreground">
            {g.doneCount} of {g.total} steps done
          </span>
          {action}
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
