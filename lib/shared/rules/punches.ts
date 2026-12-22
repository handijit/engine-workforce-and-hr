import { DAY_MIN, dayOf, dayStart } from "./clock";
import { shiftSpan } from "./plan";
import type { DayPlan } from "./plan";

/** How long before a shift starts and after it ends a reading still belongs to it. */
const WINDOW_BEFORE_MIN = 240;
const WINDOW_AFTER_MIN = 480;

/** A reading that counts: not taken back, somebody's. */
type Punch = {
  readonly id: string;
  /** Its wall minute. */
  readonly at: number;
  readonly pointId: string;
  /** The way it went, when the reader or the person who wrote it says it; null when guessed. */
  readonly way: "in" | "out" | null;
};

/**
 * Leaves out a person's second reading at the same reader within `withinMin` minutes of the one
 * that counts. The readings are in time order; the answer keeps it.
 */
const dedupe = <T extends Pick<Punch, "at" | "pointId">>(
  punches: readonly T[],
  withinMin: number
): { readonly kept: T[]; readonly repeats: T[] } => {
  const last = new Map<string, number>();
  const kept: T[] = [];
  const repeats: T[] = [];
  for (const punch of punches) {
    const before = last.get(punch.pointId);
    if (before !== undefined && punch.at - before <= withinMin)
      repeats.push(punch);
    else {
      last.set(punch.pointId, punch.at);
      kept.push(punch);
    }
  }
  return { kept, repeats };
};

/** A day's readings: those of its shift, and those that belong to no shift. */
type DayPunches = {
  readonly own: readonly Punch[];
  /** Read on the day, outside the window of every shift around it. */
  readonly stray: readonly Punch[];
};

const NOTHING: DayPunches = Object.freeze({ own: [], stray: [] });

/**
 * Which day each reading belongs to. A shift takes the readings from 4 hours before it starts to
 * 8 hours after it ends, so a night's morning is written to the day the night began; a reading in
 * the window of two shifts goes to the nearer one (the earlier when they are as near). What no
 * shift takes stays on its calendar day: the day's own work when the day has no shift, a reading
 * out of shift when it has one.
 */
const splitByDay = (
  punches: readonly Punch[],
  planOf: (day: string) => DayPlan
): ReadonlyMap<string, DayPunches> => {
  const days = new Map<string, { own: Punch[]; stray: Punch[] }>();
  const put = (day: string, list: "own" | "stray", punch: Punch): void => {
    const held = days.get(day) ?? { own: [], stray: [] };
    held[list].push(punch);
    days.set(day, held);
  };
  for (const punch of punches) {
    const today = dayOf(punch.at);
    let best: { day: string; distance: number } | null = null;
    // The window reaches a day back (a night's morning) and, before midnight, a day ahead.
    for (const offset of [-1, 0, 1]) {
      const day = dayOf(dayStart(today) + offset * DAY_MIN);
      const plan = planOf(day);
      if (plan.kind !== "shift") continue;
      const { from, to } = shiftSpan(plan.shift, day);
      if (
        punch.at < from - WINDOW_BEFORE_MIN ||
        punch.at > to + WINDOW_AFTER_MIN
      )
        continue;
      const distance = Math.max(0, from - punch.at, punch.at - to);
      if (best === null || distance < best.distance) best = { day, distance };
    }
    if (best !== null) put(best.day, "own", punch);
    else put(today, planOf(today).kind === "shift" ? "stray" : "own", punch);
  }
  return days;
};

export type { DayPunches, Punch };
export { dedupe, NOTHING, splitByDay, WINDOW_AFTER_MIN, WINDOW_BEFORE_MIN };
