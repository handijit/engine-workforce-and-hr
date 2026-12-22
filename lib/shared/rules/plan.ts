import { DAY_MIN, dayStart, timeMinutes } from "./clock";

/** A shift type as the daily calculation reads it. */
type Shift = {
  readonly id: string;
  /** `HH:MM`; an end not after the start is the next day's. */
  readonly startsAt: string;
  readonly endsAt: string;
  readonly breakMin: number;
  readonly lateGraceMin: number;
  readonly earlyGraceMin: number;
  readonly overtimeAfterMin: number;
};

/** A working pattern: which shift each day of its cycle has. */
type Schedule = {
  /** The first day of a cycle. */
  readonly anchorOn: string;
  /** A shift type's id for each day of the cycle; null is a weekly day off. */
  readonly days: readonly (string | null)[];
};

/** A pattern a person follows from a day on, up to `endsOn` when it has one. */
type Assignment = {
  readonly startsOn: string;
  readonly endsOn: string | null;
  readonly scheduleId: string;
};

/** What a person's day is planned as: a shift, a day off, or nothing at all. */
type DayPlan =
  | { readonly kind: "shift"; readonly shift: Shift }
  | { readonly kind: "off" }
  | { readonly kind: "none" };

type Span = { readonly from: number; readonly to: number };

/** The shift type of a day in a pattern, null for its day off. */
const scheduledShift = (
  { anchorOn, days }: Schedule,
  day: string
): string | null => {
  const offset = (dayStart(day) - dayStart(anchorOn)) / DAY_MIN;
  const { length } = days;
  return days[((offset % length) + length) % length] as string | null;
};

const covers = (
  range: { readonly startsOn: string; readonly endsOn: string | null },
  day: string
): boolean =>
  range.startsOn <= day && (range.endsOn === null || day <= range.endsOn);

/** A shift's span on a day, in wall minutes. */
const shiftSpan = (shift: Shift, day: string): Span => {
  const start = timeMinutes(shift.startsAt);
  const end = timeMinutes(shift.endsAt);
  const midnight = dayStart(day);
  return {
    from: midnight + start,
    to: midnight + end + (end > start ? 0 : DAY_MIN),
  };
};

/** The break the law gives a length of work (4857 art. 68). */
const legalBreak = (lengthMin: number): number => {
  if (lengthMin <= 0) return 0;
  if (lengthMin <= 240) return 15;
  return lengthMin <= 450 ? 30 : 60;
};

export type { Assignment, DayPlan, Schedule, Shift, Span };
export { covers, legalBreak, scheduledShift, shiftSpan };
