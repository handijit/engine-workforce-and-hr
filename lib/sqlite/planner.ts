import type { DataContext } from "@handijitcom/data/sqlite";
import {
  covers,
  scheduledShift,
  splitByDay,
  splitOverChanges,
} from "@handijitcom/engine-workforce-and-hr";
import type {
  Assignment,
  DayPlan,
  DayPunches,
  Holiday,
  Punch,
  Schedule,
  Shift,
} from "@handijitcom/engine-workforce-and-hr";

import { readRulePast } from "./rule-past";

type ShiftRow = Shift & { readonly code: string; readonly name: string };
/** What a shift type's change keeps of it, by its columns. */
type ShiftHours = Readonly<
  Record<"starts_at" | "ends_at", string> &
    Record<
      "break_min" | "late_grace_min" | "early_grace_min" | "overtime_after_min",
      number
    >
>;
/** What a pattern's change keeps of it. */
type PatternDays = Readonly<{
  anchor_on: string;
  days_json: readonly { shift_type_id: string | null }[];
}>;
type NamedHoliday = Holiday & { readonly name: string };

/** A person's plan: what each day is, and why. */
type StaffPlan = {
  readonly planOf: (day: string) => DayPlan;
  /** Which day each reading belongs to, a day before a change as it was before it. */
  readonly split: (
    punches: readonly Punch[]
  ) => ReadonlyMap<string, DayPunches>;
  /** Whether the day was set apart from the pattern. */
  readonly isOverridden: (day: string) => boolean;
};

/** The patterns and the shift types as they were on each day, and the holidays. */
type Plans = {
  /** A shift type's letter; undefined when there is none with the id. */
  readonly codeOf: (shiftId: string) => string | undefined;
  readonly holidayOf: (day: string) => NamedHoliday | null;
  readonly of: (staffId: string) => StaffPlan;
};

type OverrideRow = { day: string; shift_type_id: string | null };

/**
 * Reads the working patterns once for a run over many people and days: an override of one day
 * comes before the pattern, and a day no pattern covers has no plan.
 */
const readPlans = ({ db }: Pick<DataContext, "db">): Plans => {
  const past = readRulePast({ db });
  const shifts = new Map(
    (
      db
        .prepare(
          `SELECT id, code, name, starts_at, ends_at, break_min, late_grace_min, early_grace_min,
            overtime_after_min FROM workforce_shift_type`
        )
        .all() as (Pick<ShiftRow, "id" | "code" | "name"> & ShiftHours)[]
    ).map((row) => [row.id, row])
  );
  const schedules = new Map(
    (
      db
        .prepare("SELECT id, anchor_on, days_json FROM workforce_schedule")
        .all() as { id: string; anchor_on: string; days_json: string }[]
    ).map(({ anchor_on, days_json, id }): [string, PatternDays] => [
      id,
      {
        anchor_on,
        days_json: JSON.parse(days_json) as PatternDays["days_json"],
      },
    ])
  );
  const shiftOn = (id: string, day: string): ShiftRow => {
    const row = shifts.get(id) as Pick<ShiftRow, "code" | "name"> & ShiftHours;
    const hours = past.on<ShiftHours>("shift_type", id, row, day);
    return {
      id,
      code: row.code,
      name: row.name,
      startsAt: hours.starts_at,
      endsAt: hours.ends_at,
      breakMin: hours.break_min,
      lateGraceMin: hours.late_grace_min,
      earlyGraceMin: hours.early_grace_min,
      overtimeAfterMin: hours.overtime_after_min,
    };
  };
  const patternOn = (id: string, day: string): Schedule => {
    const pattern = past.on<PatternDays>(
      "schedule",
      id,
      schedules.get(id) as PatternDays,
      day
    );
    return {
      anchorOn: pattern.anchor_on,
      days: pattern.days_json.map(({ shift_type_id }) => shift_type_id),
    };
  };
  const holidays = new Map(
    (
      db
        .prepare(
          "SELECT day, name, kind, half_from AS halfFrom FROM workforce_holiday WHERE deleted_at IS NULL"
        )
        .all() as (NamedHoliday & { day: string })[]
    ).map((holiday) => [holiday.day, holiday])
  );
  const assignments = db.prepare(
    `SELECT schedule_id AS scheduleId, starts_on AS startsOn, ends_on AS endsOn
      FROM workforce_schedule_assignment WHERE staff_id = ? AND deleted_at IS NULL
      ORDER BY starts_on DESC, id DESC`
  );
  const overrides = db.prepare(
    "SELECT day, shift_type_id FROM workforce_day_override WHERE staff_id = ? AND deleted_at IS NULL"
  );
  const planFor = (shiftId: string | null, day: string): DayPlan =>
    shiftId === null
      ? { kind: "off" }
      : { kind: "shift", shift: shiftOn(shiftId, day) };
  return {
    codeOf: (shiftId) => shifts.get(shiftId)?.code,
    holidayOf: (day) => holidays.get(day) ?? null,
    of: (staffId) => {
      const own = assignments.all(staffId) as Assignment[];
      const apart = new Map(
        (overrides.all(staffId) as OverrideRow[]).map((row) => [
          row.day,
          row.shift_type_id,
        ])
      );
      /** A day's plan by the rules of `by`, the day's own unless an earlier one is asked. */
      const planBy = (day: string, by: string): DayPlan => {
        const shiftId = apart.get(day);
        if (shiftId !== undefined) return planFor(shiftId, by);
        const assignment = own.find((each) => covers(each, day));
        return assignment === undefined
          ? { kind: "none" }
          : planFor(
              scheduledShift(patternOn(assignment.scheduleId, by), day),
              by
            );
      };
      const planOf = (day: string): DayPlan => planBy(day, day);
      return {
        isOverridden: (day) => apart.has(day),
        planOf,
        split: (punches) =>
          past.changes.length === 0
            ? splitByDay(punches, planOf)
            : splitOverChanges(punches, planBy, past.changes),
      };
    },
  };
};

export type { Plans, StaffPlan };
export { readPlans };
