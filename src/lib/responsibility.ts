import type { ApprovalStatus, ModuleStatus, Role } from "@/generated/prisma/enums";
import { formatDateOnly, todayInIndia } from "@/lib/dates";
import { missingPrerequisites } from "@/lib/module-rules";
import { isDone, pendingGates } from "@/lib/status";
import { departmentsOf, STORE_OWNER_TEAM, teamLabel, teamsLabel, whoLabel } from "@/lib/teams";
import { getModuleDefinition } from "@/modules";

/**
 * Who a step is with (asked for after the 1 Dec 2026 demo): every step has a responsible person,
 * and an open step shows the person it is pending from, so management can see who holds up a store.
 */

/** An active user, as needed to work out team members for a store. */
export interface Person {
  id: string;
  name: string;
  role: Role;
  teams: string[];
  regionStates: string[];
}

export interface StoreRef {
  state: string;
  ownerId: string;
}

/**
 * Members of `teams` who can see the store — the same rule as the notification recipients
 * (src/lib/notify.ts teamRecipientsFor). "STORE_OWNER" adds the store's owner.
 */
export function teamMembers(people: readonly Person[], store: StoreRef, teams: readonly string[]): Person[] {
  const real = teams.filter((t) => t !== STORE_OWNER_TEAM);
  const members = people.filter(
    (p) =>
      p.role !== "STORE_OWNER" &&
      p.teams.some((t) => real.includes(t)) &&
      (p.role === "SUPER_ADMIN" || p.regionStates.includes(store.state) || (p.role === "TEAM_MEMBER" && p.regionStates.length === 0)),
  );
  const owner = teams.includes(STORE_OWNER_TEAM) ? people.find((p) => p.id === store.ownerId) : undefined;
  return owner ? [owner, ...members.filter((m) => m.id !== owner.id)] : members;
}

/**
 * Who is responsible for a step by default when a store is created. A step the store owner leads
 * (the owner's team listed first, e.g. Location filing) goes to the store's owner. Otherwise the
 * one person who can do it; when several people could (e.g. State Admin and Interiors), the one
 * working only in the store's state wins; otherwise nobody is picked and HQ, the regional manager or
 * a store creator assigns it.
 */
export function defaultAssignee(people: readonly Person[], store: StoreRef, editTeams: readonly string[]): string | null {
  if (editTeams[0] === STORE_OWNER_TEAM && people.some((p) => p.id === store.ownerId)) return store.ownerId;
  const candidates = teamMembers(people, store, editTeams);
  if (candidates.length === 1) return candidates[0].id;
  const local = candidates.filter((p) => p.role !== "STORE_OWNER" && p.role !== "SUPER_ADMIN" && p.regionStates.includes(store.state));
  return local.length === 1 ? local[0].id : null;
}

export interface StepForPending {
  moduleType: string;
  displayName: string;
  code: string;
  status: ModuleStatus;
  approvalStatus: ApprovalStatus;
  details: unknown;
  editTeams: readonly string[];
  approverTeam: string | null;
  assignee: { id: string; name: string } | null;
  /** YYYY-MM-DD */
  actualStart: string | null;
  /** ISO timestamps */
  completedAt: string | null;
  approvedAt: string | null;
}

export interface PendingFrom {
  /** work: the responsible person does the step; approval: the approving team; record: a record
   * after approval (e.g. HO's payment); earlier: an earlier step must be done first. */
  stage: "work" | "approval" | "record" | "earlier";
  /** People it is pending with. Empty = nobody assigned (work) or no team member found. */
  names: string[];
  /** Their user ids (same order as names). */
  ids: string[];
  /** Team(s) behind the names, e.g. "Boss + CEO". */
  team: string;
  /** The same teams as keys (e.g. ["LEADERSHIP"]): the departments it is pending with now. */
  teamKeys: string[];
  /** What they have to do, e.g. "approval", "Token advance payment", "not assigned yet". */
  note: string;
  /** For stage "earlier": the earlier step the delay sits with, e.g. "6·2 Furniture". */
  viaStep: string | null;
  /** Since when it has been with them (YYYY-MM-DD), where known. */
  since: string | null;
  /** One line for tables and Excel. */
  text: string;
}

