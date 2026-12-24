import { cookies } from "next/headers";
import { AppShell } from "@/components/app-shell";
import { requirePageUser } from "@/lib/auth/dal";
import { WELCOME_COOKIE } from "@/lib/auth/session";
import { approvalsBadge, assignedOpenCount, myAlerts } from "@/lib/queries";
import { ensureDailyOverdueCheck } from "@/lib/services/notifications";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requirePageUser();
  // Spec: overdue check runs daily. No scheduler in the local demo, so it runs on first page load of the day.
  await ensureDailyOverdueCheck().catch((e) => console.error("Overdue check failed", e));
  const [alerts, approvals, assigned, jar] = await Promise.all([myAlerts(user), approvalsBadge(user), assignedOpenCount(user), cookies()]);
  return (
    <AppShell user={user} unread={alerts.unreadCount} approvals={approvals} assigned={assigned} alerts={alerts} welcome={jar.has(WELCOME_COOKIE)}>
      {children}
    </AppShell>
  );
}
