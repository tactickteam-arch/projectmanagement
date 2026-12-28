import { prisma } from "@/lib/db";

/**
 * For the Tactick Monitor's outside check: the app answers and its database answers.
 * Says nothing else, so it is safe to leave public.
 */
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    await prisma.$queryRaw`select 1`;
    return Response.json({ ok: true, db: "up" }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ ok: false, error: "database not reachable" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
