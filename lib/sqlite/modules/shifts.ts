import { createStore } from "@handijitcom/data/sqlite";
import { uniqueKey } from "@handijitcom/data";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  ASSIGNMENT,
  DAY_OVERRIDE,
  daysIn,
  HOLIDAY,
  periodDays,
  READY_SHIFTS,
  SCHEDULE,
  SHIFT_TYPE,
  shiftDay,
  weekStart,
  workforceError,
} from "@handijitcom/engine-workforce-and-hr";
import { z } from "zod";

import { EMPLOYMENTS } from "../employment";
import { listMissingHolidayYears, suggestHolidays } from "../holidays";
import { day, id, ids, nothing, period } from "../input";
import { recountLeaves } from "../leave-days";
import { readPlans } from "../planner";
import { keepRulePast, validFrom } from "../rule-past";
import { WORKFORCE_TABLE } from "../schema";
import type { WorkforceWorld } from "../world";

type Named = { readonly id: string; readonly name: string };
type AssignmentRow = {
  id: string;
  version: number;
  starts_on: string;
  ends_on: string | null;
};

/** The pattern a person follows on a day. */
const currentSchedule = (
  { data }: WorkforceWorld,
  staffId: string,
  on: string
): Named | undefined =>
  data.db
    .prepare(
      `SELECT s.id, s.name FROM workforce_schedule_assignment a
        JOIN workforce_schedule s ON s.id = a.schedule_id
        WHERE a.staff_id = ? AND a.starts_on <= ? AND (a.ends_on IS NULL OR a.ends_on >= ?)
          AND a.deleted_at IS NULL LIMIT 1`
    )
    .get(staffId, on, on) as Named | undefined;

type AssignInput = {
  readonly staffId: string;
  readonly scheduleId: string;
  readonly startsOn: string;
  readonly endsOn: string | null;
  /** The row being changed: it does not stand in its own way. */
  readonly except?: string;
};

/**
 * Refuses a range that meets another pattern of the person. The open one that began earlier is
 * closed the day before instead: a new pattern takes over from its first day.
 */
const makeRoom = (
  { data }: WorkforceWorld,
  { endsOn, except = "", staffId, startsOn }: Omit<AssignInput, "scheduleId">
): void => {
  const store = createStore(data, WORKFORCE_TABLE.schedule_assignment);
  const met = store.list({
    where:
      "staff_id = ? AND id <> ? AND (ends_on IS NULL OR ends_on >= ?) AND (? IS NULL OR starts_on <= ?)",
    params: [staffId, except, startsOn, endsOn, endsOn],
  }) as unknown as AssignmentRow[];
  for (const row of met) {
    if (row.ends_on !== null || row.starts_on >= startsOn)
      throw workforceError(
        "CONFLICT",
        "Bu tarihlerde personelin başka bir çalışma düzeni var.",
        "starts_on"
      );
    store.update(row.id, row.version, { ends_on: shiftDay(startsOn, -1) });
  }
};

/** Puts a person in a pattern from a day on. */
const assignSchedule = (world: WorkforceWorld, input: AssignInput): string => {
  const { endsOn, scheduleId, staffId, startsOn } = input;
  world.periods.requireOpen(startsOn, endsOn);
  makeRoom(world, input);
  const row = createStore(
    world.data,
    WORKFORCE_TABLE.schedule_assignment
  ).insert({
    staff_id: staffId,
    schedule_id: scheduleId,
    starts_on: startsOn,
    ends_on: endsOn,
  });
  recountLeaves(world, startsOn, endsOn, staffId);
  return row["id"] as string;
};

const requireFreeCode = (
  { data }: WorkforceWorld,
  table: "shift_type" | "leave_type",
  code: string,
  except: string | undefined
): string => {
  const key = uniqueKey(code);
  if (
    data.db
      .prepare(
        `SELECT 1 FROM workforce_${table} WHERE code_key = ? AND id <> ? AND deleted_at IS NULL`
      )
      .get(key, except ?? "") !== undefined
  )
    throw workforceError("CONFLICT", "Bu kod kullanılıyor.", "code");
  return key;
};

