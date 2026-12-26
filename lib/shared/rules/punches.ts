import { DAY_MIN, dayOf, dayStart, shiftDay } from "./clock";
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
  /** The minutes two readings count as one within, or those of a reading's own day. */
  withinMin: number | ((punch: T) => number)
): { readonly kept: T[]; readonly repeats: T[] } => {
  const last = new Map<string, number>();
  const kept: T[] = [];
  const repeats: T[] = [];
  for (const punch of punches) {
    const before = last.get(punch.pointId);
    const within = typeof withinMin === "number" ? withinMin : withinMin(punch);
    if (before !== undefined && punch.at - before <= within)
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

/**
 * `splitByDay` where a plan was changed on some days (`changes`, in order): a day before a change
 * has the readings it had before it. `planBy` is a day's plan by the rules of another day.
 */
const splitOverChanges = (
  punches: readonly Punch[],
  planBy: (day: string, by: string) => DayPlan,
  changes: readonly string[]
): ReadonlyMap<string, DayPunches> => {
  const days = new Map<string, { own: Punch[]; stray: Punch[] }>();
  for (const punch of punches) {
    const today = dayOf(punch.at);
    /** The reading's day by the rules up to `last`. */
    const placed = (last: string): [string, DayPunches] =>
      [
        ...splitByDay([punch], (day) => planBy(day, day < last ? day : last)),
      ][0] as [string, DayPunches];
    const near = changes.filter(
      (change) => change >= shiftDay(today, -1) && change <= shiftDay(today, 1)
    );
    let found: [string, DayPunches] | undefined;
    let first = "";
    for (const change of near) {
      const before = placed(shiftDay(change, -1));
      if (before[0] < change) {
        found = before;
        break;
      }
      first = change;
    }
    const [own, held] = found ?? placed("9999-12-31");
    // What was no reading of the days before a change does not become one by it.
    const day = own < first ? first : own;
    const kept = days.get(day) ?? { own: [], stray: [] };
    kept.own.push(...held.own);
    kept.stray.push(...held.stray);
    days.set(day, kept);
  }
  return days;
};

/**
 * The readings of each day that count: a second one is left out within the minutes of the day it
 * belongs to, so a night's morning is judged by the rule of the day the night began.
 */
const countedPunches = (
  punches: readonly Punch[],
  split: (punches: readonly Punch[]) => ReadonlyMap<string, DayPunches>,
  withinOf: (day: string) => number
): ReadonlyMap<string, DayPunches> => {
  const days = split(punches);
  const within = new Map<string, number>();
  for (const [day, { own, stray }] of days)
    for (const { id } of [...own, ...stray]) within.set(id, withinOf(day));
  const { repeats } = dedupe(punches, ({ id }) => within.get(id) as number);
  if (repeats.length === 0) return days;
  const left = new Set(repeats);
  const counts = (punch: Punch): boolean => !left.has(punch);
  return new Map(
    [...days].map(([day, { own, stray }]) => [
      day,
      { own: own.filter(counts), stray: stray.filter(counts) },
    ])
  );
};

export type { DayPunches, Punch };
export {
  countedPunches,
  dedupe,
  NOTHING,
  splitByDay,
  splitOverChanges,
  WINDOW_AFTER_MIN,
  WINDOW_BEFORE_MIN,
};
