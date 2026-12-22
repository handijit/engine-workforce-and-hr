import { workforceError } from "@handijitcom/engine-workforce-and-hr";
import { HOLIDAY_COVERAGE, listHolidays } from "@handijitcom/tr-codes";

import type { WorkforceWorld } from "./world";

const [FIRST_YEAR, LAST_YEAR] = [
  HOLIDAY_COVERAGE.from,
  HOLIDAY_COVERAGE.to,
].map((day) => Number(day.slice(0, 4))) as [number, number];

/** Whether the program knows the year's official days. */
const isCovered = (year: number): boolean =>
  year >= FIRST_YEAR && year <= LAST_YEAR;

/** The noon an eve's holiday begins (2429 art. 1-2). */
const EVE_FROM = "13:00";

type Suggested = {
  readonly day: string;
  readonly name: string;
  readonly kind: "official" | "half_day";
  readonly halfFrom: string | null;
  /** The day is a holiday in the file already. */
  readonly isKept: boolean;
  /** The day is in a month whose timesheet is approved: nothing is added to it. */
  readonly isClosed: boolean;
};

/** A year's official and religious holidays, a day that is two of them once and whole. */
const suggestHolidays = (
  { data, periods }: WorkforceWorld,
  year: number
): readonly Suggested[] => {
  if (!isCovered(year))
    throw workforceError(
      "INVALID",
      "Bu yılın resmî tatil takvimi programda yok; günleri elle ekleyin.",
      "year"
    );
  const kept = new Set(
    (
      data.db
        .prepare(
          "SELECT day FROM workforce_holiday WHERE day LIKE ? AND deleted_at IS NULL"
        )
        .all(`${String(year)}-%`) as { day: string }[]
    ).map((row) => row.day)
  );
  const days = new Map<string, Suggested>();
  for (const { date, halfDay, name } of listHolidays(year)) {
    const before = days.get(date);
    const isHalf = halfDay && before?.kind !== "official";
    days.set(date, {
      day: date,
      name: before === undefined ? name : `${before.name}, ${name}`,
      kind: isHalf ? "half_day" : "official",
      halfFrom: isHalf ? EVE_FROM : null,
      isKept: kept.has(date),
      isClosed: periods.isClosed(date),
    });
  }
  return [...days.values()];
};

/**
 * The years of a range none of whose official days is in the file, though some can still be added:
 * a leave written there would count a holiday as a working day.
 */
const listMissingHolidayYears = (
  world: WorkforceWorld,
  from: string,
  to: string
): readonly number[] => {
  const first = Number(from.slice(0, 4));
  return Array.from(
    { length: Number(to.slice(0, 4)) - first + 1 },
    (_, index) => first + index
  ).filter((year) => {
    if (!isCovered(year)) return false;
    const days = suggestHolidays(world, year);
    return (
      days.every(({ isKept }) => !isKept) &&
      days.some(({ isClosed }) => !isClosed)
    );
  });
};

export { listMissingHolidayYears, suggestHolidays };