/** What a day is worked out by of a shift type. */
const SHIFT_RULES = [
  "starts_at",
  "ends_at",
  "break_min",
  "late_grace_min",
  "early_grace_min",
  "overtime_after_min",
] as const;
const pick = (
  fields: readonly string[],
  value: (field: string) => unknown
): Record<string, unknown> =>
  Object.fromEntries(fields.map((field) => [field, value(field)]));

const shiftTypeRecord = (world: WorkforceWorld): RecordService =>
  tableRecord(world.data, {
    table: WORKFORCE_TABLE.shift_type,
    select: `t.code AS code, t.name AS name, t.starts_at AS starts_at, t.ends_at AS ends_at,
      t.break_min AS break_min, t.late_grace_min AS late_grace_min,
      t.early_grace_min AS early_grace_min, t.overtime_after_min AS overtime_after_min,
      t.active AS active`,
    booleans: ["active"],
    read: () => ({ valid_from: world.clock.today() }),
    search: "workforce_fold(t.code || ' ' || t.name)",
    name: "t.starts_at, workforce_order(t.name)",
    sorts: { code: "t.code_key", name: "workforce_order(t.name)" },
    filters: { active: "t.active" },
    saved: (shiftId, { previous, value }) => {
      if (previous !== null)
        keepRulePast(world.data, {
          kind: "shift_type",
          subject: shiftId,
          before: pick(SHIFT_RULES, (field) => previous[field]),
          after: pick(SHIFT_RULES, value),
          from: validFrom(world.clock, value("valid_from"), "valid_from"),
        });
    },
    write: ({ previous, value }) => ({
      code: value("code"),
      code_key: requireFreeCode(
        world,
        "shift_type",
        value("code") as string,
        previous?.id
      ),
      name: value("name"),
      starts_at: value("starts_at"),
      ends_at: value("ends_at"),
      break_min: value("break_min"),
      late_grace_min: value("late_grace_min"),
      early_grace_min: value("early_grace_min"),
      overtime_after_min: value("overtime_after_min"),
      active: value("active"),
    }),
    canRemove: ({ id: shiftId }) => {
      const isUsed = world.data.db
        .prepare(
          `SELECT 1 FROM workforce_schedule WHERE deleted_at IS NULL AND instr(days_json, ?) > 0
            UNION ALL SELECT 1 FROM workforce_day_override WHERE shift_type_id = ? AND deleted_at IS NULL`
        )
        .get(shiftId, shiftId);
      if (isUsed !== undefined)
        throw workforceError(
          "BLOCKED",
          "Bir düzende kullanılan vardiya silinmez; “Kullanımda” işaretini kaldırın."
        );
    },
  });

type PatternDay = { readonly shift: string | null };
/** A pattern as its row and its past keep it. */
const patternOf = (value: (field: string) => unknown) => ({
  anchor_on: value("anchor_on"),
  days_json: (value("days") as readonly PatternDay[]).map(
    ({ shift }, offset) => ({ offset, shift_type_id: shift })
  ),
});

