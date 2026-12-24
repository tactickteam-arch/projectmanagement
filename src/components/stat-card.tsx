import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TONES = {
  default: { chip: "bg-muted text-muted-foreground ring-border", bar: "bg-border" },
  indigo: { chip: "bg-indigo-50 text-indigo-600 ring-indigo-100", bar: "bg-indigo-500" },
  sky: { chip: "bg-sky-50 text-sky-600 ring-sky-100", bar: "bg-sky-500" },
  red: { chip: "bg-red-50 text-red-600 ring-red-100", bar: "bg-red-500" },
  amber: { chip: "bg-amber-50 text-amber-600 ring-amber-100", bar: "bg-amber-400" },
  green: { chip: "bg-emerald-50 text-emerald-600 ring-emerald-100", bar: "bg-emerald-500" },
  violet: { chip: "bg-violet-50 text-violet-600 ring-violet-100", bar: "bg-violet-500" },
  // Older names, kept for the pages that still use them.
  danger: { chip: "bg-red-50 text-red-600 ring-red-100", bar: "bg-red-500" },
  warning: { chip: "bg-amber-50 text-amber-600 ring-amber-100", bar: "bg-amber-400" },
  success: { chip: "bg-emerald-50 text-emerald-600 ring-emerald-100", bar: "bg-emerald-500" },
} as const;

/** A number with its label, a coloured icon and a thin colour line along the bottom. */
export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "default",
  href,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: keyof typeof TONES;
  href?: string;
}) {
  const t = TONES[tone];
  const body = (
    <div className={cn("relative h-full overflow-hidden rounded-xl border bg-card p-4 shadow-xs transition", href && "hover:-translate-y-px hover:shadow-md")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          <p className="mt-1 text-2xl leading-tight font-semibold tracking-tight tabular-nums">{value}</p>
        </div>
        {icon && (
          <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg ring-1", t.chip)} aria-hidden>
            {icon}
          </span>
        )}
      </div>
      {hint && <p className="mt-2 text-xs text-muted-foreground">{hint}</p>}
      <span className={cn("absolute inset-x-0 bottom-0 h-1 opacity-80", t.bar)} aria-hidden />
    </div>
  );
  return href ? (
    <Link href={href} className="block h-full rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
      {body}
    </Link>
  ) : (
    body
  );
}
