import "server-only";
import { prisma } from "@/lib/db";
import { appUrl } from "@/lib/services/email-alerts";
import { sendWhatsApp, waNumber, whatsappConfigured, whatsappSummary } from "@/lib/whatsapp";

const DAY_MS = 24 * 3600 * 1000;

/**
 * Decided 14 Dec 2026: alerts also go on WhatsApp. Runs after each request that created alerts,
 * like the e-mails: each person with a mobile number gets one WhatsApp message with their new
 * alerts. Alerts older than a day are skipped, never sent late in a burst.
 */
export async function dispatchPendingWhatsApp(): Promise<number> {
  if (!whatsappConfigured()) return 0;
  const now = new Date();
  await prisma.notification.updateMany({ where: { whatsappedAt: null, createdAt: { lt: new Date(now.getTime() - DAY_MS) } }, data: { whatsappedAt: now } });
  const pending = await prisma.notification.findMany({ where: { whatsappedAt: null }, orderBy: { createdAt: "asc" }, take: 500, select: { id: true } });
  if (!pending.length) return 0;
  // Claim the rows with a unique timestamp so two requests never send the same alert twice.
  const claim = new Date(now.getTime() + Math.floor(Math.random() * 997) + 1);
  await prisma.notification.updateMany({ where: { id: { in: pending.map((p) => p.id) }, whatsappedAt: null }, data: { whatsappedAt: claim } });
  const rows = await prisma.notification.findMany({
    where: { whatsappedAt: claim },
    orderBy: { createdAt: "asc" },
    select: { message: true, storeId: true, user: { select: { id: true, name: true, phone: true, isActive: true } } },
  });

  const byUser = new Map<string, { to: string; name: string; messages: string[]; stores: Set<string | null> }>();
  for (const r of rows) {
    const to = r.user.isActive ? waNumber(r.user.phone) : null;
    if (!to) continue;
    const entry = byUser.get(r.user.id) ?? { to, name: r.user.name, messages: [], stores: new Set() };
    entry.messages.push(r.message);
    entry.stores.add(r.storeId);
    byUser.set(r.user.id, entry);
  }
  const base = appUrl();
  const jobs = [...byUser.values()];
  let sent = 0;
  // A few at a time: well inside the API's rate limit and the request's time budget.
  for (let i = 0; i < jobs.length; i += 5) {
    const results = await Promise.all(
      jobs.slice(i, i + 5).map(({ to, name, messages, stores }) => {
        const only = stores.size === 1 ? [...stores][0] : null;
        return sendWhatsApp(to, [name.split(" ")[0] || name, whatsappSummary(messages), only ? `${base}/stores/${only}` : `${base}/notifications`]);
      }),
    );
    sent += results.filter(Boolean).length;
  }
  return sent;
}