const scheduleRecord = (world: WorkforceWorld): RecordService =>
  tableRecord(world.data, {
    table: WORKFORCE_TABLE.schedule,
    select: `t.name AS name, t.cycle_days AS cycle_days, t.anchor_on AS anchor_on, t.days_json,
      (SELECT count(DISTINCT a.staff_id) FROM workforce_schedule_assignment a
        WHERE a.schedule_id = t.id AND a.deleted_at IS NULL
          AND (a.ends_on IS NULL OR a.ends_on >= date('now', '+3 hours'))) AS staff_count`,
    search: "workforce_fold(t.name)",
    name: "workforce_order(t.name)",
    read: ({ days_json }) => ({
      days: (
        JSON.parse(days_json as string) as { shift_type_id: string | null }[]
      ).map(({ shift_type_id }) => ({ shift: shift_type_id })),
      valid_from: world.clock.today(),
    }),
    saved: (scheduleId, { previous, value }) => {
      if (previous === null) return;
      const from = validFrom(world.clock, value("valid_from"), "valid_from");
      keepRulePast(world.data, {
        kind: "schedule",
        subject: scheduleId,
        before: patternOf((field) => previous[field]),
        after: patternOf(value),
        from,
      });
      recountLeaves(world, from, null);
    },
    write: ({ value }) => {
      const days = value("days") as readonly PatternDay[];
      const { codeOf } = readPlans(world.data);
      if (
        days.some(({ shift }) => shift !== null && codeOf(shift) === undefined)
      )
        throw workforceError("INVALID", "Vardiya türü bulunamadı.", "days");
      return {
        name: value("name"),
        cycle_days: value("cycle_days"),
        ...patternOf(value),
      };
    },
    canRemove: ({ id: scheduleId }) => {
      if (
        world.data.db
          .prepare(
            "SELECT 1 FROM workforce_schedule_assignment WHERE schedule_id = ? AND deleted_at IS NULL"
          )
          .get(scheduleId) !== undefined
      )
        throw workforceError(
          "BLOCKED",
          "Personeli olan düzen silinmez; önce personeli başka düzene alın."
        );
    },
  });

const STAFF_JOIN = "JOIN employee_staff s ON s.id = t.staff_id";
const STAFF_COLUMNS =
  "t.staff_id AS staff, s.name AS staff_name, s.code AS staff_code";

const assignmentRecord = (world: WorkforceWorld): RecordService =>
  tableRecord(world.data, {
    table: WORKFORCE_TABLE.schedule_assignment,
    joins: `${STAFF_JOIN} JOIN workforce_schedule c ON c.id = t.schedule_id`,
    select: `${STAFF_COLUMNS}, t.schedule_id AS schedule, c.name AS schedule_name,
      t.starts_on AS starts_on, t.ends_on AS ends_on`,
    search: "s.search",
    name: "s.name_sort, t.starts_on DESC",
    sorts: { starts_on: "t.starts_on" },
    filters: { staff: "t.staff_id", schedule: "t.schedule_id" },
    write: ({ previous, value }) => {
      const staffId = value("staff") as string;
      const startsOn = value("starts_on") as string;
      const endsOn = value("ends_on") as string | null;
      if (previous === null) world.periods.requireOpen(startsOn, endsOn);
      else {
        // What changes: from the earlier start on, or from the earlier end when only it moved.
        const isSame =
          previous["staff"] === staffId &&
          previous["schedule"] === value("schedule") &&
          previous["starts_on"] === startsOn;
        const from = isSame
          ? shiftDay(
              [endsOn, previous["ends_on"]]
                .map((end) => (end as string | null) ?? "2999-12-30")
                .sort()[0] as string,
              1
            )
          : ([startsOn, previous["starts_on"] as string].sort()[0] as string);
        world.periods.requireOpen(from, null);
      }
      makeRoom(world, {
        staffId,
        startsOn,
        endsOn,
        ...(previous === null ? {} : { except: previous.id }),
      });
      return {
        staff_id: staffId,
        schedule_id: value("schedule"),
        starts_on: startsOn,
        ends_on: endsOn,
      };
    },
    saved: (_id, { previous, value }) => {
      for (const row of [previous, { staff: value("staff") }])
        if (row !== null)
          recountLeaves(world, "0000", null, row["staff"] as string);
    },
    canRemove: ({ ends_on, starts_on }) => {
      world.periods.requireOpen(starts_on as string, ends_on as string | null);
    },
    removed: ({ staff }) => {
      recountLeaves(world, "0000", null, staff as string);
    },
  });

