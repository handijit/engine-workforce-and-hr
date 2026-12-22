import { shiftDay, weekdayOf } from "./clock";
import { NIGHT_LIMIT_MIN } from "./day";

/** The legal limits of working time, in minutes (4857 art. 41, 63 and 69). */
const WORK_LIMITS = Object.freeze({
  weekMin: 45 * 60,
  yearOvertimeMin: 270 * 60,
  /** Told before the year's limit is reached: 80% of it. */
  yearOvertimeWarnMin: 216 * 60,
  nightMin: NIGHT_LIMIT_MIN,
});

type LimitKind = "week" | "overtime_near" | "overtime_over" | "night";

/** A limit a person passed, or is near: what was counted against what is allowed. */
type LimitWarning = {
  readonly kind: LimitKind;
  /** The week's Monday, the year, or the night's day. */
  readonly on: string;
  readonly minutes: number;
  readonly limitMin: number;
};

type WorkedDay = {
  readonly day: string;
  readonly workedMin: number;
  readonly nightMin: number;
};

/** The Monday of a day's week. */
const weekStart = (day: string): string => shiftDay(day, 1 - weekdayOf(day));

/** What a person's days and the year's overtime say of the legal limits. Nothing is stopped. */
const limitWarnings = ({
  days,
  hasNightConsent,
  overtimeMin,
  year,
}: {
  readonly days: readonly WorkedDay[];
  readonly year: string;
  readonly overtimeMin: number;
  readonly hasNightConsent: boolean;
}): readonly LimitWarning[] => {
  const weeks = new Map<string, number>();
  for (const { day, workedMin } of days) {
    const monday = weekStart(day);
    weeks.set(monday, (weeks.get(monday) ?? 0) + workedMin);
  }
  const warnings: LimitWarning[] = [...weeks]
    .filter(([, minutes]) => minutes > WORK_LIMITS.weekMin)
    .map(([on, minutes]) => ({
      kind: "week",
      on,
      minutes,
      limitMin: WORK_LIMITS.weekMin,
    }));
  if (overtimeMin >= WORK_LIMITS.yearOvertimeWarnMin)
    warnings.push({
      kind:
        overtimeMin >= WORK_LIMITS.yearOvertimeMin
          ? "overtime_over"
          : "overtime_near",
      on: year,
      minutes: overtimeMin,
      limitMin: WORK_LIMITS.yearOvertimeMin,
    });
  if (!hasNightConsent)
    for (const { day, nightMin } of days)
      if (nightMin > WORK_LIMITS.nightMin)
        warnings.push({
          kind: "night",
          on: day,
          minutes: nightMin,
          limitMin: WORK_LIMITS.nightMin,
        });
  return warnings;
};

export type { LimitKind, LimitWarning, WorkedDay };
export { limitWarnings, weekStart, WORK_LIMITS };
