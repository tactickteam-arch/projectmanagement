"use client";

import { AlertTriangle, CheckCircle2, Crosshair, Loader2, LocateFixed, MapPin, RotateCcw } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { stateName } from "@/lib/india-states";
import { PIN_RE, type PincodeResult } from "@/lib/pincode";
import type { MapFocus } from "./map-picker";

const MapPicker = dynamic(() => import("./map-picker"), { ssr: false, loading: () => <div className="h-72 animate-pulse rounded-md border bg-muted" /> });

/** Where the map pin came from: a saved store, the PIN code lookup, or the user (tap, drag, GPS). */
type PinSource = "none" | "saved" | "pincode" | "manual";

type Lookup =
  | { status: "idle" }
  | { status: "loading"; pin: string }
  | { status: "found"; pin: string; result: PincodeResult; pinMoved: boolean }
  | { status: "error"; pin: string; message: string };

export interface LocationInitial {
  state: string;
  city: string;
  area: string;
  pincode: string;
  lat: number | null;
  lng: number | null;
}

const ZOOM = { pincode: 15, locality: 15, district: 12 } as const;
const APPROX_RADIUS = { pincode: 2000, locality: 1500, district: 12000 } as const;

/** A field may be filled automatically when it is empty or still holds the last automatic value. */
const fillable = (cur: string, lastAuto: string | undefined) => !cur.trim() || cur === lastAuto;

/** Distance in km between two points (haversine). */
function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/**
 * Store location with PIN code lookup (asked for after the 1 Dec 2026 demo). Typing a 6-digit PIN
 * code looks it up (India Post + OpenStreetMap) and fills State, City and Area where they are empty
 * or still hold an earlier automatic value. When the PIN code is changed (from one looked up before,
 * or the store's saved one), they are replaced (decided 14 Dec 2026). It also moves the map pin
 * to the PIN code's area unless the user placed the pin. The pin can then be dragged to the exact
 * store. `lockStateCity` (Edit store): state and city are fixed, so only a warning is shown when the
 * PIN code is in another state.
 */