/** Writes one person's one day apart from the pattern; a day set before is changed. */
const setDay = (
  world: WorkforceWorld,
  staffId: string,
  on: string,
  shiftTypeId: string | null,
  reason: string
): void => {
  const { data, periods } = world;
  periods.requireOpen(on);
  const store = createStore(data, WORKFORCE_TABLE.day_override);
  const [kept] = store.list({
    where: "staff_id = ? AND day = ?",
    params: [staffId, on],
  }) as unknown as { id: string; version: number }[];
  const row = {
    staff_id: staffId,
    day: on,
    shift_type_id: shiftTypeId,
    reason,
  };
  if (kept === undefined) store.insert(row);
  else store.update(kept.id, kept.version, row);
  recountLeaves(world, on, on, staffId);
};

const recountOverride = (
  world: WorkforceWorld,
  row: Readonly<Record<string, unknown>>
): void => {
  recountLeaves(
    world,
    row["day"] as string,
    row["day"] as string,
    row["staff"] as string
  );
};

const overrideRecord = (world: WorkforceWorld): RecordService =>
  tableRecord(world.data, {
    table: WORKFORCE_TABLE.day_override,
    joins: `${STAFF_JOIN} LEFT JOIN workforce_shift_type v ON v.id = t.shift_type_id`,
    select: `${STAFF_COLUMNS}, t.day AS day, t.shift_type_id AS shift_type,
      v.name AS shift_type_name, NULLIF(t.reason, '') AS reason`,
    search: "s.search",
    name: "t.day, s.name_sort",
    filters: { staff: "t.staff_id" },
    write: ({ previous, value }) => {
      const on = value("day") as string;
      world.periods.requireOpen(on);
      if (previous !== null)
        world.periods.requireOpen(previous["day"] as string);
      if (
        world.data.db
          .prepare(
            "SELECT 1 FROM workforce_day_override WHERE staff_id = ? AND day = ? AND id <> ? AND deleted_at IS NULL"
          )
          .get(value("staff") as string, on, previous?.id ?? "") !== undefined
      )
        throw workforceError(
          "CONFLICT",
          "Bu personelin o gün için bir değişikliği var.",
          "day"
        );
      return {
        staff_id: value("staff"),
        day: on,
        shift_type_id: value("shift_type"),
        reason: value("reason") ?? "",
      };
    },
    saved: (_id, { previous, value }) => {
      for (const row of [
        previous,
        { staff: value("staff"), day: value("day") },
      ])
        if (row !== null) recountOverride(world, row);
    },
    canRemove: (row) => {
      world.periods.requireOpen(row["day"] as string);
    },
    removed: (row) => {
      recountOverride(world, row);
    },
  });

const holidayRecord = (world: WorkforceWorld): RecordService =>
  tableRecord(world.data, {
    table: WORKFORCE_TABLE.holiday,
    select: `t.day AS day, t.name AS name, t.kind AS kind, t.half_from AS half_from,
      t.source AS source`,
    search: "workforce_fold(t.name)",
    name: "t.day",
    filters: {
      day: (value) => {
        const { from, to } = value as {
          from?: string | null;
          to?: string | null;
        };
        return {
          sql: "t.day BETWEEN ? AND ?",
          params: [from ?? "0000", to ?? "9999"],
        };
      },
    },
    write: ({ previous, value }) => {
      const on = value("day") as string;
      world.periods.requireOpen(on);
      if (previous !== null)
        world.periods.requireOpen(previous["day"] as string);
      if (
        world.data.db
          .prepare(
            "SELECT 1 FROM workforce_holiday WHERE day = ? AND id <> ? AND deleted_at IS NULL"
          )
          .get(on, previous?.id ?? "") !== undefined
      )
        throw workforceError("CONFLICT", "Bu gün zaten tatil.", "day");
      const isHalf = value("kind") === "half_day";
      return {
        day: on,
        name: value("name"),
        kind: value("kind"),
        half_from: isHalf ? value("half_from") : null,
        source: previous?.["source"] ?? "user",
      };
    },
    saved: (_id, { previous, value }) => {
      for (const on of [previous?.["day"], value("day")])
        if (typeof on === "string") recountLeaves(world, on, on);
    },
    canRemove: (row) => {
      world.periods.requireOpen(row["day"] as string);
    },
    removed: (row) => {
      recountLeaves(world, row["day"] as string, row["day"] as string);
    },
  });

