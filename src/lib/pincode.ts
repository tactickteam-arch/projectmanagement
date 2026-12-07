import { stateCodeFromName, stateName } from "@/lib/india-states";

/**
 * PIN code lookup (asked for after the 1 Dec 2026 demo): an Indian PIN code gives the state,
 * district / city, post-office localities and an approximate map position.
 *   - India Post's public PIN code directory (api.postalpincode.in): state, district, localities.
 *   - OpenStreetMap Nominatim (nominatim.openstreetmap.org): the PIN code area's position (and city).
 * A PIN code covers a postal area, not a building: the map pin is approximate and the user moves it
 * to the exact store. Both services are free and need no key; results are cached for a day.
 * The parsing functions here are pure (tested); fetching is in lookupPincode.
 */

/** Indian PIN codes are 6 digits and do not start with 0. */
export const PIN_RE = /^[1-9]\d{5}$/;

export interface PincodeResult {
  pincode: string;
  state: { code: string | null; name: string } | null;
  district: string | null;
  /** Best guess for the store's city: OpenStreetMap's city or town, else the postal district. */
  city: string | null;
  /** Post-office localities of the PIN code (delivery offices first). */
  localities: string[];
  /** Approximate position: of the PIN code area, else of a locality, else of the district. */
  location: { lat: number; lng: number; precision: "pincode" | "locality" | "district" } | null;
  /** Which sources answered, for the message under the field. */
  sources: string[];
}

export type LookupOutcome = { ok: true; result: PincodeResult } | { ok: false; status: 404 | 502; error: string };

interface PostOffice {
  Name?: string;
  District?: string;
  State?: string;
  DeliveryStatus?: string;
  Pincode?: string;
}

/** India Post answer → state, district and localities; "not found" when it has no record. */
export function parseIndiaPost(json: unknown, pin: string): { found: false } | { found: true; state: string | null; district: string | null; localities: string[] } {
  const first = Array.isArray(json) ? (json[0] as { Status?: string; PostOffice?: PostOffice[] | null }) : null;
  const offices = (first?.PostOffice ?? []).filter((o) => !o.Pincode || o.Pincode === pin);
  if (!first || first.Status !== "Success" || offices.length === 0) return { found: false };
  const mostCommon = (vals: (string | undefined)[]) => {
    const counts = new Map<string, number>();
    for (const v of vals) if (v?.trim()) counts.set(v.trim(), (counts.get(v.trim()) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  };
  const delivery = (o: PostOffice) => (o.DeliveryStatus === "Delivery" ? 0 : 1);
  const localities = [...new Set([...offices].sort((a, b) => delivery(a) - delivery(b)).map((o) => o.Name?.trim()).filter((n): n is string => !!n))];
  return { found: true, state: mostCommon(offices.map((o) => o.State)), district: mostCommon(offices.map((o) => o.District)), localities };
}

interface NominatimPlace {
  lat?: string;
  lon?: string;
  address?: Record<string, string>;
}

/** First Nominatim result inside India's bounds → position and address parts. */
export function parseNominatim(json: unknown): { lat: number; lng: number; city: string | null; state: string | null } | null {
  const list = Array.isArray(json) ? (json as NominatimPlace[]) : [];
  for (const p of list) {
    const lat = Number(p.lat);
    const lng = Number(p.lon);
    // Same bounds as the store's lat/lng validation (src/lib/services/stores.ts).
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 6 || lat > 38 || lng < 68 || lng > 98) continue;
    const a = p.address ?? {};
    return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, city: a.city ?? a.town ?? null, state: a.state ?? null };
  }
  return null;
}

/** Combines both answers. `post` null = India Post did not answer; `geo` null = no position. */
export function combine(
  pin: string,
  post: ReturnType<typeof parseIndiaPost> | null,
  geo: (ReturnType<typeof parseNominatim> & { precision: "pincode" | "locality" | "district" }) | null,
): LookupOutcome {
  if (post && !post.found) return { ok: false, status: 404, error: `No post office has the PIN code ${pin}. Check the number.` };
  if (!post && !geo) return { ok: false, status: 502, error: "The PIN code service is not answering right now." };
  const stateRaw = (post?.found ? post.state : null) ?? geo?.state ?? null;
  const code = stateCodeFromName(stateRaw);
  const district = post?.found ? post.district : null;
  return {
    ok: true,
    result: {
      pincode: pin,
      state: stateRaw ? { code, name: code ? stateName(code) : stateRaw } : null,
      district,
      city: geo?.city ?? district,
      localities: post?.found ? post.localities : [],
      location: geo ? { lat: geo.lat, lng: geo.lng, precision: geo.precision } : null,
      sources: [...(post ? ["India Post"] : []), ...(geo ? ["OpenStreetMap"] : [])],
    },
  };
}

// ---------- fetching (server only: called from /api/pincode/[pin]) ----------

const TIMEOUT_MS = 6000;
const DAY_MS = 24 * 60 * 60 * 1000;
const cache = new Map<string, { at: number; ttl: number; value: LookupOutcome }>();
let lastNominatim = 0;

async function getJson(url: string, headers: Record<string, string> = {}): Promise<unknown | null> {
  try {
    const res = await fetch(url, { headers: { Accept: "application/json", ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/** Nominatim's usage policy: an identifying User-Agent and at most one request per second. */
async function nominatim(params: Record<string, string>) {
  const wait = lastNominatim + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastNominatim = Date.now();
  const qs = new URLSearchParams({ ...params, countrycodes: "in", format: "jsonv2", addressdetails: "1", limit: "1" });
  const url = process.env.APP_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  const app = url ? ` (+${url})` : "";
  return parseNominatim(await getJson(`https://nominatim.openstreetmap.org/search?${qs}`, { "User-Agent": `SangeethaStoreLaunchTracker/1.0${app}`, "Accept-Language": "en" }));
}

export async function lookupPincode(pin: string): Promise<LookupOutcome> {
  const hit = cache.get(pin);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value;

  const [postJson, byPin] = await Promise.all([getJson(`https://api.postalpincode.in/pincode/${pin}`), nominatim({ postalcode: pin })]);
  const post = postJson === null ? null : parseIndiaPost(postJson, pin);
  let geo: Parameters<typeof combine>[2] = byPin ? { ...byPin, precision: "pincode" } : null;
  // No position for the PIN code itself: try its first locality, then its district.
  if (!geo && post?.found) {
    const where = [post.district, post.state, "India"].filter(Boolean).join(", ");
    const byLocality = post.localities[0] ? await nominatim({ q: `${post.localities[0]}, ${where}` }) : null;
    geo = byLocality ? { ...byLocality, precision: "locality" } : null;
    if (!geo && post.district) {
      const byDistrict = await nominatim({ q: where });
      geo = byDistrict ? { ...byDistrict, precision: "district" } : null;
    }
  }
  const value = combine(pin, post, geo);
  // Keep answers for a day; failures only briefly so a passing outage is retried.
  const ttl = value.ok ? (value.result.sources.length === 2 ? DAY_MS : 10 * 60 * 1000) : value.status === 404 ? 60 * 60 * 1000 : 0;
  if (ttl > 0) {
    if (cache.size > 500) cache.delete(cache.keys().next().value as string);
    cache.set(pin, { at: Date.now(), ttl, value });
  }
  return value;
}
