import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { requireApiUser } from "@/lib/auth/dal";
import { lookupPincode, PIN_RE } from "@/lib/pincode";

/** GET /api/pincode/:pin — state, district / city, localities and approximate position of an Indian
 * PIN code (India Post + OpenStreetMap), for the Add store and Edit store forms. Signed-in users only. */
export async function GET(_req: Request, ctx: RouteContext<"/api/pincode/[pin]">) {
  return handle(async () => {
    await requireApiUser();
    const { pin } = await ctx.params;
    if (!PIN_RE.test(pin)) return NextResponse.json({ error: "Enter a valid 6-digit PIN code (it cannot start with 0)." }, { status: 400 });
    const outcome = await lookupPincode(pin);
    if (!outcome.ok) return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    return NextResponse.json(outcome.result, { headers: { "Cache-Control": "private, max-age=86400" } });
  });
}
