import type { Floor } from "@/generated/prisma/enums";

/**
 * Floors a store occupies (asked for after the 1 Dec 2026 demo): Ground to Fifth Floor (up to the
 * 5th floor, decided 14 Dec 2026) and Other, any combination. "Other" needs a description (e.g.
 * "Mezzanine", "Basement").
 * Before 4 Dec 2026 a store had one floor (stores.floor); that column is still read as a fallback
 * and kept in step for older deployments.
 */
export const FLOOR_OPTIONS: readonly { value: Floor; label: string }[] = [
  { value: "GROUND", label: "Ground Floor" },
  { value: "FIRST", label: "First Floor" },
  { value: "SECOND", label: "Second Floor" },
  { value: "THIRD", label: "Third Floor" },
  { value: "FOURTH", label: "Fourth Floor" },
  { value: "FIFTH", label: "Fifth Floor" },
  { value: "OTHER", label: "Other" },
];

export const FLOOR_VALUES: readonly Floor[] = FLOOR_OPTIONS.map((o) => o.value);

export const FLOOR_OTHER_MAX = 100;

export function floorLabel(f: Floor): string {
  return FLOOR_OPTIONS.find((o) => o.value === f)?.label ?? f;
}

/** Unique floors in building order: Ground, First … Fifth, then Other. */
export function sortFloors(list: readonly string[]): Floor[] {
  return FLOOR_VALUES.filter((v) => list.includes(v));
}

/** The store's floors: the list, or the single legacy floor for rows saved before the list existed. */
export function storeFloors(s: { floors?: readonly Floor[] | null; floor?: Floor | null }): Floor[] {
  if (s.floors && s.floors.length) return sortFloors(s.floors);
  return s.floor ? [s.floor] : [];
}

/** "Ground Floor, First Floor, Other: Mezzanine" — null when no floor is recorded. */
export function floorsLabel(floors: readonly Floor[], other: string | null | undefined): string | null {
  if (!floors.length) return null;
  return sortFloors(floors)
    .map((f) => (f === "OTHER" ? (other?.trim() ? `Other: ${other.trim()}` : "Other") : floorLabel(f)))
    .join(", ");
}

/**
 * Value for the legacy single `floor` column: the first floor the earliest app version knows
 * (Ground, First or Other), so a store only on higher floors is written as OTHER there.
 */
const LEGACY_FLOORS: readonly Floor[] = ["GROUND", "FIRST", "OTHER"];
export function legacyFloor(floors: readonly Floor[]): Floor | null {
  const sorted = sortFloors(floors);
  return sorted.find((f) => LEGACY_FLOORS.includes(f)) ?? (sorted.length ? "OTHER" : null);
}