/** "A", "A or B", "A, B or C", "A, B, C +2 more". */
export function joinNames(names: readonly string[], max = 3): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length > max) return `${names.slice(0, max).join(", ")} +${names.length - max} more`;
  return `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
}

const isoDay = (ts: string | null) => (ts ? formatDateOnly(todayInIndia(new Date(ts))) : null);

function own(step: StepForPending, people: readonly Person[], store: StoreRef): PendingFrom {
  const def = getModuleDefinition(step.moduleType);
  const team = teamsLabel(step.editTeams);

  // Waiting for approval.
  if (step.status === "COMPLETED" && step.approvalStatus === "PENDING" && step.approverTeam) {
    const members = teamMembers(people, store, [step.approverTeam]);
    const names = members.map((p) => p.name);
    const t = teamLabel(step.approverTeam);
    return {
      stage: "approval",
      names,
      ids: members.map((p) => p.id),
      team: t,
      teamKeys: [step.approverTeam],
      note: "approval",
      viaStep: null,
      since: isoDay(step.completedAt),
      text: `${t} approval${names.length ? `: ${joinNames(names)}` : ""}`,
    };
  }
  // Approved, waiting for a gating record (HO pays the token advance).
  if (step.status === "COMPLETED" && step.approvalStatus === "APPROVED") {
    const gate = (def?.afterApproval ?? []).find((a) => pendingGates(step).includes(a.key));
    if (gate) {
      const members = teamMembers(people, store, gate.teams);
      const names = members.map((p) => p.name);
      return {
        stage: "record",
        names,
        ids: members.map((p) => p.id),
        team: whoLabel(gate.teams),
        teamKeys: departmentsOf(gate.teams),
        note: gate.label,
        viaStep: null,
        since: isoDay(step.approvedAt),
        text: `${gate.label}${names.length ? `: ${joinNames(names)}` : ` (${whoLabel(gate.teams)})`}`,
      };
    }
  }
  // The step's own work: the responsible person, else its teams.
  if (step.assignee) {
    return {
      stage: "work",
      names: [step.assignee.name],
      ids: [step.assignee.id],
      team,
      teamKeys: [...step.editTeams],
      note: step.status === "NOT_STARTED" ? "to start" : step.status === "BLOCKED" ? "blocked" : step.approvalStatus === "REJECTED" ? "sent back" : "in progress",
      viaStep: null,
      since: step.status === "NOT_STARTED" ? null : step.actualStart,
      text: step.assignee.name,
    };
  }
  return {
    stage: "work",
    names: [],
    ids: [],
    team,
    teamKeys: [...step.editTeams],
    note: "not assigned yet",
    viaStep: null,
    since: step.status === "NOT_STARTED" ? null : step.actualStart,
    text: `Not assigned (${team || "HQ"})`,
  };
}

/**
 * Pending-from for every step of one store (null = done). A step that cannot start yet is pending
 * with whoever holds the earlier step it waits for, so the delay is shown where it really sits.
 */
export function pendingFromAll(steps: readonly StepForPending[], people: readonly Person[], store: StoreRef): Map<string, PendingFrom | null> {
  const byType = new Map(steps.map((s) => [s.moduleType, s]));
  const out = new Map<string, PendingFrom | null>();
  const visiting = new Set<string>();

  const resolve = (s: StepForPending): PendingFrom | null => {
    if (out.has(s.moduleType)) return out.get(s.moduleType) ?? null;
    if (isDone(s)) {
      out.set(s.moduleType, null);
      return null;
    }
    let result: PendingFrom;
    const missing = s.status === "NOT_STARTED" ? missingPrerequisites(s.moduleType, steps) : [];
    const earlier = missing.map((t) => byType.get(t)).find((x): x is StepForPending => !!x);
    if (earlier && !visiting.has(s.moduleType)) {
      visiting.add(s.moduleType);
      const up = resolve(earlier);
      visiting.delete(s.moduleType);
      const via = up?.viaStep ?? `${earlier.code} ${earlier.displayName}`;
      result = up
        ? { ...up, stage: "earlier", viaStep: via, text: `${up.text} — on ${via}` }
        : { stage: "earlier", names: [], ids: [], team: "", teamKeys: [], note: "earlier step", viaStep: via, since: null, text: `Waiting for ${via}` };
    } else {
      result = own(s, people, store);
    }
    out.set(s.moduleType, result);
    return result;
  };

  for (const s of steps) resolve(s);
  return out;
}

/** Status in plain words for reports: Done, Waiting for approval, Sent back, In Progress, … */
export function stepStatusLabel(s: Pick<StepForPending, "status" | "approvalStatus" | "moduleType" | "details">, waitingForEarlier: boolean): string {
  if (isDone(s)) return "Done";
  if (s.status === "COMPLETED" && s.approvalStatus === "PENDING") return "Waiting for approval";
  if (s.status === "COMPLETED" && s.approvalStatus === "APPROVED") return "Approved — record pending";
  if (s.approvalStatus === "REJECTED" && s.status !== "COMPLETED") return "Sent back";
  if (s.status === "BLOCKED") return "Blocked";
  if (s.status === "IN_PROGRESS") return "In Progress";
  return waitingForEarlier ? "Not Started (waiting for an earlier step)" : "Not Started";
}
