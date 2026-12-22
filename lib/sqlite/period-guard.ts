import type { DataContext } from "@handijitcom/data/sqlite";
import {
  dayOf,
  minuteOf,
  shiftDay,
} from "@handijitcom/engine-workforce-and-hr";

import { createPeriods } from "./periods";
import type { PeriodReader } from "./periods";
import { STAFF_TYPE } from "./services";

type WriteEvent = Parameters<DataContext["beforeWrite"]>[0];
type Row = WriteEvent["row"];
/** Days from one to another; no end is open-ended. */
type Span = readonly [from: string, to: string | null];

const dayOfRow = (row: Row): Span[] => [
  [row["day"] as string, row["day"] as string],
];
const spanOfRow = (row: Row): Span => [
  row["starts_on"] as string,
  row["ends_on"] as string | null,
];

/**
 * A pattern whose end alone moves changes the days between its two ends: the one a person had is
 * closed on the day a new one starts, however far back it began.
 */
const assignmentSpans = ({ previous, row }: WriteEvent): Span[] => {
  if (
    previous === null ||
    previous["deleted_at"] !== row["deleted_at"] ||
    previous["starts_on"] !== row["starts_on"] ||
    previous["schedule_id"] !== row["schedule_id"] ||
    previous["ends_on"] === row["ends_on"]
  )
    return [previous ?? row, row].map(spanOfRow);
  const ends = [previous, row].map((each) => each["ends_on"] as string | null);
  const [first] = ends.filter((end) => end !== null).sort() as [string];
  return [
    [
      shiftDay(first, 1),
      ends.includes(null) ? null : (ends.sort()[1] as string),
    ],
  ];
};

/**
 * A reading near midnight may be the next day's shift: the operations know whose day it is, so
 * the last evening of a closed month is left to them.
 */
const readingSpans = ({ row }: WriteEvent): Span[] => {
  if (row["subject_type"] !== STAFF_TYPE) return [];
  const day = dayOf(minuteOf(row["passed_at"] as string));
  return [[shiftDay(day, 1), day]];
};

const ownRows =
  (spans: (row: Row) => Span[]) =>
  ({ previous, row }: WriteEvent): Span[] =>
    [previous ?? row, row].flatMap(spans);

/** The days a write changes, by the table it is on. */
const SPANS: Readonly<Record<string, (event: WriteEvent) => Span[]>> = {
  entrycontrol_pass: readingSpans,
  workforce_leave: ownRows((row) => [spanOfRow(row)]),
  workforce_schedule_assignment: assignmentSpans,
  workforce_day_override: ownRows(dayOfRow),
  workforce_day_approval: ownRows(dayOfRow),
  workforce_holiday: ownRows(dayOfRow),
};

/**
 * The lock of the approved months at the file itself (engine document section 3.4): the
 * operations refuse first, with the sentence for their screen; here every other way in is
 * closed too, the undo stack above all.
 */
const guardPeriods = (db: PeriodReader): ((event: WriteEvent) => void) => {
  let periods: ReturnType<typeof createPeriods> | undefined;
  return (event) => {
    const spans = SPANS[event.table.name]?.(event) ?? [];
    if (spans.length === 0) return;
    // The table of the months is there once the file is migrated.
    periods ??= createPeriods({ db });
    for (const [from, to] of spans) periods.requireOpen(from, to);
  };
};

export { guardPeriods };