export function useStoreLocation(initial: LocationInitial, opts: { lockStateCity?: boolean } = {}) {
  const router = useRouter();
  const [state, setState] = useState(initial.state);
  const [city, setCity] = useState(initial.city);
  const [area, setArea] = useState(initial.area);
  const [pincode, setPincode] = useState(initial.pincode);
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(initial.lat !== null && initial.lng !== null ? { lat: initial.lat, lng: initial.lng } : null);
  const [pinSource, setPinSource] = useState<PinSource>(initial.lat !== null ? "saved" : "none");
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [lookup, setLookup] = useState<Lookup>({ status: "idle" });
  const auto = useRef<{ state?: string; city?: string; area?: string }>({});
  // The PIN code the current State / City / Area belong to: a different one replaces them.
  const lastPin = useRef<string | null>(PIN_RE.test(initial.pincode) ? initial.pincode : null);
  const pinSourceRef = useRef(pinSource);
  const abort = useRef<AbortController | null>(null);
  // The store's saved pin (Edit store), to go back to.
  const [saved] = useState(pin);

  useEffect(() => {
    pinSourceRef.current = pinSource;
  }, [pinSource]);
  useEffect(() => () => abort.current?.abort(), []);

  const apply = useCallback(
    (r: PincodeResult, pinCode: string): boolean => {
      const replace = lastPin.current !== null && lastPin.current !== pinCode;
      lastPin.current = pinCode;
      if (!opts.lockStateCity) {
        const code = r.state?.code;
        if (code) setState((cur) => (replace || fillable(cur, auto.current.state) ? (auto.current.state = code) : cur));
        if (r.city) setCity((cur) => (replace || fillable(cur, auto.current.city) ? (auto.current.city = r.city as string) : cur));
      }
      if (r.localities.length === 1) setArea((cur) => (replace || fillable(cur, auto.current.area) ? (auto.current.area = r.localities[0]) : cur));
      // Several localities: a changed PIN code clears an area that is not one of them, to pick again.
      else if (replace) setArea((cur) => (r.localities.some((l) => l.toLowerCase() === cur.trim().toLowerCase()) ? cur : (auto.current.area = "")));
      if (!r.location) return false;
      const src = pinSourceRef.current;
      // Move the pin unless the user placed it; a saved pin moves when the PIN code was changed.
      const move = src === "none" || src === "pincode" || (src === "saved" && pinCode !== initial.pincode);
      if (move) {
        setPin({ lat: r.location.lat, lng: r.location.lng });
        setPinSource("pincode");
        setFocus({ lat: r.location.lat, lng: r.location.lng, zoom: ZOOM[r.location.precision] });
      }
      return move;
    },
    [opts.lockStateCity, initial.pincode],
  );

  const run = useCallback(
    async (code: string) => {
      abort.current?.abort();
      const ac = new AbortController();
      abort.current = ac;
      setLookup({ status: "loading", pin: code });
      try {
        const res = await fetch(`/api/pincode/${code}`, { signal: ac.signal });
        const data = (await res.json().catch(() => ({}))) as PincodeResult & { error?: string };
        if (ac.signal.aborted) return;
        if (res.status === 401) {
          router.push("/login");
          return;
        }
        if (!res.ok) {
          setLookup({
            status: "error",
            pin: code,
            message: res.status === 404 ? (data.error ?? `PIN code ${code} was not found.`) : "Could not look up the PIN code right now. Fill in the address yourself and place the pin on the map.",
          });
          return;
        }
        const pinMoved = apply(data, code);
        setLookup({ status: "found", pin: code, result: data, pinMoved });
      } catch {
        if (ac.signal.aborted) return;
        setLookup({ status: "error", pin: code, message: "Could not reach the PIN code service. Fill in the address yourself and place the pin on the map." });
      }
    },
    [apply, router],
  );

  function onPincodeChange(value: string) {
    const digits = value.replace(/\D/g, "").slice(0, 6);
    setPincode(digits);
    if (digits.length < 6) {
      abort.current?.abort();
      setLookup({ status: "idle" });
      return;
    }
    if (lookup.status !== "idle" && "pin" in lookup && lookup.pin === digits) return;
    if (!PIN_RE.test(digits)) {
      setLookup({ status: "error", pin: digits, message: "Indian PIN codes do not start with 0. Check the number." });
      return;
    }
    void run(digits);
  }

  function placePin(lat: number, lng: number) {
    setPin({ lat, lng });
    setPinSource("manual");
  }

  function locateMe() {
    if (!navigator.geolocation) return toast.error("Location is not available on this device");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const lat = Number(p.coords.latitude.toFixed(6));
        const lng = Number(p.coords.longitude.toFixed(6));
        placePin(lat, lng);
        setFocus({ lat, lng, zoom: 17 });
      },
      () => toast.error("Could not get your location. Tap the map instead."),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  function moveToPincode() {
    if (lookup.status !== "found" || !lookup.result.location) return;
    const l = lookup.result.location;
    setPin({ lat: l.lat, lng: l.lng });
    setPinSource("pincode");
    setFocus({ lat: l.lat, lng: l.lng, zoom: ZOOM[l.precision] });
  }

  function restoreSaved() {
    if (!saved) return;
    setPin(saved);
    setPinSource("saved");
    setFocus({ ...saved, zoom: 16 });
  }

  return {
    state,
    setState,
    city,
    setCity,
    area,
    setArea,
    pincode,
    onPincodeChange,
    pin,
    pinSource,
    placePin,
    focus,
    lookup,
    locateMe,
    moveToPincode,
    restoreSaved,
    hasSaved: saved !== null,
    lockStateCity: !!opts.lockStateCity,
  };
}

export type StoreLocation = ReturnType<typeof useStoreLocation>;

