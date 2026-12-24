"use client";

import { AlertTriangle, Bell, ClipboardCheck, ListTodo, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { timeAgo } from "@/lib/format";
import type { MyAlerts } from "@/lib/queries";

/**
 * Asked for on 23 Dec 2026: a clearer red bar at the top when something needs the person, and a
 * pop-up of their alerts right after they sign in. Both use the same counts: late steps with them,
 * approvals waiting for them and unread alerts.
 */

const plural = (n: number, w: string, ws = `${w}s`) => `${n} ${n === 1 ? w : ws}`;
const WELCOME_COOKIE = "sl_welcome";
const DISMISS_KEY = "alert-bar-dismissed";

export interface AlertLinks {
  tasks: string | null;
  approvals: string | null;
}

/** Red bar under the top bar. Hidden for the rest of the visit when closed, until the counts change. */
export function AlertBar({ alerts, approvals, links }: { alerts: MyAlerts; approvals: number; links: AlertLinks }) {
  const signature = `${alerts.lateCount}-${approvals}-${alerts.unreadCount}`;
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    // Read once after the page shows (sessionStorage is not available on the server).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHidden(sessionStorage.getItem(DISMISS_KEY) === signature);
  }, [signature]);
  const parts = [
    alerts.lateCount > 0 && plural(alerts.lateCount, "late step") + " with you",
    approvals > 0 && plural(approvals, "step") + " waiting for your approval",
    alerts.unreadCount > 0 && plural(alerts.unreadCount, "new alert"),
  ].filter(Boolean) as string[];
  if (!parts.length || hidden) return null;
  const urgent = alerts.lateCount > 0;
  return (
    <div role="status" className={urgent ? "bg-red-600 text-white" : "bg-red-50 text-red-900 ring-1 ring-red-200 ring-inset"}>
      <div className="flex items-start gap-3 px-4 py-2 text-sm sm:items-center lg:px-8">
        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          <p className="flex min-w-0 flex-1 items-start gap-2 font-medium sm:items-center">
            {urgent ? <AlertTriangle className="mt-0.5 size-4 shrink-0 sm:mt-0" aria-hidden /> : <Bell className="mt-0.5 size-4 shrink-0 sm:mt-0" aria-hidden />}
            <span>You have {parts.join(", ").replace(/, ([^,]*)$/, " and $1")}.</span>
          </p>
          <div className="flex flex-wrap items-center gap-1.5 pl-6 sm:pl-0">
            {alerts.lateCount > 0 && links.tasks && <BarLink href={links.tasks} urgent={urgent} icon={<ListTodo className="size-3.5" />} label="My tasks" />}
            {approvals > 0 && links.approvals && <BarLink href={links.approvals} urgent={urgent} icon={<ClipboardCheck className="size-3.5" />} label="Approvals" />}
            {alerts.unreadCount > 0 && <BarLink href="/notifications" urgent={urgent} icon={<Bell className="size-3.5" />} label="Alerts" />}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            sessionStorage.setItem(DISMISS_KEY, signature);
            setHidden(true);
          }}
          className={`-mr-1 grid size-7 shrink-0 place-items-center rounded-md ${urgent ? "hover:bg-white/15" : "hover:bg-red-100"}`}
          aria-label="Hide this bar"
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}

function BarLink({ href, icon, label, urgent }: { href: string; icon: React.ReactNode; label: string; urgent: boolean }) {
  return (
    <Link
      href={href}
      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ${urgent ? "bg-white text-red-700 hover:bg-red-50" : "bg-red-600 text-white hover:bg-red-700"}`}
    >
      {icon}
      {label}
    </Link>
  );
}

/** Right after sign-in: what needs the person today, with links. Shown once, only when something does. */
export function SignInAlerts({ name, alerts, approvals, links }: { name: string; alerts: MyAlerts; approvals: number; links: AlertLinks }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    document.cookie = `${WELCOME_COOKIE}=; Max-Age=0; path=/`;
  }, []);
  const anything = alerts.lateCount > 0 || approvals > 0 || alerts.unreadCount > 0;
  if (!anything) return null;
  const first = name.replace(/\(.*?\)/g, "").trim().split(/\s+/)[0] || name;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Welcome, {first}</DialogTitle>
          <DialogDescription>Here is what needs you today.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          {alerts.lateCount > 0 && (
            <section className="rounded-lg border border-red-200 bg-red-50/60">
              <h3 className="flex items-center gap-2 px-3 pt-2.5 pb-1 font-semibold text-red-800">
                <AlertTriangle className="size-4" aria-hidden /> {plural(alerts.lateCount, "late step")} with you
              </h3>
              <ul className="px-1.5 pb-1.5">
                {alerts.late.map((l) => (
                  <li key={`${l.storeId}-${l.moduleType}`}>
                    <Link href={`/stores/${l.storeId}/modules/${l.moduleType}`} onClick={() => setOpen(false)} className="flex items-baseline justify-between gap-3 rounded-md px-1.5 py-1.5 hover:bg-red-100/60">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{l.storeName}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {l.code} {l.name}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs font-semibold text-red-700">late {plural(l.daysLate, "day")}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {alerts.lateCount > alerts.late.length && <p className="px-3 pb-2.5 text-xs text-red-800">and {alerts.lateCount - alerts.late.length} more in My tasks</p>}
            </section>
          )}
          {approvals > 0 && links.approvals && (
            <Link href={links.approvals} onClick={() => setOpen(false)} className="flex items-center justify-between gap-3 rounded-lg border border-violet-200 bg-violet-50/60 px-3 py-2.5 hover:bg-violet-100/60">
              <span className="flex items-center gap-2 font-semibold text-violet-900">
                <ClipboardCheck className="size-4" aria-hidden /> {plural(approvals, "step")} waiting for your approval
              </span>
              <span className="text-xs font-medium text-violet-800">Open →</span>
            </Link>
          )}
          {alerts.unreadCount > 0 && (
            <section className="rounded-lg border">
              <h3 className="flex items-center gap-2 px-3 pt-2.5 pb-1 font-semibold">
                <Bell className="size-4 text-primary" aria-hidden /> {plural(alerts.unreadCount, "new alert")}
              </h3>
              <ul className="px-1.5 pb-1.5">
                {alerts.unread.map((n) => (
                  <li key={n.id}>
                    <Link href={n.href} onClick={() => setOpen(false)} className="block rounded-md px-1.5 py-1.5 hover:bg-muted/60">
                      <span className="line-clamp-2">{n.message}</span>
                      <span className="text-xs text-muted-foreground">{timeAgo(n.createdAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="outline" onClick={() => setOpen(false)}>
            Close
          </Button>
          <div className="flex flex-wrap gap-2">
            {alerts.unreadCount > 0 && (
              <Button asChild variant="outline">
                <Link href="/notifications" onClick={() => setOpen(false)}>
                  All alerts
                </Link>
              </Button>
            )}
            {alerts.lateCount > 0 && links.tasks && (
              <Button asChild>
                <Link href={links.tasks} onClick={() => setOpen(false)}>
                  Open my tasks
                </Link>
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
