/**
 * Date-only helpers. Business dates (handover, planned/actual dates) are calendar
 * dates with no time zone; they are stored as Postgres DATE and handled here as
 * UTC-midnight Date objects so arithmetic never shifts a day.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Parse "YYYY-MM-DD" into a UTC-midnight Date. Throws on invalid input. */
export function parseDateOnly(value: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) throw new Error(`Invalid date "${value}", expected YYYY-MM-DD`);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) {
    throw new Error(`Invalid date "${value}"`);
  }
  return d;
}

/** Years either side of today a date may lie; further away is a mistyped year (0026, 2202). */
const MAX_YEARS_AWAY = 5;

/** What is wrong with a "YYYY-MM-DD" a person entered, or null: a day that does not exist
 * (31 February) or a mistyped year. */
export function dateProblem(value: string, today: Date = todayInIndia()): string | null {
  const year = /^(\d{4})-\d{2}-\d{2}$/.exec(value)?.[1];
  if (year && Math.abs(Number(year) - today.getUTCFullYear()) > MAX_YEARS_AWAY) return `Check the year: ${year}`;
  try {
    parseDateOnly(value);
    return null;
  } catch {
    return "Enter a valid date";
  }
}

export function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MS_PER_DAY);
}

/** Whole days from `from` to `to` (date parts only). */
export function daysBetween(from: Date, to: Date): number {
  const a = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  const b = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  return Math.round((b - a) / MS_PER_DAY);
}

/** Today's calendar date in India (IST, UTC+5:30) as a UTC-midnight Date. */
export function todayInIndia(now: Date = new Date()): Date {
  const ist = new Date(now.getTime() + 330 * 60 * 1000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
}
