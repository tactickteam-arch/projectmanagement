"use client";

import { Loader2, Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { Floor, OverallStatus } from "@/generated/prisma/enums";
import { api, ApiError } from "@/lib/client-api";
import { stateName } from "@/lib/india-states";
import { FloorPicker, OTHER_FLOOR_ERROR } from "./floor-picker";
import { LocationPin, PincodeInput, PincodeStatus, useStoreLocation } from "./store-location";

/** HQ: put a store On Hold / Dropped, or return it to automatic status. */
export function StatusOverride({ storeId, status }: { storeId: string; status: OverallStatus | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const manual = status === "ON_HOLD" || status === "DROPPED";
  async function set(value: string) {
    setBusy(true);
    try {
      await api(`/api/stores/${storeId}/status`, { body: { status: value } });
      toast.success(value === "AUTO" ? "Status returned to automatic" : "Status updated");
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not change status");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Select value="" onValueChange={set} disabled={busy}>
      <SelectTrigger className="w-auto" size="sm" aria-label="Change overall status">
        <SelectValue placeholder={busy ? "Updating…" : "HQ status override"} />
      </SelectTrigger>
      <SelectContent>
        {status !== "ON_HOLD" && <SelectItem value="ON_HOLD">Put On Hold</SelectItem>}
        {status !== "DROPPED" && <SelectItem value="DROPPED">Mark Dropped</SelectItem>}
        {manual && <SelectItem value="AUTO">Resume (automatic status)</SelectItem>}
      </SelectContent>
    </Select>
  );
}

export interface EditableStore {
  id: string;
  name: string;
  state: string;
  city: string;
  area: string | null;
  pincode: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  storeType: "OWN" | "FRANCHISE" | null;
  carpetAreaSqft: number | null;
  floors: Floor[];
  floorOther: string | null;
  targetLaunchDate: string | null;
  actualLaunchDate: string | null;
  overallStatus: OverallStatus | null;
}

/** Store owner / SuperAdmin: edit master fields (state, city and code are fixed). The dialog's
 * content mounts when it opens, so every opening starts from the saved values. */
export function EditStoreDialog({ store }: { store: EditableStore }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Pencil className="size-4" /> Edit details
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit store details</DialogTitle>
          <DialogDescription>
            State ({stateName(store.state)}), city ({store.city}) and store code cannot be changed after creation.
          </DialogDescription>
        </DialogHeader>
        {open && <EditStoreForm store={store} onDone={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function EditStoreForm({ store, onDone }: { store: EditableStore; onDone: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [storeType, setStoreType] = useState(store.storeType ?? "");
  const [floors, setFloors] = useState<Floor[]>(store.floors);
  const [floorOther, setFloorOther] = useState(store.floorOther ?? "");
  const loc = useStoreLocation(
    { state: store.state, city: store.city, area: store.area ?? "", pincode: store.pincode ?? "", lat: store.lat, lng: store.lng },
    { lockStateCity: true },
  );

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const s = (k: string) => (f.get(k) as string | null)?.trim() || null;
    if (floors.includes("OTHER") && !floorOther.trim()) {
      setErrors({ floorOther: OTHER_FLOOR_ERROR });
      return;
    }
    const body: Record<string, unknown> = {
      name: s("name"),
      area: loc.area.trim() || null,
      pincode: loc.pincode || null,
      address: s("address"),
      storeType: storeType || null,
      floors,
      floorOther: floors.includes("OTHER") ? floorOther.trim() : null,
      carpetAreaSqft: s("carpetAreaSqft") ? Number(s("carpetAreaSqft")) : null,
      targetLaunchDate: s("targetLaunchDate"),
      // The pin is only sent when there is one; clearing a saved pin is not offered.
      ...(loc.pin ? { lat: loc.pin.lat, lng: loc.pin.lng } : {}),
    };
    setBusy(true);
    setErrors({});
    try {
      await api(`/api/stores/${store.id}`, { method: "PATCH", body });
      toast.success("Store details saved");
      onDone();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors({ ...err.fieldErrors, _: err.message });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <Field label="Store name" error={errors.name} className="sm:col-span-2">
        <Input name="name" defaultValue={store.name} required />
      </Field>
      <Field label="PIN code" error={errors.pincode}>
        <PincodeInput loc={loc} id="edit-pincode" invalid={!!errors.pincode} />
      </Field>
      <Field label="Area / locality" error={errors.area}>
        <Input name="area" value={loc.area} onChange={(e) => loc.setArea(e.target.value)} />
      </Field>
      <div className="sm:col-span-2">
        <PincodeStatus loc={loc} id="edit-pincode" />
      </div>
      <Field label="Full address" error={errors.address} className="sm:col-span-2">
        <Textarea name="address" defaultValue={store.address ?? ""} rows={2} />
      </Field>
      <Field label="Store type">
        <Select value={storeType} onValueChange={(v) => setStoreType(v as typeof storeType)}>
          <SelectTrigger className="w-full" aria-label="Store type">
            <SelectValue placeholder="Choose" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="OWN">Own</SelectItem>
            <SelectItem value="FRANCHISE">Franchise</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <Field label="Carpet area (sq ft)" error={errors.carpetAreaSqft}>
        <Input name="carpetAreaSqft" type="number" min={1} defaultValue={store.carpetAreaSqft ?? ""} />
      </Field>
      <Field label="Target launch date" error={errors.targetLaunchDate}>
        <Input name="targetLaunchDate" type="date" defaultValue={store.targetLaunchDate ?? ""} />
      </Field>
      <p className="text-xs text-muted-foreground sm:col-span-2">
        Carpet area drives the SOP power-load and AC checks. The soft launch date is recorded by the 7 · Soft launch step.
      </p>
      <div className="sm:col-span-2">
        <FloorPicker idPrefix="edit-floor" value={floors} onChange={setFloors} other={floorOther} onOtherChange={setFloorOther} error={errors.floors} otherError={errors.floorOther} />
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <Label>Location pin</Label>
        <p className="text-xs text-muted-foreground">Drag the pin or tap the map to mark the exact store. A new PIN code moves the pin to its area.</p>
        <LocationPin loc={loc} mapClassName="h-60" />
        {(errors.lat || errors.lng) && <p className="text-xs text-destructive">{errors.lat ?? errors.lng}</p>}
      </div>
      {errors._ && <p className="text-sm text-destructive sm:col-span-2">{errors._}</p>}
      <DialogFooter className="sm:col-span-2">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="size-4 animate-spin" />} Save
        </Button>
      </DialogFooter>
    </form>
  );
}

function Field({ label, error, hint, className, children }: { label: string; error?: string; hint?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`space-y-1.5 ${className ?? ""}`}>
      <Label>{label}</Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
