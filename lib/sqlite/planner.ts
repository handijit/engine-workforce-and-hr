import type { DataContext } from "@handijitcom/data/sqlite";
import { covers, scheduledShift } from "@handijitcom/engine-workforce-and-hr";
import type {
  Assignment,
  DayPlan,
  Holiday,
  Schedule,
  Shift,
} from "@handijitcom/engine-workforce-and-hr";

type ShiftRow = Shift & { readonly code: string; readonly name: string };
type NamedHoliday = Holiday & { readonly name: string };

/** A person's plan: what each day is, and why. */
type StaffPlan = {
  readonly planOf: (day: string) => DayPlan;
  /** Whether the day was set apart from the pattern. */
  readonly isOverridden: (day: string) => boolean;
};

/** The patterns, the shift types and the holidays as they are now. */
type Plans = {
  readonly shifts: ReadonlyMap<string, ShiftRow>;
  readonly holidayOf: (day: string) => NamedHoliday | null;
  readonly of: (staffId: string) => StaffPlan;
};

type OverrideRow = { day: string; shift_type_id: string | null };

/**
 * Reads the working patterns once for a run over many people and days: an override of one day
 * comes before the pattern, and a day no pattern covers has no plan.
 */
const readPlans = ({ db }: DataContext): Plans => {
  const shifts = new Map(
    (
      db
        .prepare(
          `SELECT id, code, name, starts_at AS startsAt, ends_at AS endsAt, break_min AS breakMin,
            late_grace_min AS lateGraceMin, early_grace_min AS earlyGraceMin,
            overtime_after_min AS overtimeAfterMin FROM workforce_shift_type`
        )
        .all() as ShiftRow[]
    ).map((shift) => [shift.id, shift])
  );
  const schedules = new Map(
    (
      db
        .prepare("SELECT id, anchor_on, days_json FROM workforce_schedule")
        .all() as { id: string; anchor_on: string; days_json: string }[]
    ).map(({ anchor_on, days_json, id }): [string, Schedule] => [
      id,
      {
        anchorOn: anchor_on,
        days: (JSON.parse(days_json) as { shift_type_id: string | null }[]).map(
          ({ shift_type_id }) => shift_type_id
        ),
      },
    ])
  );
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
  const planFor = (shiftId: string | null): DayPlan =>
    shiftId === null
      ? { kind: "off" }
      : { kind: "shift", shift: shifts.get(shiftId) as ShiftRow };
  return {
    shifts,
    holidayOf: (day) => holidays.get(day) ?? null,
    of: (staffId) => {
      const own = assignments.all(staffId) as Assignment[];
      const apart = new Map(
        (overrides.all(staffId) as OverrideRow[]).map((row) => [
          row.day,
          row.shift_type_id,
        ])
      );
      return {
        isOverridden: (day) => apart.has(day),
        planOf: (day) => {
          const shiftId = apart.get(day);
          if (shiftId !== undefined) return planFor(shiftId);
          const assignment = own.find((each) => covers(each, day));
          return assignment === undefined
            ? { kind: "none" }
            : planFor(
                scheduledShift(
                  schedules.get(assignment.scheduleId) as Schedule,
                  day
                )
              );
        },
      };
    },
  };
};

export type { Plans, StaffPlan };
export { readPlans };
