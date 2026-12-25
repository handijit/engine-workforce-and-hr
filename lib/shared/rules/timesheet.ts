import { shiftDay } from "./clock";
import type { DayStatus, IssueCode } from "./day";
import type { DayState } from "./state";

/**
 * What a file keeps of a month. The program writes `open` and `approved` alone; `calculated` and
 * `locked` are of files 1.0.7 and before wrote, and are read as the open and the approved month
 * they are.
 */
const PERIOD_STATUSES = ["open", "calculated", "approved", "locked"] as const;
/** A month as the program knows it: its approval closes it. */
type PeriodStatus = "open" | "approved";

const periodStatus = (kept: (typeof PERIOD_STATUSES)[number]): PeriodStatus =>
  kept === "approved" || kept === "locked" ? "approved" : "open";

/** A day as a period adds it up. */
type PeriodDay = {
  readonly day: string;
  readonly status: DayStatus;
  /** What the day is at the moment of the count: one still ahead is no absence. */
  readonly state: DayState;
  readonly dayCode: string;
  readonly workedMin: number;
  readonly lateMin: number;
  readonly nightMin: number;
  /** What counts: the approved minutes when the business approves overtime. */
  readonly overtimeMin: number;
  readonly issues: readonly IssueCode[];
};

/** A person's month in figures (`workforce_period_line.totals_json`). */
type PeriodTotals = {
  readonly workedDays: number;
  readonly workedMin: number;
  readonly overtimeMin: number;
  readonly nightMin: number;
  readonly weeklyOff: number;
  readonly holidays: number;
  /** Worked on weekly days off and holidays. */
  readonly holidayWorkMin: number;
  readonly absent: number;
  readonly lateMin: number;
  /** Days by a leave type's letter. */
  readonly leaves: Readonly<Record<string, number>>;
};

/** The first and the last day of a period (`YYYY-MM`). */
const periodDays = (
  period: string
): { readonly from: string; readonly to: string } => {
  const from = `${period}-01`;
  const next = shiftDay(from, 31);
  return { from, to: shiftDay(`${next.slice(0, 7)}-01`, -1) };
};

/** The month a day is in. */
const periodOf = (day: string): string => day.slice(0, 7);

/** A month `count` months away. */
const shiftPeriod = (period: string, count: number): string => {
  const index =
    Number(period.slice(0, 4)) * 12 + Number(period.slice(5, 7)) - 1 + count;
  return `${String(Math.floor(index / 12)).padStart(4, "0")}-${String((index % 12) + 1).padStart(2, "0")}`;
};

/** A person's days added up. Work on a rest day is its own figure, never among the worked days. */
const periodTotals = (days: readonly PeriodDay[]): PeriodTotals => {
  const leaves: Record<string, number> = {};
  const totals = {
    workedDays: 0,
    workedMin: 0,
    overtimeMin: 0,
    nightMin: 0,
    weeklyOff: 0,
    holidays: 0,
    holidayWorkMin: 0,
    absent: 0,
    lateMin: 0,
  };
  for (const day of days) {
    const cameIn = day.status === "present" || day.status === "incomplete";
    if (day.issues.includes("holiday_work"))
      totals.holidayWorkMin += day.workedMin;
    else totals.workedMin += day.workedMin;
    totals.overtimeMin += day.overtimeMin;
    totals.nightMin += day.nightMin;
    totals.lateMin += day.lateMin;
    if (day.dayCode === "H") totals.weeklyOff += 1;
    else if (day.dayCode === "G") totals.holidays += 1;
    else if (cameIn) totals.workedDays += 1;
    else if (day.state === "absent") totals.absent += 1;
    else if (day.status === "leave")
      leaves[day.dayCode] = (leaves[day.dayCode] ?? 0) + 1;
  }
  return { ...totals, leaves };
};

export type { PeriodDay, PeriodStatus, PeriodTotals };
export {
  PERIOD_STATUSES,
  periodDays,
  periodOf,
  periodStatus,
  periodTotals,
  shiftPeriod,
};
