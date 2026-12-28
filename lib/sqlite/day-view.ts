import {
  COUNTED_OVERTIME,
  dayState,
  isAwaited,
  isDayOver,
  minuteOf,
  openIssues,
} from "@handijitcom/engine-workforce-and-hr";
import type {
  DayState,
  DayStatus,
  IssueCode,
} from "@handijitcom/engine-workforce-and-hr";

import { STAFF_TYPE } from "./services";
import type { WorkforceWorld } from "./world";

/** A person's day as the screens and the papers show it; the moments are instants. */
type DayView = {
  readonly staff: string;
  readonly name: string;
  readonly code: string;
  readonly department: string | null;
  readonly phone: string | null;
  readonly day: string;
  /** The planned shift's name; null without one. */
  readonly shift: string | null;
  readonly plannedStart: string | null;
  readonly plannedEnd: string | null;
  readonly firstIn: string | null;
  readonly lastOut: string | null;
  readonly workedMin: number;
  readonly lateMin: number;
  readonly earlyMin: number;
  readonly missingMin: number;
  readonly overtimeMin: number;
  /** The overtime the timesheet counts. */
  readonly countedOvertimeMin: number;
  readonly approvedMin: number | null;
  readonly nightMin: number;
  readonly status: DayStatus;
  readonly dayCode: string;
  readonly state: DayState;
  readonly issues: readonly IssueCode[];
  readonly accepted: readonly IssueCode[];
  /** The issues that wait: the day is over and nobody corrected or accepted them. */
  readonly open: readonly IssueCode[];
  readonly note: string;
};

type Raw = Omit<DayView, "accepted" | "issues" | "open" | "state"> & {
  readonly issues: string;
  readonly accepted: string | null;
  readonly isInside: number;
};

/** The person's last reading up to now that counts is a way in. */
const INSIDE = `coalesce((SELECT p.direction = 'in' FROM entrycontrol_pass p
  WHERE p.subject_type = '${STAFF_TYPE}' AND p.subject_id = d.staff_id
    AND p.passed_at >= d.first_in AND p.decision = 'allow' AND p.reversed_by IS NULL
    AND p.reverses_id IS NULL AND p.deleted_at IS NULL
  ORDER BY p.passed_at DESC, p.id DESC LIMIT 1), 0)`;

/** The days with their people, a removed one's too. */
const ALL_FROM = `workforce_day d
  JOIN employee_staff s ON s.id = d.staff_id
  LEFT JOIN party_contact c ON c.id = s.contact_id
  LEFT JOIN employee_department u ON u.id = s.department_id
  LEFT JOIN workforce_shift_type v ON v.id = d.shift_type_id
  LEFT JOIN workforce_day_approval a ON a.staff_id = d.staff_id AND a.day = d.day
    AND a.deleted_at IS NULL`;
/** The days of the people in the file. */
const DAY_FROM = ALL_FROM.replace(
  "s.id = d.staff_id",
  "s.id = d.staff_id AND s.deleted_at IS NULL"
);

const selectFrom = (from: string): string =>
  `SELECT d.staff_id AS staff, s.name, s.code, u.name AS department,
    NULLIF(c.phone_e164, '') AS phone, d.day,
    v.name AS shift, d.planned_start AS plannedStart, d.planned_end AS plannedEnd,
    d.first_in AS firstIn, d.last_out AS lastOut, d.worked_min AS workedMin,
    d.late_min AS lateMin, d.early_min AS earlyMin, d.missing_min AS missingMin,
    d.overtime_min AS overtimeMin, ${COUNTED_OVERTIME} AS countedOvertimeMin,
    a.overtime_approved_min AS approvedMin,
    d.night_min AS nightMin, d.status, d.day_code AS dayCode, d.issues_json AS issues,
    a.accepted_issues_json AS accepted, coalesce(a.note, '') AS note, ${INSIDE} AS isInside
  FROM ${from}`;

const minute = (instant: string | null): number | null =>
  instant === null ? null : minuteOf(instant);

/** The worked out days a condition over `d` and `s` picks, each said as it stands now. */
const readDays = (
  { data, minuteNow }: WorkforceWorld,
  where: string,
  params: readonly (string | number | null)[],
  orderBy = "s.name_sort, s.id, d.day",
  from = DAY_FROM
): readonly DayView[] => {
  const now = minuteNow();
  return (
    data.db
      .prepare(`${selectFrom(from)} WHERE ${where} ORDER BY ${orderBy}`)
      .all(...params) as Raw[]
  ).map(({ accepted, isInside, issues, ...row }) => {
    const facts = {
      day: row.day,
      status: row.status,
      issues: JSON.parse(issues) as IssueCode[],
      accepted: JSON.parse(accepted ?? "[]") as IssueCode[],
      plannedStart: minute(row.plannedStart),
      plannedEnd: minute(row.plannedEnd),
      lateMin: row.lateMin,
      earlyMin: row.earlyMin,
      isInside: isInside === 1,
    };
    return {
      ...row,
      // A day still ahead has no letter and misses nothing.
      ...(isAwaited(facts, now) ? { dayCode: "", missingMin: 0 } : {}),
      issues: facts.issues,
      accepted: facts.accepted,
      state: dayState(facts, now),
      open: isDayOver(facts, now) ? openIssues(facts) : [],
    };
  });
};

/** One person's days from a day to another, a removed one's too: an approved month keeps them. */
const readPersonDays = (
  world: WorkforceWorld,
  staffId: string,
  from: string,
  to: string
): readonly DayView[] =>
  readDays(
    world,
    "d.staff_id = ? AND d.day BETWEEN ? AND ?",
    [staffId, from, to],
    "d.day",
    ALL_FROM
  );

/** The days of the open months that wait for a correction. */
const waitingDays = (
  world: WorkforceWorld,
  from = "0000",
  to = "9999"
): readonly DayView[] =>
  readDays(
    world,
    `d.issues_json <> '[]' AND d.day BETWEEN ? AND ? AND NOT EXISTS (
      SELECT 1 FROM workforce_period c WHERE c.period = substr(d.day, 1, 7)
        AND c.status IN ('approved', 'locked') AND c.deleted_at IS NULL)`,
    [from, to],
    "d.day DESC, s.name_sort, s.id"
  ).filter(({ open }) => open.length > 0);

export type { DayView };
export { DAY_FROM, readDays, readPersonDays, waitingDays };
