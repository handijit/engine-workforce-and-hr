import { createStore } from "@handijitcom/data/sqlite";
import {
  allOf,
  operation,
  operationTable,
  searchClause,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  COUNTED_OVERTIME,
  daysIn,
  dayStart,
  instantOf,
  ISSUE_CODES,
  LEAVE,
  limitWarnings,
  minuteOf,
  periodDays,
  periodTotals,
  shiftDay,
  weekStart,
  workforceError,
} from "@handijitcom/engine-workforce-and-hr";
import type {
  LimitWarning,
  WorkedDay,
} from "@handijitcom/engine-workforce-and-hr";
import { z } from "zod";

import { DAY_FROM, readDays, readPersonDays, waitingDays } from "../day-view";
import type { DayView } from "../day-view";
import { createEmployments, worksOn } from "../employment";
import { day, id, period, range, reason } from "../input";
import { readPlans } from "../planner";
import { WORKFORCE_TABLE } from "../schema";
import type { WorkforceWorld } from "../world";
import { knownStaff } from "./staff";

const VIEWS = [
  "all",
  "late",
  "early",
  "absent",
  "inside",
  "came",
  "leave",
] as const;
type View = (typeof VIEWS)[number];

/** Whether a day is in a tab of Giriş çıkış, or a box of Bugün. */
const IN_VIEW: Readonly<Record<View, (row: DayView) => boolean>> = {
  all: ({ state }) => state !== "not_employed",
  late: ({ lateMin }) => lateMin > 0,
  early: ({ earlyMin, state }) => earlyMin > 0 && state !== "inside",
  absent: ({ state }) => state === "absent",
  inside: ({ state }) => state === "inside",
  came: ({ firstIn, lastOut }) => firstIn !== null || lastOut !== null,
  leave: ({ state }) => state === "leave",
};

/** How many people are in each view of a day. */
const countViews = (rows: readonly DayView[]): Readonly<Record<View, number>> =>
  Object.fromEntries(
    VIEWS.map((view) => [view, rows.filter(IN_VIEW[view]).length])
  ) as Record<View, number>;

/** The limits people passed, or are near, in the month and the weeks around a day. */
const limitsOf = (
  { data }: WorkforceWorld,
  on: string,
  staffId: string | null
): readonly (LimitWarning & {
  readonly staff: string;
  readonly name: string;
})[] => {
  const month = periodDays(on.slice(0, 7));
  const from = weekStart(month.from);
  const year = on.slice(0, 4);
  const people = data.db
    .prepare(
      `SELECT d.staff_id AS staff, s.name, coalesce(t.night_consent, 0) AS consent,
          sum(${COUNTED_OVERTIME}) AS overtime
        FROM ${DAY_FROM}
        LEFT JOIN workforce_staff_terms t ON t.staff_id = s.id AND t.deleted_at IS NULL
        WHERE d.day BETWEEN ? AND ? AND (? IS NULL OR d.staff_id = ?)
        GROUP BY d.staff_id ORDER BY s.name_sort, s.id`
    )
    .all(`${year}-01-01`, month.to, staffId, staffId) as {
    staff: string;
    name: string;
    consent: number;
    overtime: number;
  }[];
  const days = data.db.prepare(
    `SELECT day, worked_min AS workedMin, night_min AS nightMin FROM workforce_day
      WHERE staff_id = ? AND day BETWEEN ? AND ? ORDER BY day`
  );
  return people.flatMap(({ consent, name, overtime, staff }) =>
    limitWarnings({
      days: days.all(staff, from, month.to) as WorkedDay[],
      year,
      overtimeMin: overtime,
      hasNightConsent: consent === 1,
    }).map((warning) => ({ ...warning, staff, name }))
  );
};

type ApprovalRow = {
  id: string;
  version: number;
  accepted_issues_json: string[];
  overtime_approved_min: number | null;
  note: string;
};

