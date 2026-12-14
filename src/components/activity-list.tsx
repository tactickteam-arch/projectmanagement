import { ACTION_LABELS } from "@/lib/activity";
import { floorLabel } from "@/lib/floors";
import { formatDate, formatDateTime } from "@/lib/format";
import { OVERALL_STATUS_LABELS, MODULE_STATUS_LABELS } from "@/lib/status";

interface Entry {
  id: string;
  action: string;
  userName: string;
  createdAt: string;
  storeModuleId: string | null;
  oldValue: unknown;
  newValue: unknown;
}

const FIELD_LABELS: Record<string, string> = {
  status: "status",
  blockerReason: "blocker reason",
  plannedStart: "planned start",
  plannedEnd: "planned end",
  actualStart: "actual start",
  actualEnd: "actual end",
  vendorName: "vendor",
  vendorPhone: "vendor phone",
  estCost: "estimated cost",
  actualCost: "actual cost",
  remarks: "remarks",
  details: "step details",
  targetLaunchDate: "target launch",
  actualLaunchDate: "soft launch date",
  keyHandoverDate: "keys received (Day 0)",
  overallStatus: "overall status",
  name: "name",
  address: "address",
  area: "area",
  pincode: "PIN code",
  lat: "map pin latitude",
  lng: "map pin longitude",
  floors: "floor(s)",
  floorOther: "other floor",
  floor: "floor",
  carpetAreaSqft: "carpet area (sq ft)",
  frontageFt: "frontage (ft)",
  expectedKeyDate: "expected key date",
};

function fmt(key: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (key === "overallStatus") return OVERALL_STATUS_LABELS[v as keyof typeof OVERALL_STATUS_LABELS] ?? "Location filing";
  if (key === "status") return MODULE_STATUS_LABELS[v as keyof typeof MODULE_STATUS_LABELS] ?? String(v);
  if (key === "floors" && Array.isArray(v)) return v.length ? v.map((f) => floorLabel(f)).join(", ") : "—";
  if (key === "floor") return floorLabel(v as Parameters<typeof floorLabel>[0]);
  if (typeof v === "object") return "updated";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return formatDate(v);
  return String(v).slice(0, 80);
}

function describe(e: Entry, moduleNames: Record<string, string>): string {
  const base = ACTION_LABELS[e.action] ?? e.action;
  const mod = e.storeModuleId ? moduleNames[e.storeModuleId] : null;
  const nv = (e.newValue ?? {}) as Record<string, unknown>;
  const ov = (e.oldValue ?? {}) as Record<string, unknown>;
  if (e.action === "module.updated" || e.action === "store.updated") {
    const parts = Object.keys(nv).map((k) =>
      k === "details" ? "step details" : `${FIELD_LABELS[k] ?? k}: ${fmt(k, ov[k])} → ${fmt(k, nv[k])}`,
    );
    return `${base}${mod ? ` · ${mod}` : ""} — ${parts.join("; ")}`;
  }
  if (e.action === "store.status_auto" || e.action === "store.status_override") {
    return `${base}: ${fmt("overallStatus", ov.overallStatus)} → ${fmt("overallStatus", nv.overallStatus)}`;
  }
  if (e.action === "module.rejected" || e.action === "module.approved") {
    return `${base}${mod ? ` · ${mod}` : ""}${nv.as ? ` as ${String(nv.as)}` : ""}${nv.comment ? ` — “${String(nv.comment)}”` : ""}`;
  }
  if (e.action === "module.after_approval" || e.action === "key_handover.accepted") {
    const parts = Object.entries(nv).map(([k, v]) => `${FIELD_LABELS[k] ?? (k === "apxPoNumber" ? "APX PO" : k)}: ${fmt(k, v)}`);
    return `${base}${mod ? ` · ${mod}` : ""}${parts.length ? ` — ${parts.join("; ")}` : ""}`;
  }
  if (e.action === "attachment.added" || e.action === "attachment.removed") {
    const v = e.action === "attachment.added" ? nv : ov;
    return `${base}${mod ? ` · ${mod}` : ""} — ${String(v.fileName ?? "")}`;
  }
  if (e.action === "module.assigned") {
    return `${base}${mod ? ` · ${mod}` : ""}: ${String(ov.responsible ?? "Not assigned")} → ${String(nv.responsible ?? "Not assigned")}`;
  }
  if (e.action.startsWith("snag.")) {
    const v = e.action === "snag.removed" ? ov : nv;
    const who = e.action === "snag.assigned" ? `: ${String(ov.responsible ?? "Not assigned")} → ${String(nv.responsible ?? "Not assigned")}` : "";
    const extra = e.action === "snag.raised" ? [nv.team && `${String(nv.team)} fixes it`, nv.responsible && `responsible ${String(nv.responsible)}`, nv.due && `by ${fmt("dueDate", nv.due)}`].filter(Boolean).join(", ") : "";
    return `${base} — “${String(v.title ?? "")}”${who}${extra ? ` (${extra})` : ""}${nv.note ? ` — ${String(nv.note)}` : ""}`;
  }
  if (e.action === "design.approved" || e.action === "design.unlocked") return `${base}${nv.design ? ` · ${String(nv.design)}` : ""} — ${String(nv.fileName ?? "")}`;
  if (e.action === "site_update.added") return `${base}${nv.step ? ` · ${String(nv.step)}` : ""}${nv.note ? ` — ${String(nv.note)}` : ""}`;
  if (e.action === "store.expected_keys") return `${base}: ${fmt("expectedKeyDate", ov.expectedKeyDate)} → ${fmt("expectedKeyDate", nv.expectedKeyDate)}`;
  if (e.action === "comment.added") return `${base}${mod ? ` on ${mod}` : ""} — “${String(nv.text ?? "")}”`;
  if (e.action === "key_handover.recorded") return `${base} — ${String(nv.keyHandoverDate ?? "")}, received by ${String(nv.receivedBy ?? "")}`;
  return `${base}${mod ? ` · ${mod}` : ""}`;
}

/** Spec: "Activity log on every store: who changed what, and when". */
export function ActivityList({ entries, moduleNames }: { entries: Entry[]; moduleNames: Record<string, string> }) {
  if (!entries.length) return <p className="text-sm text-muted-foreground">No activity yet.</p>;
  return (
    <ol className="relative space-y-4 border-l pl-5">
      {entries.map((e) => (
        <li key={e.id} className="relative">
          <span className="absolute top-1.5 -left-[25px] size-2.5 rounded-full border-2 border-card bg-muted-foreground/60" aria-hidden />
          <p className="text-sm">
            <span className="font-medium">{e.userName}</span> <span className="text-muted-foreground">{describe(e, moduleNames)}</span>
          </p>
          <p className="text-xs text-muted-foreground">{formatDateTime(e.createdAt)}</p>
        </li>
      ))}
    </ol>
  );
}
