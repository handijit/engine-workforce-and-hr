import { DAY_MIN, dayStart, overlap, timeMinutes } from "./clock";
import { legalBreak, shiftSpan } from "./plan";
import type { DayPlan, Span } from "./plan";
import type { DayPunches } from "./punches";

/** The longest night work of a day (4857 art. 69), in minutes. */
const NIGHT_LIMIT_MIN = 450;

const DAY_STATUSES = [
  "present",
  "incomplete",
  "absent",
  "leave",
  "holiday",
  "weekly_off",
  "unplanned",
  "not_employed",
] as const;
type DayStatus = (typeof DAY_STATUSES)[number];

const ISSUE_CODES = [
  "single_punch",
  "off_shift",
  "unknown_order",
  "holiday_work",
  "night_over_limit",
] as const;
type IssueCode = (typeof ISSUE_CODES)[number];

/** The issues that stand in the way of the period's approval; the others are only told. */
const BLOCKING_ISSUES: readonly IssueCode[] = Object.freeze([
  "single_punch",
  "off_shift",
  "unknown_order",
]);

/** Up to so long after the shift's end a single reading is taken for the way out, in minutes. */
const LEAVING_MIN = 60;

/** The letters of the timesheet that are not a leave type's. */
const DAY_CODES = Object.freeze({
  worked: "X",
  weeklyOff: "H",
  holiday: "G",
  absent: "D",
});

type Holiday = {
  readonly kind: "official" | "half_day" | "administrative";
  /** A half day's holiday starts then (`HH:MM`). */
  readonly halfFrom: string | null;
};

/** A leave as a day sees it. */
type DayLeave = {
  readonly dayCode: string;
  /** Set for an hourly leave: its hours of the day. */
  readonly hours: { readonly from: string; readonly to: string } | null;
  /** A yearly leave: weekly days off and holidays inside it stay what they are (art. 56). */
  readonly isAnnual: boolean;
};

/** What a day is worked out from, and nothing else. */
type DayFacts = {
  readonly day: string;
  readonly isEmployed: boolean;
  readonly plan: DayPlan;
  readonly holiday: Holiday | null;
  readonly leaves: readonly DayLeave[];
  readonly punches: DayPunches;
  readonly night: { readonly start: string; readonly end: string };
  readonly hasNightConsent: boolean;
};

/** A person's day, worked out (`workforce_day`). */
type DayResult = {
  readonly day: string;
  readonly shiftTypeId: string | null;
  /** Wall minutes. */
  readonly plannedStart: number | null;
  readonly plannedEnd: number | null;
  readonly firstIn: number | null;
  readonly lastOut: number | null;
  readonly workedMin: number;
  readonly lateMin: number;
  readonly earlyMin: number;
  readonly missingMin: number;
  readonly overtimeMin: number;
  readonly nightMin: number;
  readonly status: DayStatus;
  readonly dayCode: string;
  readonly issues: readonly IssueCode[];
};

/** The minutes of a span that fall in the night, whichever midnight they are near. */
const nightMinutes = ({ from, to }: Span, night: DayFacts["night"]): number => {
  const start = timeMinutes(night.start);
  const end = timeMinutes(night.end);
  const length = end > start ? end - start : end - start + DAY_MIN;
  let total = 0;
  for (
    let midnight = Math.floor(from / DAY_MIN) * DAY_MIN - DAY_MIN;
    midnight < to;
    midnight += DAY_MIN
  )
    total += overlap(from, to, midnight + start, midnight + start + length);
  return total;
};

/** What is expected of the person that day, after its half holiday and hourly leaves. */
type Expected = Span & {
  readonly shiftTypeId: string;
  readonly breakMin: number;
  /** When the half holiday cut the shift short, and the break of the whole shift. */
  readonly cut: { readonly at: number; readonly breakMin: number } | null;
  /** Hours of leave between the shift's two ends. */
  readonly awayMin: number;
  readonly lateGraceMin: number;
  readonly earlyGraceMin: number;
  readonly overtimeAfterMin: number;
};

/** Whether a holiday takes the whole day. */
const isFullHoliday = (holiday: Holiday | null): boolean =>
  holiday !== null && holiday.kind !== "half_day";