/** `shifts`: the shift types, the patterns, who follows which, single days and holidays. */
const shiftsModule = (world: WorkforceWorld): OperationTable => {
  const { bridge, clock, data, operations, periods } = world;
  const holidays = createStore(data, WORKFORCE_TABLE.holiday);

  // A new file starts with this year's holidays (`shifts.setup`); the user adds the rest: those of
  // a leave that is written already, and in December those of the year to come.
  world.hooks.todayItems.push((today) => {
    const hasStaff =
      data.db
        .prepare(
          "SELECT 1 FROM employee_staff WHERE deleted_at IS NULL LIMIT 1"
        )
        .get() !== undefined;
    if (!hasStaff) return [];
    const { last } = data.db
      .prepare(
        "SELECT max(ends_on) AS last FROM workforce_leave WHERE unit = 'day' AND deleted_at IS NULL"
      )
      .get() as { last: string | null };
    const ahead = shiftDay(today, 31);
    return listMissingHolidayYears(
      world,
      today,
      last !== null && last > ahead ? last : ahead
    ).map((year) => ({
      group: "holidays",
      id: `holidays:${String(year)}`,
      record: String(year),
      title: `${String(year)} resmî tatilleri eklenmedi`,
      text: "Eklenmeden tatil günleri iş günü sayılır; izinler ve puantaj yanlış çıkar.",
      tone: "warning",
    }));
  });

  /** Writes a year's official days the file does not have yet, those `isChosen` picks. */
  const addHolidays = (
    year: number,
    isChosen: (on: string) => boolean = () => true
  ): number => {
    const chosen = suggestHolidays(world, year).filter(
      ({ day: on, isKept }) => !isKept && isChosen(on)
    );
    for (const { day: on, halfFrom, kind, name } of chosen) {
      periods.requireOpen(on);
      holidays.insert({
        day: on,
        name,
        kind,
        half_from: halfFrom,
        source: "tr_codes",
      });
    }
    return chosen.length;
  };

  return {
    ...bridge(SHIFT_TYPE, shiftTypeRecord(world)),
    ...bridge(SCHEDULE, scheduleRecord(world)),
    ...bridge(ASSIGNMENT, assignmentRecord(world)),
    ...bridge(DAY_OVERRIDE, overrideRecord(world)),
    ...bridge(HOLIDAY, holidayRecord(world)),
    ...operationTable(operations, "shifts", {
      /** The ready shift types and a five-day week, in a file that has none; once. */
      "shifts.setup": operation({
        input: nothing,
        write: true,
        run: () => {
          const types = createStore(data, WORKFORCE_TABLE.shift_type);
          if (types.list().length > 0) return { added: 0 };
          const [morning] = READY_SHIFTS.map(
            (shift) =>
              types.insert({ ...shift, code_key: uniqueKey(shift.code) })[
                "id"
              ] as string
          );
          createStore(data, WORKFORCE_TABLE.schedule).insert({
            name: "Hafta içi sabah",
            cycle_days: 7,
            anchor_on: weekStart(clock.today()),
            days_json: Array.from({ length: 7 }, (_, offset) => ({
              offset,
              shift_type_id: offset < 5 ? morning : null,
            })),
          });
          // This year's holidays, and in December those of the year to come.
          const today = clock.today();
          for (const year of listMissingHolidayYears(
            world,
            today,
            shiftDay(today, 31)
          ))
            addHolidays(year);
          return { added: READY_SHIFTS.length };
        },
      }),
      "shifts.assign": operation({
        input: z.object({
          staff: ids,
          schedule: id,
          startsOn: day,
          endsOn: day.nullable().default(null),
        }),
        undo: "Çalışma düzeni verildi",
        run: ({ endsOn, schedule, staff, startsOn }) => {
          if (endsOn !== null && endsOn < startsOn)
            throw workforceError(
              "INVALID",
              "Bitiş başlangıçtan önce olamaz.",
              "endsOn"
            );
          for (const staffId of staff)
            assignSchedule(world, {
              staffId,
              scheduleId: schedule,
              startsOn,
              endsOn,
            });
          return { count: staff.length };
        },
      }),
      "shifts.override": operation({
        input: z
          .object({
            staff: ids,
            from: day,
            to: day,
            shiftType: id.nullable(),
            reason: z.string().trim().max(300).default(""),
          })
          .refine(({ from, to }) => from <= to && to <= shiftDay(from, 62), {
            path: ["to"],
            message: "En çok iki aylık bir aralık seçin.",
          }),
        undo: "Tek gün değişikliği yazıldı",
        run: ({ from, reason, shiftType, staff, to }) => {
          const days = daysIn(from, to);
          for (const staffId of staff)
            for (const on of days)
              setDay(world, staffId, on, shiftType, reason);
          return { count: staff.length * days.length };
        },
      }),
      "shifts.plan": operation({
        input: z.object({
          period,
          staff: id.optional(),
          department: id.nullable().default(null),
        }),
        run: ({ department, period: month, staff = null }) => {
          const { from, to } = periodDays(month);
          const days = daysIn(from, to);
          const plans = readPlans(data);
          const people = data.db
            .prepare(
              `SELECT id, name, code FROM employee_staff
                WHERE deleted_at IS NULL AND (? IS NULL OR id = ?)
                  AND (? IS NULL OR department_id = ?)
                  AND id IN (SELECT staff_id FROM (${EMPLOYMENTS})
                    WHERE hired_on <= ? AND (left_on IS NULL OR left_on >= ?))
                ORDER BY name_sort, id`
            )
            .all(staff, staff, department, department, to, from) as {
            id: string;
            name: string;
            code: string;
          }[];
          const leaves = data.db.prepare(
            `SELECT l.starts_on, l.ends_on, y.day_code FROM workforce_leave l
              JOIN workforce_leave_type y ON y.id = l.leave_type_id
              WHERE l.staff_id = ? AND l.unit = 'day' AND l.deleted_at IS NULL
                AND l.ends_on >= ? AND l.starts_on <= ?`
          );
          return {
            days: days.map((each) => ({
              day: each,
              holiday: plans.holidayOf(each)?.name ?? null,
            })),
            staff: people.map(({ code, id: staffId, name }) => {
              const own = plans.of(staffId);
              const away = leaves.all(staffId, from, to) as {
                starts_on: string;
                ends_on: string;
                day_code: string;
              }[];
              return {
                id: staffId,
                name,
                code,
                days: days.map((each) => {
                  const plan = own.planOf(each);
                  return {
                    kind: plan.kind,
                    shift: plan.kind === "shift" ? plan.shift.id : null,
                    shiftCode:
                      plan.kind === "shift" ? plans.codeOf(plan.shift.id) : "",
                    isOverridden: own.isOverridden(each),
                    leave:
                      away.find(
                        ({ ends_on, starts_on }) =>
                          starts_on <= each && each <= ends_on
                      )?.day_code ?? null,
                  };
                }),
              };
            }),
          };
        },
      }),
      "shifts.holidays.suggest": operation({
        input: z.object({ year: z.number().int() }),
        run: ({ year }) => suggestHolidays(world, year),
      }),
      "shifts.holidays.accept": operation({
        input: z.object({
          year: z.number().int(),
          days: z.array(day).min(1, "En az bir gün seçin.").max(100),
        }),
        undo: "Resmî tatiller eklendi",
        run: ({ days, year }) => {
          const count = addHolidays(year, (on) => days.includes(on));
          recountLeaves(
            world,
            `${String(year)}-01-01`,
            `${String(year)}-12-31`
          );
          return { count };
        },
      }),
    }),
  };
};

export {
  assignSchedule,
  currentSchedule,
  requireFreeCode,
  shiftsModule,
  STAFF_COLUMNS,
  STAFF_JOIN,
};
