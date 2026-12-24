"use client";

import { BellRing, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError } from "@/lib/client-api";

/**
 * "Send reminder" (23 Dec 2026): tells whoever the step is waiting on, as an alert and (once on) an
 * e-mail. `to`: their names, shown before sending. `what`: what they are asked to do.
 */
export function ReminderButton({ moduleId, to, what, size = "sm", variant = "outline" }: { moduleId: string; to: string[]; what: string; size?: "sm" | "default"; variant?: "outline" | "default" }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ sentTo: string[] }>(`/api/modules/${moduleId}/remind`, { body: { note } });
      toast.success(`Reminder sent to ${r.sentTo.join(", ")}`);
      setOpen(false);
      setNote("");
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not send the reminder. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setError(null); }}>
      <PopoverTrigger asChild>
        <Button size={size} variant={variant} className={variant === "outline" ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100" : undefined}>
          <BellRing className="size-4" aria-hidden /> Send reminder
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-3">
        <div className="space-y-1 text-sm">
          <p className="font-semibold">Remind {to.length > 2 ? `${to.slice(0, 2).join(", ")} +${to.length - 2} more` : to.join(" and ")}</p>
          <p className="text-muted-foreground">About: {what}. They get an alert in the tracker, and an e-mail once e-mail is switched on.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`remind-${moduleId}`}>Note (optional)</Label>
          <Textarea id={`remind-${moduleId}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={3} placeholder="e.g. Please finish this by Friday." />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button size="sm" onClick={send} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <BellRing className="size-4" aria-hidden />} Send
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
