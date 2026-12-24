import { EngineError } from "@handijitcom/engine-kit";
import { createStore } from "@handijitcom/data/sqlite";
import { writeCsv } from "@handijitcom/data/sheet";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  daysIn,
  periodDays,
  periodOf,
  periodTotals,
  shiftPeriod,
  workforceError,
} from "@handijitcom/engine-workforce-and-hr";
import type {
  PeriodStatus,
  PeriodTotals,
} from "@handijitcom/engine-workforce-and-hr";
import { z } from "zod";

import { readDays, waitingDays } from "../day-view";
import { id, period, reason } from "../input";
import { periodText } from "../periods";
import { WORKFORCE_TABLE } from "../schema";
import { timesheetTable } from "../timesheet-table";
import type { WorkforceWorld } from "../world";

/** One person's row of the timesheet. */
type TimesheetRow = {
  readonly staff: string;
  readonly name: string;
  readonly code: string;
  readonly department: string | null;
  /** The letter of each day of the month; empty before they came and after they left. */
  readonly days: readonly string[];
  readonly totals: PeriodTotals;
};

/** A month's timesheet: as it was approved, or as the days say now. */
type Timesheet = {
  readonly period: string;
  readonly title: string;
  readonly status: PeriodStatus;
  readonly approvalNo: number;
  readonly calculatedAt: string | null;
  readonly approvedAt: string | null;
  /** The month's last day is past: until then it is not approved. */
  readonly isOver: boolean;
  readonly openIssues: number;
  readonly days: readonly string[];
  readonly rows: readonly TimesheetRow[];
  /** The leave types' letters and names. */
  readonly letters: readonly {
    readonly letter: string;
    readonly name: string;
  }[];
};

type PeriodRow = {
  id: string;
  version: number;
  period: string;
  status: PeriodStatus;
  calculated_at: string | null;
  approved_at: string | null;
  approval_no: number;
};

const periodStore = ({ data }: WorkforceWorld) =>
  createStore(data, WORKFORCE_TABLE.period);
const periodRow = (
  world: WorkforceWorld,
  month: string
): PeriodRow | undefined =>
  periodStore(world).list({ where: "period = ?", params: [month] })[0] as
    PeriodRow | undefined;

const isClosed = (status: PeriodStatus): boolean =>
  status === "approved" || status === "locked";

/** The rows as the days say now. */
const liveRows = (
  world: WorkforceWorld,
  month: string
): readonly TimesheetRow[] => {
  const { from, to } = periodDays(month);
  const people = new Map<string, ReturnType<typeof readDays>[number][]>();
  for (const row of readDays(world, "d.day BETWEEN ? AND ?", [from, to])) {
    const own = people.get(row.staff);
    if (own === undefined) people.set(row.staff, [row]);
    else own.push(row);
  }
  const days = daysIn(from, to);
  return [...people.values()].flatMap((own) => {
    if (own.every(({ status }) => status === "not_employed")) return [];
    const { code, department, name, staff } = own[0] as (typeof own)[number];
    const letters = new Map(own.map((row) => [row.day, row.dayCode]));
    return [
      {
        staff,
        name,
        code,
        department,
        days: days.map((day) => letters.get(day) ?? ""),
        totals: periodTotals(
          own.map((row) => ({ ...row, overtimeMin: row.countedOvertimeMin }))
        ),
      },
    ];
  });
};

/** The rows as they were approved, under the names the people have now. */
const approvedRows = (
  { data }: WorkforceWorld,
  { approval_no, id: periodId }: PeriodRow
): readonly TimesheetRow[] =>
  (
    data.db
      .prepare(
        `SELECT l.staff_id AS staff, s.name, s.code, u.name AS department, l.days_json, l.totals_json
          FROM workforce_period_line l JOIN employee_staff s ON s.id = l.staff_id
          LEFT JOIN employee_department u ON u.id = s.department_id
          WHERE l.period_id = ? AND l.approval_no = ? ORDER BY s.name_sort, s.id`
      )
      .all(periodId, approval_no) as (Omit<TimesheetRow, "days" | "totals"> & {
      days_json: string;
      totals_json: string;
    })[]
  ).map(({ days_json, totals_json, ...row }) => ({
    ...row,
    days: JSON.parse(days_json) as string[],
    totals: JSON.parse(totals_json) as PeriodTotals,
  }));

const readTimesheet = (
  world: WorkforceWorld,
  month: string,
  department: string | null = null
): Timesheet => {
  const { clock, data } = world;
  const { from, to } = periodDays(month);
  const row = periodRow(world, month);
  const status = row?.status ?? "open";
  const rows =
    row !== undefined && isClosed(status)
      ? approvedRows(world, row)
      : liveRows(world, month);
  const only =
    department === null
      ? null
      : (
          data.db
            .prepare("SELECT name FROM employee_department WHERE id = ?")
            .get(department) as { name: string } | undefined
        )?.name;
  return {
    period: month,
    title: periodText(month),
    status,
    approvalNo: row?.approval_no ?? 0,
    calculatedAt: row?.calculated_at ?? null,
    approvedAt: isClosed(status) ? (row as PeriodRow).approved_at : null,
    isOver: clock.today() > to,
    openIssues: isClosed(status) ? 0 : waitingDays(world, from, to).length,
    days: daysIn(from, to),
    rows:
      only === null ? rows : rows.filter((each) => each.department === only),
    letters: data.db
      .prepare(
        `SELECT day_code AS letter, name FROM workforce_leave_type
          WHERE deleted_at IS NULL ORDER BY workforce_order(name)`
      )
      .all() as { letter: string; name: string }[],
  };
};