/** PIN code input with a spinner while it is looked up. */
export function PincodeInput({ loc, id = "pincode", invalid }: { loc: StoreLocation; id?: string; invalid?: boolean }) {
  return (
    <div className="relative">
      <Input
        id={id}
        name="pincode"
        inputMode="numeric"
        autoComplete="postal-code"
        maxLength={6}
        value={loc.pincode}
        onChange={(e) => loc.onPincodeChange(e.target.value)}
        placeholder="6 digits, e.g. 560023"
        aria-invalid={invalid || loc.lookup.status === "error" || undefined}
        aria-describedby={`${id}-status`}
        className="pr-9"
      />
      {loc.lookup.status === "loading" && <Loader2 className="absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden />}
      {loc.lookup.status === "found" && <CheckCircle2 className="absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-emerald-600" aria-hidden />}
    </div>
  );
}

/** What the lookup found: localities to pick, and warnings where it disagrees with the form. */
export function PincodeStatus({ loc, id = "pincode" }: { loc: StoreLocation; id?: string }) {
  const l = loc.lookup;
  return (
    <div id={`${id}-status`} aria-live="polite" className="space-y-1.5 text-xs">
      {l.status === "idle" && <p className="text-muted-foreground">Enter the 6-digit PIN code to fill in the location automatically.</p>}
      {l.status === "loading" && <p className="text-muted-foreground">Looking up PIN code {l.pin}…</p>}
      {l.status === "error" && (
        <p className="flex items-start gap-1 text-amber-800">
          <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden /> {l.message}
        </p>
      )}
      {l.status === "found" && <Found loc={loc} r={l.result} />}
    </div>
  );
}

function Found({ loc, r }: { loc: StoreLocation; r: PincodeResult }) {
  const stateCode = r.state?.code ?? null;
  const stateMismatch = stateCode && loc.state && loc.state !== stateCode;
  const cityDiffers = !loc.lockStateCity && r.city && loc.city.trim() && loc.city.trim().toLowerCase() !== r.city.toLowerCase();
  return (
    <>
      <p className="text-muted-foreground">
        <span className="font-medium text-foreground">PIN {r.pincode}</span>
        {" · "}
        {[r.district && `${r.district} district`, r.state?.name].filter(Boolean).join(", ") || "found"}
        <span className="text-muted-foreground/80"> · from {r.sources.join(" + ")}</span>
      </p>
      {stateMismatch && (
        <p className="flex flex-wrap items-center gap-1.5 text-amber-800">
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
          {loc.lockStateCity
            ? `This PIN code is in ${r.state?.name}, but the store is in ${stateName(loc.state)}. Check the PIN code.`
            : `This PIN code is in ${r.state?.name}, but you chose ${stateName(loc.state)}.`}
          {!loc.lockStateCity && stateCode && (
            <button type="button" className="font-medium text-primary underline underline-offset-2" onClick={() => loc.setState(stateCode)}>
              Use {r.state?.name}
            </button>
          )}
        </p>
      )}
      {cityDiffers && (
        <p className="text-muted-foreground">
          PIN code city / district: {r.city}.{" "}
          <button type="button" className="font-medium text-primary underline underline-offset-2" onClick={() => loc.setCity(r.city as string)}>
            Use {r.city}
          </button>
        </p>
      )}
      {r.localities.length > 1 && (
        <div>
          <p className="mb-1 text-muted-foreground">Localities for this PIN code — tap one to use it as the area:</p>
          <div className="flex flex-wrap gap-1.5">
            {r.localities.slice(0, 10).map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => loc.setArea(name)}
                className={`rounded-full border px-2 py-0.5 ${loc.area === name ? "border-primary bg-primary/10 text-primary" : "bg-card hover:bg-accent"}`}
                aria-pressed={loc.area === name}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/** The map with the store pin, the current-location button and notes about the PIN code area. */
export function LocationPin({ loc, mapClassName }: { loc: StoreLocation; mapClassName?: string }) {
  const l = loc.lookup;
  const area = l.status === "found" ? l.result.location : null;
  const far = area && loc.pin && loc.pinSource !== "pincode" ? distanceKm(area, loc.pin) : null;
  return (
    <div className="space-y-3">
      <MapPicker
        lat={loc.pin?.lat ?? null}
        lng={loc.pin?.lng ?? null}
        onPick={loc.placePin}
        focus={loc.focus}
        approx={area ? { lat: area.lat, lng: area.lng, radiusM: APPROX_RADIUS[area.precision] } : null}
        className={mapClassName}
      />
      {l.status === "found" && area && loc.pinSource === "pincode" && (
        <p className="flex items-start gap-1.5 rounded-md bg-sky-50 px-2.5 py-2 text-xs text-sky-950">
          <MapPin className="mt-px size-3.5 shrink-0" aria-hidden />
          {area.precision === "pincode"
            ? `Pin placed at the centre of PIN code ${l.pin}. A PIN code covers a wide area: drag the pin (or tap the map) to the exact store entrance.`
            : `The PIN code area is not on the map, so the pin is at ${area.precision === "locality" ? "its locality" : "its district"}. Drag the pin to the exact store.`}
        </p>
      )}
      {l.status === "found" && !area && <p className="text-xs text-amber-800">The PIN code was found but is not on the map. Tap the map to place the pin.</p>}
      {far !== null && far > 0.5 && (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          Your pin is {far < 10 ? far.toFixed(1) : Math.round(far)} km from the centre of PIN code {l.status === "found" ? l.pin : ""}.
          <button type="button" className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-2" onClick={loc.moveToPincode}>
            <Crosshair className="size-3" aria-hidden /> Move the pin there
          </button>
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground tabular-nums">{loc.pin ? `${loc.pin.lat}, ${loc.pin.lng}` : "No pin yet"}</span>
        <span className="flex flex-wrap gap-2">
          {loc.hasSaved && loc.pinSource !== "saved" && (
            <Button type="button" variant="ghost" size="sm" onClick={loc.restoreSaved}>
              <RotateCcw className="size-4" /> Saved pin
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={loc.locateMe}>
            <LocateFixed className="size-4" /> Use my location
          </Button>
        </span>
      </div>
    </div>
  );
}
