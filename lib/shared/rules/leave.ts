import { daysIn, weekdayOf } from "./clock";
import type { Holiday } from "./day";
import type { DayPlan } from "./plan";

/** What a leave's day count needs to know of each of its days. */
type LeaveDays = {
  readonly planOf: (day: string) => DayPlan;
  readonly holidayOf: (day: string) => Holiday | null;
};

/**
 * The working days a leave takes: weekly days off and holidays are not counted (4857 art. 56). A
 * half holiday takes the whole day of leave, as the person would have worked its first half.
 * A person without a pattern is taken to rest on Sundays.
 */
const countLeaveDays = (
  from: string,
  to: string,
  { holidayOf, planOf }: LeaveDays
): number =>
  daysIn(from, to).filter((day) => {
    const holiday = holidayOf(day);
    if (holiday !== null && holiday.kind !== "half_day") return false;
    const plan = planOf(day);
    return plan.kind === "none" ? weekdayOf(day) !== 7 : plan.kind === "shift";
  }).length;

/** Whole years between two days: the anniversaries passed. */
const yearsBetween = (from: string, to: string): number => {
  const years = Number(to.slice(0, 4)) - Number(from.slice(0, 4));
  return to.slice(5) < from.slice(5) ? years - 1 : years;
};

/** A day's anniversary in a later year; 29 February has its own on 1 March in a common year. */
const anniversary = (day: string, years: number): string => {
  const year = String(Number(day.slice(0, 4)) + years).padStart(4, "0");
  if (day.slice(5) !== "02-29") return `${year}${day.slice(4)}`;
  const date = new Date(Date.UTC(Number(year), 1, 29));
  return date.toISOString().slice(0, 10);
};

/**
 * The yearly leave a completed year of seniority gives (4857 art. 53): 14 days up to five years,
 * the fifth included, 20 up to fifteen, 26 from the fifteenth on; at least 20 for a person of 18
 * or younger and of 50 or older on the day.
 */
const annualRight = (seniorityYears: number, age: number | null): number => {
  if (seniorityYears < 1) return 0;
  let days = 26;
  if (seniorityYears <= 5) days = 14;
  else if (seniorityYears < 15) days = 20;
  return age !== null && (age <= 18 || age >= 50) ? Math.max(days, 20) : days;
};

/** A yearly right that has come: its day and how many days it is. */
type Right = { readonly accruedOn: string; readonly days: number };

/**
 * The rights to write for a person up to today. `after` is the day of the last one written or of
 * the opening balance: every anniversary since then is given. Without one only the latest is: the
 * years before the program are the opening balance's, which the business writes.
 */
const dueRights = ({
  after,
  birthDate,
  seniorityFrom,
  today,
}: {
  readonly seniorityFrom: string;
  readonly birthDate: string | null;
  readonly after: string | null;
  readonly today: string;
}): readonly Right[] => {
  const years = yearsBetween(seniorityFrom, today);
  const rights: Right[] = [];
  for (
    let year = after === null ? Math.max(1, years) : 1;
    year <= years;
    year += 1
  ) {
    const accruedOn = anniversary(seniorityFrom, year);
    if (after !== null && accruedOn <= after) continue;
    const age = birthDate === null ? null : yearsBetween(birthDate, accruedOn);
    rights.push({ accruedOn, days: annualRight(year, age) });
  }
  return rights;
};

/** The next anniversary after today and what it will give. */
const nextRight = (
  seniorityFrom: string,
  birthDate: string | null,
  today: string
): Right => {
  const year = Math.max(1, yearsBetween(seniorityFrom, today) + 1);
  const accruedOn = anniversary(seniorityFrom, year);
  return {
    accruedOn,
    days: annualRight(
      year,
      birthDate === null ? null : yearsBetween(birthDate, accruedOn)
    ),
  };
};

export type { LeaveDays, Right };
export {
  anniversary,
  annualRight,
  countLeaveDays,
  dueRights,
  nextRight,
  yearsBetween,
};
