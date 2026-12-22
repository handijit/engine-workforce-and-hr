import {
  periodOf,
  shiftPeriod,
  workforceError,
} from "@handijitcom/engine-workforce-and-hr";
import { MONTH_NAMES } from "@handijitcom/date";

/** A month as the user reads it: `Mart 2026`. */
const periodText = (period: string): string =>
  `${MONTH_NAMES[Number(period.slice(5, 7)) - 1] as string} ${period.slice(0, 4)}`;

/** The months whose timesheet is approved: nothing of theirs changes any more. */
type Periods = {
  /** The approved and locked months, in order. */
  readonly closed: () => readonly string[];
  readonly isClosed: (day: string) => boolean;
  /** The first closed month a range of days meets; no end is open-ended. */
  readonly closedIn: (from: string, to: string | null) => string | undefined;
  /** A day, or the first one after the last closed month when that is later. */
  readonly openFrom: (day: string) => string;
  /** Refuses a write that touches a day of a closed month; no end is open-ended. */
  readonly requireOpen: (from: string, to?: string | null) => void;
};

/** What reading the months takes of a connection. */
type PeriodReader = {
  readonly prepare: (sql: string) => { readonly all: () => unknown[] };
};

const createPeriods = ({ db }: { readonly db: PeriodReader }): Periods => {
  const read = db.prepare(
    `SELECT period FROM workforce_period
      WHERE status IN ('approved', 'locked') AND deleted_at IS NULL ORDER BY period`
  );
  const closed = (): string[] =>
    (read.all() as { period: string }[]).map(({ period }) => period);
  const closedIn: Periods["closedIn"] = (from, to) =>
    closed().find(
      (period) =>
        period >= periodOf(from) && (to === null || period <= periodOf(to))
    );
  return {
    closed,
    isClosed: (day) => closedIn(day, day) !== undefined,
    closedIn,
    openFrom: (day) => {
      const last = closed().at(-1);
      const next = last === undefined ? day : `${shiftPeriod(last, 1)}-01`;
      return next > day ? next : day;
    },
    requireOpen: (from, to = from) => {
      const hit = closedIn(from, to);
      if (hit !== undefined)
        throw workforceError(
          "PERIOD_LOCKED",
          `${periodText(hit)} puantajı onaylı. Değiştirmek için Puantaj'dan kilidi açın.`
        );
    },
  };
};

export type { PeriodReader, Periods };
export { createPeriods, periodText };
