"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { Floor } from "@/generated/prisma/enums";
import { api, ApiError } from "@/lib/client-api";
import { INDIA_STATES } from "@/lib/india-states";
import { midwayProblems } from "@/lib/midway";
import { FloorPicker, OTHER_FLOOR_ERROR } from "./floor-picker";
import { EMPTY_PART_WAY, PartWayPicker, todayIst, type PartWayGroup, type PartWayStep, type PartWayValue } from "./part-way-picker";
import { LocationPin, PincodeInput, PincodeStatus, useStoreLocation } from "./store-location";

export function CreateStoreForm({
  owners,
  partWay,
}: {
  owners: { id: string; name: string; email: string }[] | null;
  /** The launch steps, for HQ to add a store that is already under way (null for everyone else). */
  partWay?: { steps: PartWayStep[]; groups: PartWayGroup[] } | null;
}) {
  const router = useRouter();
  const loc = useStoreLocation({ state: "", city: "", area: "", pincode: "", lat: null, lng: null });
  const [storeType, setStoreType] = useState("");
  const [floors, setFloors] = useState<Floor[]>([]);
  const [floorOther, setFloorOther] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [midway, setMidway] = useState<PartWayValue>(EMPTY_PART_WAY);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const s = (k: string) => (f.get(k) as string | null)?.trim() || null;
    if (floors.includes("OTHER") && !floorOther.trim()) {
      setErrors({ floorOther: OTHER_FLOOR_ERROR });
      toast.error(OTHER_FLOOR_ERROR);
      return;
    }
    const doneSteps = partWay && midway.on ? Object.entries(midway.done).map(([moduleType, completedOn]) => ({ moduleType, completedOn: completedOn || null })) : [];
    const expectedKeyDate = partWay && midway.on ? midway.expectedKeyDate || null : null;
    if (partWay && midway.on) {
      const names = Object.fromEntries(partWay.steps.map((x) => [x.moduleType, x.name]));
      const problems = doneSteps.length
        ? midwayProblems({ done: doneSteps, expectedKeyDate }, partWay.steps, todayIst(), names)
        : { _: "Tick the steps already done, or choose New store." };
      if (Object.keys(problems).length) {
        const message = problems._ ?? Object.values(problems)[0];
        setErrors({ ...problems, _: message });
        toast.error(message);
        return;
      }
    }
    setBusy(true);
    setErrors({});
    try {
      const res = await api<{ id: string; storeCode: string }>("/api/stores", {
        body: {
          name: s("name") ?? "",
          state: loc.state,
          city: loc.city.trim(),
          area: loc.area.trim() || null,
          pincode: loc.pincode || null,
          address: s("address"),
          lat: loc.pin?.lat ?? null,
          lng: loc.pin?.lng ?? null,
          storeType: storeType || null,
          floors,
          floorOther: floors.includes("OTHER") ? floorOther.trim() : null,
          carpetAreaSqft: s("carpetAreaSqft") ? Number(s("carpetAreaSqft")) : null,
          targetLaunchDate: s("targetLaunchDate"),
          ...(owners ? { ownerId: ownerId || undefined } : {}),
          ...(doneSteps.length || expectedKeyDate ? { doneSteps, expectedKeyDate } : {}),
        },
      });
      toast.success(`Store created: ${res.storeCode}`);
      router.push(`/stores/${res.id}`);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors({ ...err.fieldErrors, _: err.message });
        toast.error(err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  const err = (k: string) => errors[k] && <p className="text-xs text-destructive">{errors[k]}</p>;

  return (
    <form onSubmit={submit} className="grid gap-6 lg:grid-cols-2" noValidate>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Store details</CardTitle>
          <CardDescription>The store code (SGM-STATE-CITY-NNNN) is generated automatically.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="name">Store name *</Label>
            <Input id="name" name="name" required placeholder="e.g. Sangeetha Mobiles – Indiranagar" />
            {err("name")}
          </div>
          {owners && (
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ownerId">Store owner *</Label>
              <Select value={ownerId} onValueChange={setOwnerId}>
                <SelectTrigger id="ownerId" className="w-full">
                  <SelectValue placeholder="Assign to a store owner" />
                </SelectTrigger>
                <SelectContent>
                  {owners.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.name} · {o.email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {err("ownerId")}
            </div>
          )}
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="pincode">PIN code</Label>
            <PincodeInput loc={loc} invalid={!!errors.pincode} />
            {err("pincode")}
            <PincodeStatus loc={loc} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="state">State / UT *</Label>
            <Select value={loc.state} onValueChange={loc.setState}>
              <SelectTrigger id="state" className="w-full">
                <SelectValue placeholder="Choose state" />
              </SelectTrigger>
              <SelectContent>
                {INDIA_STATES.map((s) => (
                  <SelectItem key={s.code} value={s.code}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {err("state")}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="city">City / District *</Label>
            <Input id="city" name="city" required value={loc.city} onChange={(e) => loc.setCity(e.target.value)} />
            {err("city")}
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="area">Area / locality</Label>
            <Input id="area" name="area" value={loc.area} onChange={(e) => loc.setArea(e.target.value)} />
            {err("area")}
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="address">Full address</Label>
            <Textarea id="address" name="address" rows={2} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="storeType">Store type</Label>
            <Select value={storeType} onValueChange={setStoreType}>
              <SelectTrigger id="storeType" className="w-full">
                <SelectValue placeholder="Choose" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="OWN">Own</SelectItem>
                <SelectItem value="FRANCHISE">Franchise</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="carpet">Carpet area (sq ft) — store size</Label>
            <Input id="carpet" name="carpetAreaSqft" type="number" min={1} inputMode="numeric" />
            {err("carpetAreaSqft")}
          </div>
          <div className="sm:col-span-2">
            <FloorPicker value={floors} onChange={setFloors} other={floorOther} onOtherChange={setFloorOther} error={errors.floors} otherError={errors.floorOther} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="tl">Target launch date</Label>
            <Input id="tl" name="targetLaunchDate" type="date" />
            <p className="text-xs text-muted-foreground">
              {midway.on && midway.done.KEY_HANDOVER !== undefined
                ? "Optional — defaults to Day 0 + 38 days, counted from the keys date below."
                : "Optional — defaults to 13 weeks from today, then Day 0 + 38 days once the keys are received."}
            </p>
          </div>
        </CardContent>
      </Card>
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Location pin</CardTitle>
            <CardDescription>The PIN code places the pin near the store. Drag it, or tap the map, to mark the exact store — or use your current location on site.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <LocationPin loc={loc} />
            {err("lat")}
            {err("lng")}
          </CardContent>
        </Card>
        {partWay && <PartWayPicker steps={partWay.steps} groups={partWay.groups} value={midway} onChange={setMidway} errors={errors} />}
        {errors._ && <p className="text-sm text-destructive">{errors._}</p>}
        <Button type="submit" disabled={busy} className="h-11 w-full">
          {busy && <Loader2 className="size-4 animate-spin" />} Create store
        </Button>
      </div>
    </form>
  );
}