const expectedOf = ({
  day,
  holiday,
  leaves,
  plan,
}: DayFacts): Expected | null => {
  if (plan.kind !== "shift") return null;
  if (isFullHoliday(holiday)) return null;
  const { shift } = plan;
  const whole = shiftSpan(shift, day);
  const midnight = dayStart(day);
  let { from, to } = whole;
  let { breakMin } = shift;
  let cut: Expected["cut"] = null;
  if (holiday !== null) {
    to = Math.min(to, midnight + timeMinutes(holiday.halfFrom as string));
    if (to <= from) return null;
    if (to < whole.to) {
      cut = { at: to, breakMin };
      breakMin = Math.min(breakMin, legalBreak(to - from));
    }
  }
  let awayMin = 0;
  for (const { hours } of leaves) {
    if (hours === null) continue;
    // The hours of a night shift's morning are the next day's.
    const at = (time: string): number => {
      const minute = midnight + timeMinutes(time);
      return minute < whole.from && whole.to > midnight + DAY_MIN
        ? minute + DAY_MIN
        : minute;
    };
    const start = at(hours.from);
    const end = at(hours.to);
    if (start <= from && end > from) from = Math.min(end, to);
    else if (end >= to && start < to) to = Math.max(start, from);
    else awayMin += overlap(from, to, start, end);
  }
  return {
    shiftTypeId: shift.id,
    from,
    to,
    breakMin,
    cut,
    awayMin,
    lateGraceMin: shift.lateGraceMin,
    earlyGraceMin: shift.earlyGraceMin,
    overtimeAfterMin: shift.overtimeAfterMin,
  };
};

/**
 * The break of a day with work expected. Work that goes on into the half holiday has the shift
 * type's break; the minutes past the holiday's start are the first to go into it, so somebody who
 * leaves a little late does not lose the whole break.
 */
const breakOf = ({ breakMin, cut }: Expected, lastOut: number): number =>
  cut === null
    ? breakMin
    : Math.min(cut.breakMin, breakMin + Math.max(0, lastOut - cut.at));

/** The day's status and letter when nobody was read. */
const quietDay = (
  { holiday, leaves, plan }: DayFacts,
  expected: Expected | null
): Pick<DayResult, "status" | "dayCode"> => {
  const isOff = plan.kind === "off";
  const isHoliday = isFullHoliday(holiday);
  // Hours of leave that take the whole shift are a day of leave.
  const isAway = expected !== null && expected.to <= expected.from;
  const leave = leaves.find(({ hours, isAnnual }) =>
    hours === null ? !(isAnnual && (isOff || isHoliday)) : isAway
  );
  if (leave !== undefined) return { status: "leave", dayCode: leave.dayCode };
  if (isHoliday) return { status: "holiday", dayCode: DAY_CODES.holiday };
  if (isOff) return { status: "weekly_off", dayCode: DAY_CODES.weeklyOff };
  if (plan.kind === "none") return { status: "unplanned", dayCode: "" };
  return { status: "absent", dayCode: DAY_CODES.absent };
};

/**
 * One person's one day (engine document section 5.2). The same facts always give the same row:
 * the first reading that counts is the way in, the last the way out.
 */
