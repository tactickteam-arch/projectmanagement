import { MODULE_DEFINITIONS } from "@/modules";
import type { MidwayStep } from "./midway";

/** The launch steps as the mid-way rules see them: each step needs its prerequisites and, to be
 * done, the steps it completes after (e.g. Legal is done only after the keys). Kept apart from
 * midway.ts so the Add store form does not load the step definitions. */
export function midwaySteps(): MidwayStep[] {
  return MODULE_DEFINITIONS.map((d) => ({ moduleType: d.moduleType, needs: [...new Set([...d.requires, ...(d.completeAfter ?? [])])] }));
}
