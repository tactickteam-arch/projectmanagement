import { handle } from "@/lib/api";
import { requireApiUser } from "@/lib/auth/dal";
import { completionReport } from "@/lib/services/completion-report";

/** GET /api/stores/:id/report — the store's completion report (PDF), for anyone who can see the store. */
export async function GET(_request: Request, { params }: RouteContext<"/api/stores/[id]/report">) {
  return handle(async () => {
    const user = await requireApiUser();
    const { id } = await params;
    const { bytes, fileName } = await completionReport(user, id);
    return new Response(bytes, {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${fileName}"`, "Cache-Control": "no-store" },
    });
  });
}
