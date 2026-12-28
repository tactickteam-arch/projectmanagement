import "server-only";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import type { CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { todayInIndia } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import { formatDateTime } from "@/lib/format";
import { notifyUsers } from "@/lib/notify";
import { reminderMessage } from "@/lib/reminder-text";
import { trackedStoreSelect, trackingContext, trackSteps } from "@/lib/step-tracking";

/**
 * "Send reminder" (asked for on 23 Dec 2026): a senior person nudges whoever a step is pending with
 * — the responsible person, the approving team (e.g. RK's approval) or, when the step waits for an
 * earlier one, whoever holds that earlier step. It arrives as an alert (and an e-mail once e-mail is
 * on). One reminder per step every few hours, so nobody is flooded.
 */

export const REMINDER_GAP_HOURS = 4;
/** Advisory lock namespace for reminders (two-key form, so it never meets the one-key store-code lock). */
const REMINDER_LOCK = 72_640_002;
export const RemindInput = z.object({ note: z.string().trim().max(300).optional().default("") });

export interface ReminderTarget {
  /** People the reminder goes to, without the sender. */
  ids: string[];
  names: string[];
  /** What they are asked to do, e.g. "RK approval", "Token advance payment", "in progress". */
  what: string;
  /** The step the reminder is about for them (the earlier step when it is held up). */
  stepLabel: string;
  daysLate: number;
}

/** Who a reminder about this step would go to now; null when the step is done. */
export async function reminderTarget(user: CurrentUser, moduleId: string): Promise<{ target: ReminderTarget | null; store: { id: string; name: string; storeCode: string; state: string; ownerId: string }; moduleType: string; stepName: string }> {
  const mod = await prisma.storeModule.findUnique({ where: { id: moduleId }, select: { storeId: true, moduleType: true } });
  if (!mod) throw notFound("Step not found");
  const store = await prisma.store.findUnique({ where: { id: mod.storeId }, select: { ...trackedStoreSelect, name: true, storeCode: true } });
  if (!store || !can.viewStore(user, store)) throw notFound("Step not found");
  const ctx = await trackingContext(prisma);
  const step = trackSteps(store, ctx.templates, ctx.people, todayInIndia()).find((s) => s.moduleType === mod.moduleType);
  if (!step) throw notFound("Step not found");
  const ref = { id: store.id, name: store.name, storeCode: store.storeCode, state: store.state, ownerId: store.ownerId };
  const pf = step.pendingFrom;
  if (step.done || !pf) return { target: null, store: ref, moduleType: mod.moduleType, stepName: step.displayName };
  const keep = pf.ids.map((id, i) => ({ id, name: pf.names[i] })).filter((p) => p.id !== user.id);
  return {
    store: ref,
    moduleType: mod.moduleType,
    stepName: step.displayName,
    target: {
      ids: keep.map((p) => p.id),
      names: keep.map((p) => p.name),
      what: pf.stage === "approval" ? `${pf.team} approval` : pf.stage === "record" ? pf.note : pf.stage === "earlier" ? `${step.code} ${step.displayName} is waiting for it` : pf.note,
      stepLabel: pf.stage === "earlier" ? (pf.viaStep ?? `${step.code} ${step.displayName}`) : `${step.code} ${step.displayName}`,
      daysLate: step.overdue ? (step.daysLate ?? 0) : 0,
    },
  };
}

/** POST /api/modules/:id/remind — { note? }. Returns who was reminded. */
export async function sendReminder(user: CurrentUser, moduleId: string, raw: unknown): Promise<{ sentTo: string[] }> {
  const { note } = RemindInput.parse(raw ?? {});
  const { target, store, stepName } = await reminderTarget(user, moduleId);
  if (!can.sendReminder(user, store)) throw forbidden("Only HQ, the regional manager, Boss + CEO, RK or a store creator can send reminders.");
  if (!target) throw badRequest(`${stepName} is done. There is nothing to remind anyone about.`);
  if (!target.ids.length) throw badRequest("Nobody to remind yet. Choose the person responsible for this step first.");

  const message = reminderMessage({ sender: user.name, storeName: store.name, storeCode: store.storeCode, stepLabel: target.stepLabel, what: target.what, daysLate: target.daysLate, note });
  await prisma.$transaction(async (tx) => {
    // One reminder per step at a time: reminders sent at the same moment queue here, so the gap
    // check below sees the one before it (the lock ends with the transaction).
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${REMINDER_LOCK}::int, hashtext(${moduleId}))`;
    const since = new Date(Date.now() - REMINDER_GAP_HOURS * 3600_000);
    const last = await tx.activityLog.findFirst({
      where: { storeModuleId: moduleId, action: "module.reminder_sent", createdAt: { gte: since } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true, user: { select: { name: true } } },
    });
    if (last) {
      const next = new Date(last.createdAt.getTime() + REMINDER_GAP_HOURS * 3600_000);
      throw conflict(`${last.user?.name ?? "Someone"} already sent a reminder at ${formatDateTime(last.createdAt.toISOString())}. You can send another after ${formatDateTime(next.toISOString())}.`);
    }
    await notifyUsers(tx, target.ids, { type: "reminder", message, storeId: store.id, storeModuleId: moduleId });
    await logActivity(tx, {
      userId: user.id,
      storeId: store.id,
      storeModuleId: moduleId,
      action: "module.reminder_sent",
      newValue: { to: target.names, about: target.stepLabel, ...(note ? { note } : {}) },
    });
  });
  return { sentTo: target.names };
}

/** The latest reminder about a step, for the step page ("Last reminder: Manju, 2 h ago"). */
export async function lastReminder(moduleId: string): Promise<{ by: string | null; at: string; to: string[] } | null> {
  const r = await prisma.activityLog.findFirst({
    where: { storeModuleId: moduleId, action: "module.reminder_sent" },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, newValue: true, user: { select: { name: true } } },
  });
  if (!r) return null;
  const to = (r.newValue as { to?: unknown } | null)?.to;
  return { by: r.user?.name ?? null, at: r.createdAt.toISOString(), to: Array.isArray(to) ? to.map(String) : [] };
}
