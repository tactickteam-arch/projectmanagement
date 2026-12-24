import "server-only";
import { canViewStore, type AccessSubject } from "@/lib/auth/access";
import { completionData, type CompletionStepInput } from "@/lib/completion";
import { buildCompletionPdf } from "@/lib/completion-pdf";
import { formatDateOnly, todayInIndia } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { stateName } from "@/lib/india-states";
import { trackedStoreSelect, trackingContext, trackSteps } from "@/lib/step-tracking";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const day = (d: Date | null) => (d ? formatDateOnly(d) : null);

/** The completion report PDF of one store (23 Dec 2026), for anyone who can see the store. */
export async function completionReport(user: AccessSubject, storeId: string): Promise<{ bytes: ArrayBuffer; fileName: string }> {
  if (!UUID_RE.test(storeId)) throw notFound("Store not found");
  const store = await prisma.store.findUnique({
    where: { id: storeId },
    select: { ...trackedStoreSelect, keyHandoverDate: true, targetLaunchDate: true, actualLaunchDate: true },
  });
  if (!store || !canViewStore(user, store)) throw notFound("Store not found");
  const { templates, people } = await trackingContext(prisma);
  const today = todayInIndia();
  const editTeams = new Map(templates.map((t) => [t.moduleType, t.editTeams]));
  const steps: CompletionStepInput[] = trackSteps(store, templates, people, today).map((s) => ({ ...s, editTeams: editTeams.get(s.moduleType) ?? [] }));
  const dates = { keyHandoverDate: day(store.keyHandoverDate), targetLaunchDate: day(store.targetLaunchDate), actualLaunchDate: day(store.actualLaunchDate) };
  const todayStr = formatDateOnly(today);
  const data = completionData(steps, dates, todayStr);
  const bytes = buildCompletionPdf({
    store: { name: store.name, storeCode: store.storeCode, city: store.city, stateName: stateName(store.state), ownerName: store.owner.name, ...dates },
    steps,
    data,
    today: todayStr,
    generatedAt: new Date(),
  });
  const slug = store.storeCode.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return { bytes, fileName: `${dates.actualLaunchDate ? "completion" : "progress"}-report-${slug}.pdf` };
}