const calculateDay = (facts: DayFacts): DayResult => {
  const { day, hasNightConsent, holiday, isEmployed, night, plan, punches } =
    facts;
  const expected = expectedOf(facts);
  const blank = {
    day,
    shiftTypeId: plan.kind === "shift" ? plan.shift.id : null,
    plannedStart: expected?.from ?? null,
    plannedEnd: expected?.to ?? null,
    firstIn: null,
    lastOut: null,
    workedMin: 0,
    lateMin: 0,
    earlyMin: 0,
    missingMin: 0,
    overtimeMin: 0,
    nightMin: 0,
  } satisfies Partial<DayResult>;
  if (!isEmployed)
    return {
      ...blank,
      shiftTypeId: null,
      plannedStart: null,
      plannedEnd: null,
      status: "not_employed",
      dayCode: "",
      issues: [],
    };

  const stray: readonly IssueCode[] =
    punches.stray.length === 0 ? [] : ["off_shift"];
  const [first] = punches.own;
  const last = punches.own.at(-1);
  if (first === undefined || last === undefined) {
    // A half holiday whose other half has no work of this shift is a holiday for the person.
    const quiet =
      holiday?.kind === "half_day" && plan.kind === "shift" && expected === null
        ? quietDay(
            { ...facts, holiday: { kind: "official", halfFrom: null } },
            expected
          )
        : quietDay(facts, expected);
    return {
      ...blank,
      ...quiet,
      missingMin:
        quiet.status === "absent" && expected !== null
          ? Math.max(
              0,
              expected.to - expected.from - expected.breakMin - expected.awayMin
            )
          : 0,
      issues: stray,
    };
  }

  // Work on a day off or a holiday is counted apart; the day keeps its letter.
  const isRestDay = plan.kind !== "none" && expected === null;
  let dayCode: string = DAY_CODES.worked;
  if (isRestDay)
    dayCode =
      plan.kind === "off" && !isFullHoliday(holiday)
        ? DAY_CODES.weeklyOff
        : DAY_CODES.holiday;
  /** How late a way in is; past the grace the whole of it counts. */
  const lateOf = (at: number): number =>
    expected !== null &&
    expected.to > expected.from &&
    at > expected.from + expected.lateGraceMin
      ? Math.min(at, expected.to) - expected.from
      : 0;
  if (punches.own.length === 1) {
    // Late is told while the person is still inside; a reading of the shift's second half may as
    // well be the way out of somebody who forgot the way in, unless its way is said.
    const isWayIn =
      first.way === "in" ||
      (first.way === null &&
        expected !== null &&
        first.at < (expected.from + expected.to) / 2);
    const lateMin = isWayIn ? lateOf(first.at) : 0;
    // The only reading of the day is after the shift has ended: nobody was read in it.
    const isAfter =
      first.way !== "out" &&
      expected !== null &&
      expected.to > expected.from &&
      first.at > expected.to + LEAVING_MIN;
    return {
      ...blank,
      ...(first.way === "out" ? { lastOut: first.at } : { firstIn: first.at }),
      lateMin,
      missingMin: lateMin,
      status: "incomplete",
      dayCode,
      issues: [
        "single_punch",
        ...(isAfter && stray.length === 0 ? (["off_shift"] as const) : stray),
      ],
    };
  }

  const span = { from: first.at, to: last.at };
  const length = span.to - span.from;
  let breakMin = legalBreak(length);
  if (expected !== null) breakMin = breakOf(expected, span.to);
  else if (plan.kind === "shift") breakMin = plan.shift.breakMin;
  const workedMin = Math.max(0, length - breakMin - (expected?.awayMin ?? 0));
  const nightMin = nightMinutes(span, night);

  const lateMin = lateOf(span.from);
  let earlyMin = 0;
  let overtimeMin = 0;
  if (expected !== null && expected.to > expected.from) {
    if (span.to < expected.to - expected.earlyGraceMin)
      earlyMin = expected.to - Math.max(span.to, expected.from);
    const plannedMin = Math.max(
      0,
      expected.to - expected.from - expected.breakMin - expected.awayMin
    );
    overtimeMin = Math.max(
      0,
      workedMin - plannedMin - expected.overtimeAfterMin
    );
  }
  const issues: IssueCode[] = [];
  if (first.way === "out" || last.way === "in") issues.push("unknown_order");
  issues.push(...stray);
  if (isRestDay) issues.push("holiday_work");
  if (nightMin > NIGHT_LIMIT_MIN && !hasNightConsent)
    issues.push("night_over_limit");
  return {
    ...blank,
    firstIn: span.from,
    lastOut: span.to,
    workedMin,
    lateMin,
    earlyMin,
    missingMin: lateMin + earlyMin,
    overtimeMin,
    nightMin,
    status: "present",
    dayCode,
    issues,
  };
};

export type { DayFacts, DayLeave, DayResult, DayStatus, Holiday, IssueCode };
export {
  BLOCKING_ISSUES,
  calculateDay,
  DAY_CODES,
  DAY_STATUSES,
  ISSUE_CODES,
  NIGHT_LIMIT_MIN,
  nightMinutes,
};