/** `timesheet`: a month worked out, approved, locked, opened again and given away as a file. */
const timesheetModule = (world: WorkforceWorld): OperationTable => {
  const { clock, data, hooks, operations, undo } = world;
  const lines = createStore(data, WORKFORCE_TABLE.period_line);

  const needPeriod = (
    month: string,
    allowed: readonly PeriodStatus[],
    message: string
  ): PeriodRow => {
    const row = periodRow(world, month);
    if (row === undefined || !allowed.includes(row.status))
      throw workforceError("WRONG_STATUS", message, "period");
    return row;
  };

  hooks.todayItems.push((today) => {
    const last = shiftPeriod(periodOf(today), -1);
    const { from, to } = periodDays(last);
    const hasDays =
      data.db
        .prepare(
          "SELECT 1 FROM workforce_day WHERE day BETWEEN ? AND ? AND status <> 'not_employed' LIMIT 1"
        )
        .get(from, to) !== undefined;
    return !hasDays || isClosed(periodRow(world, last)?.status ?? "open")
      ? []
      : [
          {
            group: "period",
            id: `period:${last}`,
            record: last,
            title: `${periodText(last)} puantajı onay bekliyor`,
            text: "Hesaplayıp onaylayın; onaydan sonra ayın günleri değişmez.",
            tone: "info",
          },
        ];
  });

  return operationTable(operations, "timesheet", {
    "timesheet.read": operation({
      input: z.object({ period, department: id.nullable().default(null) }),
      run: ({ department, period: month }) =>
        readTimesheet(world, month, department),
    }),
    "timesheet.calculate": operation({
      input: z.object({ period }),
      undo: "Puantaj hesaplandı",
      run: ({ period: month }) => {
        if (month > periodOf(clock.today()))
          throw workforceError("INVALID", "Bu ay henüz başlamadı.", "period");
        const row = periodRow(world, month);
        const patch = { status: "calculated", calculated_at: clock.now() };
        if (row === undefined)
          periodStore(world).insert({ period: month, ...patch });
        else if (isClosed(row.status))
          throw workforceError(
            "WRONG_STATUS",
            "Onaylı ay yeniden hesaplanmaz; önce kilidi açın.",
            "period"
          );
        else periodStore(world).update(row.id, row.version, patch);
        const { openIssues, rows } = readTimesheet(world, month);
        return { openIssues, staff: rows.length };
      },
    }),
    "timesheet.approve": operation({
      input: z.object({ period }),
      write: true,
      run: ({ period: month }) => {
        const row = needPeriod(
          month,
          ["calculated"],
          "Önce puantajı hesaplayın."
        );
        const sheet = readTimesheet(world, month);
        if (!sheet.isOver)
          throw workforceError(
            "BLOCKED",
            "Ay bitmeden puantaj onaylanmaz.",
            "period"
          );
        if (sheet.openIssues > 0)
          throw new EngineError(
            `${String(sheet.openIssues)} gün düzeltme bekliyor; düzeltin ya da olduğu gibi kabul edin.`,
            "BLOCKED",
            { details: { openIssues: sheet.openIssues } }
          );
        const approvalNo = row.approval_no + 1;
        for (const each of sheet.rows)
          lines.insert({
            period_id: row.id,
            staff_id: each.staff,
            approval_no: approvalNo,
            days_json: each.days,
            totals_json: each.totals,
          });
        periodStore(world).update(row.id, row.version, {
          status: "approved",
          approved_at: clock.now(),
          approval_no: approvalNo,
        });
        // Kept as it is approved: what the company changes later never reaches it.
        world.outputs.render({ output: "timesheet", record: month });
        // A step from before the approval must not change a day of the month behind its back.
        undo.clear();
        return { approvalNo, staff: sheet.rows.length };
      },
    }),
    "timesheet.lock": operation({
      input: z.object({ period }),
      write: true,
      run: ({ period: month }) => {
        const row = needPeriod(
          month,
          ["approved"],
          "Yalnız onaylı ay kilitlenir."
        );
        periodStore(world).update(row.id, row.version, { status: "locked" });
        return {};
      },
    }),
    "timesheet.unlock": operation({
      input: z.object({ period, reason }),
      write: true,
      run: ({ period: month, reason: why }) => {
        const row = needPeriod(
          month,
          ["approved", "locked"],
          "Bu ay zaten açık."
        );
        // Without its readings the month would be worked out as a month of absence.
        const { from, to } = periodDays(month);
        if (
          data.db
            .prepare(
              "SELECT 1 FROM workforce_purge WHERE from_day <= ? AND to_day >= ?"
            )
            .get(to, from) !== undefined
        )
          throw workforceError(
            "BLOCKED",
            "Bu ayın okumaları imha edildi; puantajı yeniden açılamaz."
          );
        periodStore(world).update(row.id, row.version, {
          status: "open",
          unlock_reason: why,
        });
        return {};
      },
    }),
    /** The month as a CSV file's text, for main to write. */
    "timesheet.csv": operation({
      input: z.object({ period }),
      run: ({ period: month }) => {
        const { columns, rows } = timesheetTable(
          readTimesheet(world, month),
          "file"
        );
        return {
          fileName: `puantaj-${month}.csv`,
          bytes: writeCsv(columns, rows),
        };
      },
    }),
  });
};

export type { Timesheet, TimesheetRow };
export { readTimesheet, timesheetModule };