/** `attendance`: the days worked out, what waits in them, overtime and the legal limits. */
const attendanceModule = (world: WorkforceWorld): OperationTable => {
  const { clock, data, days, hooks, operations, periods } = world;
  const approvals = createStore(data, WORKFORCE_TABLE.day_approval);

  const needDay = (staff: string, on: string): DayView => {
    const [row] = readPersonDays(world, staff, on, on);
    if (row === undefined)
      throw workforceError("NOT_FOUND", "Bu günün kaydı yok.", "day");
    return row;
  };
  const employments = createEmployments(data.db);
  /** The days a person worked here and nothing is known of: a reading can be written to them. */
  const emptyDays = (
    staff: string,
    from: string,
    to: string,
    known: ReadonlySet<string>
  ): readonly string[] => {
    const today = clock.today();
    const stays = employments.of(staff);
    return daysIn(from, to < today ? to : today).filter(
      (each) => !known.has(each) && worksOn(stays, each)
    );
  };
  /** A day from before the readings, as a day with none. */
  const emptyDay = (staff: string, on: string): DayView => {
    const { code, name } = knownStaff(world, staff);
    if (emptyDays(staff, on, on, new Set()).length === 0)
      throw workforceError("NOT_FOUND", "Bu günün kaydı yok.", "day");
    return {
      staff,
      name,
      // Nobody is without a number: one left empty or deleted is given again.
      code: code as string,
      department: null,
      phone: null,
      day: on,
      shift: null,
      plannedStart: null,
      plannedEnd: null,
      firstIn: null,
      lastOut: null,
      workedMin: 0,
      lateMin: 0,
      earlyMin: 0,
      missingMin: 0,
      overtimeMin: 0,
      countedOvertimeMin: 0,
      approvedMin: null,
      nightMin: 0,
      status: "unplanned",
      dayCode: "",
      issues: [],
      accepted: [],
      state: "unknown",
      open: [],
      note: "",
    };
  };
  /** Changes a day's approval, made with its first change. */
  const approve = (
    staff: string,
    on: string,
    patch: Partial<Omit<ApprovalRow, "id" | "version">>
  ): void => {
    periods.requireOpen(on);
    const [kept] = approvals.list({
      where: "staff_id = ? AND day = ?",
      params: [staff, on],
    }) as unknown as ApprovalRow[];
    if (kept === undefined)
      approvals.insert({ staff_id: staff, day: on, ...patch });
    else approvals.update(kept.id, kept.version, patch);
  };

  hooks.todayItems.push(() => {
    const waiting = waitingDays(world);
    return waiting.length === 0
      ? []
      : [
          {
            group: "issues",
            id: "issues",
            record: "",
            title: `${String(waiting.length)} gün düzeltme bekliyor`,
            text: "Tek okuma ve vardiya dışı okumalar düzeltilmeden ay onaylanmaz.",
            tone: "warning",
          },
        ];
  });
  hooks.todayItems.push((today) =>
    limitsOf(world, today, null)
      .filter(
        ({ kind }) => kind === "overtime_near" || kind === "overtime_over"
      )
      .map(({ kind, minutes, name, staff }) => ({
        group: "limit",
        id: `limit:${staff}`,
        record: staff,
        title: `${name}: yıl içinde ${String(Math.floor(minutes / 60))} saat fazla çalışma`,
        text:
          kind === "overtime_over"
            ? "Yıllık 270 saat sınırı aşıldı."
            : "Yıllık 270 saat sınırına yaklaştı.",
        tone: kind === "overtime_over" ? "danger" : "warning",
      }))
  );

  return operationTable(operations, "attendance", {
    "attendance.rebuild": operation({
      input: z.object({
        staff: z.array(id).max(2_000).nullable().default(null),
        ...range,
      }),
      write: true,
      run: ({ from, staff, to }) => days.rebuild(staff, from, to),
    }),
    "attendance.day": operation({
      input: z.object({
        day,
        department: id.nullable().default(null),
        view: z.enum(VIEWS).default("all"),
        search: z.string().max(200).default(""),
      }),
      run: ({ day: on, department, search, view }) => {
        const rows = readDays(
          world,
          `d.day = ? AND (? IS NULL OR s.department_id = ?)
            AND instr(s.search, workforce_fold(?)) > 0`,
          [on, department, department, search]
        );
        return { counts: countViews(rows), rows: rows.filter(IN_VIEW[view]) };
      },
    }),
    /** A person's one day with everything it was worked out from. */
    "attendance.staff-day": operation({
      input: z.object({ staff: id, day }),
      run: ({ day: on, staff }) => {
        const plans = readPlans(data);
        const { isOverridden, split } = plans.of(staff);
        // The day's readings may be of the morning after; a neighbour's are not told here.
        const near = data.db
          .prepare(
            `SELECT id, passed_at FROM entrycontrol_pass WHERE subject_id = ? AND passed_at >= ?
              AND passed_at < ? AND reverses_id IS NULL AND deleted_at IS NULL ORDER BY passed_at`
          )
          .all(
            staff,
            instantOf(dayStart(shiftDay(on, -1))),
            instantOf(dayStart(shiftDay(on, 2)))
          ) as { id: string; passed_at: string }[];
        const own = split(
          near.map(({ id: passId, passed_at }) => ({
            id: passId,
            at: minuteOf(passed_at),
            pointId: "",
            way: null,
          }))
        ).get(on);
        const { rows } = world.record(LEAVE.id).list({
          search: "",
          filters: { staff: [staff], range: { from: on, to: on } },
          sort: { field: "starts_on", direction: "asc" },
          offset: 0,
          limit: 10,
        });
        return {
          row: readPersonDays(world, staff, on, on)[0] ?? emptyDay(staff, on),
          punches: [...(own?.own ?? []), ...(own?.stray ?? [])].map(
            (punch) => punch.id
          ),
          holiday: plans.holidayOf(on)?.name ?? null,
          leaves: rows.map((leave) => ({
            id: leave.id,
            name: leave["type_name"],
          })),
          isOverridden: isOverridden(on),
          isClosed: periods.isClosed(on),
        };
      },
    }),
    "attendance.month": operation({
      input: z.object({ staff: id, period }),
      run: ({ period: month, staff }) => {
        knownStaff(world, staff);
        const { from, to } = periodDays(month);
        const rows = readPersonDays(world, staff, from, to);
        return {
          days: rows,
          totals: periodTotals(
            rows.map((row) => ({ ...row, overtimeMin: row.countedOvertimeMin }))
          ),
          isClosed: periods.isClosed(from),
          empty: emptyDays(
            staff,
            from,
            to,
            new Set(rows.map((row) => row.day))
          ),
        };
      },
    }),
    "attendance.issues": operation({
      input: z.object({
        issue: z.enum(ISSUE_CODES).nullable().default(null),
        search: z.string().max(200).default(""),
        department: id.nullable().default(null),
        from: day.optional(),
        to: day.optional(),
        offset: z.number().int().min(0).default(0),
        limit: z.number().int().min(1).max(500).default(50),
      }),
      run: ({ department, from, issue, limit, offset, search, to }) => {
        const asked = allOf([
          department === null
            ? { sql: "", params: [] }
            : { sql: "t.department_id = ?", params: [department] },
          searchClause("t.search", search),
        ]);
        const people =
          asked.sql === ""
            ? null
            : new Set(
                (
                  data.db
                    .prepare(
                      `SELECT t.id FROM employee_staff t WHERE ${asked.sql}`
                    )
                    .all(...asked.params) as { id: string }[]
                ).map((row) => row.id)
              );
        const waiting = waitingDays(world, from, to).filter(
          ({ staff }) => people === null || people.has(staff)
        );
        const rows = waiting.filter(
          ({ open }) => issue === null || open.includes(issue)
        );
        return {
          counts: Object.fromEntries([
            ["all", waiting.length],
            ...ISSUE_CODES.map((code) => [
              code,
              waiting.filter(({ open }) => open.includes(code)).length,
            ]),
          ]) as Record<string, number>,
          total: rows.length,
          rows: rows.slice(offset, offset + limit),
        };
      },
    }),
    /** Leaves a day as it was worked out; a new issue of the day waits again. */
    "attendance.issues.accept": operation({
      input: z.object({
        staff: id,
        day,
        issues: z.array(z.enum(ISSUE_CODES)).min(1),
        reason,
      }),
      undo: "Gün olduğu gibi kabul edildi",
      run: ({ day: on, issues, reason: why, staff }) => {
        const row = needDay(staff, on);
        if (issues.some((issue) => !row.issues.includes(issue)))
          throw workforceError(
            "CONFLICT",
            "Gün bu arada değişti; yeniden bakın."
          );
        approve(staff, on, {
          accepted_issues_json: [...new Set([...row.accepted, ...issues])],
          note: why,
        });
        return {};
      },
    }),
    "attendance.overtime": operation({
      input: z.object({ period, department: id.nullable().default(null) }),
      run: ({ department, period: month }) => {
        const { from, to } = periodDays(month);
        return readDays(
          world,
          `d.day BETWEEN ? AND ? AND d.overtime_min > 0
            AND (? IS NULL OR s.department_id = ?)`,
          [from, to, department, department],
          "d.day DESC, s.name_sort, s.id"
        );
      },
    }),
    "attendance.overtime.approve": operation({
      input: z.object({
        staff: id,
        day,
        /** Null takes the decision back. */
        minutes: z.number().int().min(0).nullable(),
        note: z.string().trim().max(500).default(""),
      }),
      undo: "Fazla çalışma onaylandı",
      run: ({ day: on, minutes, note, staff }) => {
        const row = needDay(staff, on);
        if (minutes !== null && minutes > row.overtimeMin)
          throw workforceError(
            "INVALID",
            `O gün ${String(row.overtimeMin)} dakika fazla çalışma var; daha fazlası yazılamaz.`,
            "minutes"
          );
        approve(staff, on, {
          overtime_approved_min: minutes,
          ...(note === "" ? {} : { note }),
        });
        return {};
      },
    }),
    "attendance.limits": operation({
      input: z.object({ day, staff: id.nullable().default(null) }),
      run: ({ day: on, staff }) => limitsOf(world, on, staff),
    }),
  });
};

export { attendanceModule, countViews, limitsOf };
