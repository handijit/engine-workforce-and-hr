import { createStore, purgeRecord } from "@handijitcom/data/sqlite";
import { ENTRY_CONTROL_TABLES } from "@handijitcom/domain-entry-control/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  dayStart,
  instantOf,
  NOTICE,
  periodDays,
  periodOf,
  shiftPeriod,
  workforceError,
} from "@handijitcom/engine-workforce-and-hr";
import { z } from "zod";

import { day, ids, nothing, period } from "../input";
import { periodText } from "../periods";
import { WORKFORCE_TABLE } from "../schema";
import type { WorkforceWorld } from "../world";
import { STAFF_COLUMNS, STAFF_JOIN } from "./shifts";
import { needStaff } from "./staff";

const noticeRecord = (world: WorkforceWorld): RecordService =>
  tableRecord(world.data, {
    table: WORKFORCE_TABLE.notice,
    joins: STAFF_JOIN,
    select: `${STAFF_COLUMNS}, t.given_on AS given_on, NULLIF(t.note, '') AS note`,
    search: "s.search",
    name: "s.name_sort, t.given_on DESC",
    sorts: { given_on: "t.given_on", staff: "s.name_sort" },
    filters: { staff: "t.staff_id" },
    write: ({ value }) => {
      if ((value("given_on") as string) > world.clock.today())
        throw workforceError(
          "INVALID",
          "Verildiği gün bugünden sonra olamaz.",
          "given_on"
        );
      return {
        staff_id: value("staff"),
        given_on: value("given_on"),
        note: value("note") ?? "",
      };
    },
  });

/** A month whose readings are past their keeping time. */
type OldMonth = {
  readonly period: string;
  readonly title: string;
  readonly passes: number;
  /** Its timesheet is approved: the readings may go. */
  readonly canPurge: boolean;
};

/** The moment a month begins, as the readings say it. */
const startOf = (month: string): string =>
  instantOf(dayStart(periodDays(month).from));

/**
 * How many readings rows of the log are: a reading taken back or given to its card's holder has
 * rows of its own beside it.
 */
const READINGS =
  "count(DISTINCT CASE WHEN reverses_id IS NULL THEN point_id || '|' || presented_code || '|' || passed_at || '|' || direction END)";

/**
 * The months older than the keeping time that still have readings. One goes only when its
 * timesheet is approved, and that of the month before, whose last night ends in it. Bugün asks at
 * every look, so each month is found by its first reading and none of the years is counted.
 */
const oldMonths = ({
  clock,
  data,
  periods,
  setting,
}: WorkforceWorld): readonly Omit<OldMonth, "passes">[] => {
  const end = startOf(
    shiftPeriod(periodOf(clock.today()), -setting("consent.retentionMonths"))
  );
  const closed = new Set(periods.closed());
  const next = data.db.prepare(
    `SELECT substr(date(min(passed_at), '+3 hours'), 1, 7) AS period FROM entrycontrol_pass
      WHERE passed_at >= ? AND passed_at < ?`
  );
  const open = data.db.prepare(
    "SELECT 1 FROM workforce_day WHERE day BETWEEN ? AND ? AND status IN ('present', 'incomplete') LIMIT 1"
  );
  const isDone = (month: string): boolean => {
    const { from, to } = periodDays(month);
    return closed.has(month) || open.get(from, to) === undefined;
  };
  const months: Omit<OldMonth, "passes">[] = [];
  for (let from = ""; ;) {
    const { period: month } = next.get(from, end) as { period: string | null };
    if (month === null) return months;
    months.push({
      period: month,
      title: periodText(month),
      canPurge: isDone(month) && isDone(shiftPeriod(month, -1)),
    });
    from = startOf(shiftPeriod(month, 1));
  }
};

/** The old months with how many readings each has, for the list that offers them. */
const countedMonths = (world: WorkforceWorld): readonly OldMonth[] => {
  const count = world.data.db.prepare(
    `SELECT ${READINGS} AS passes FROM entrycontrol_pass WHERE passed_at >= ? AND passed_at < ?`
  );
  return oldMonths(world).map((month) => ({
    ...month,
    ...(count.get(
      startOf(month.period),
      startOf(shiftPeriod(month.period, 1))
    ) as { passes: number }),
  }));
};

type StatusRow = {
  readonly id: string;
  readonly name: string;
  readonly code: string;
  readonly givenOn: string | null;
};

/** `consent`: who was told, and the readings whose keeping time is over. */
const consentModule = (world: WorkforceWorld): OperationTable => {
  const { bridge, clock, data, hooks, operations, setting, undo } = world;
  const purges = createStore(data, WORKFORCE_TABLE.purge);

  hooks.todayItems.push(() => {
    const months = oldMonths(world).filter(({ canPurge }) => canPurge);
    return months.length === 0
      ? []
      : [
          {
            group: "retention",
            id: "retention",
            record: "",
            title: "Saklama süresi dolan okumalar var",
            text: `${String(months.length)} ayın okumaları imha edilebilir.`,
            tone: "info",
          },
        ];
  });

  return {
    ...bridge(NOTICE, noticeRecord(world)),
    ...operationTable(operations, "consent", {
      /** Everybody who works here and the day they were told, those who were not first. */
      "consent.status": operation({
        input: nothing,
        run: () =>
          data.db
            .prepare(
              `SELECT s.id, s.name, s.code, (SELECT max(n.given_on) FROM workforce_notice n
                  WHERE n.staff_id = s.id AND n.deleted_at IS NULL) AS givenOn
                FROM employee_staff s WHERE s.deleted_at IS NULL AND s.status = 'active'
                ORDER BY givenOn IS NOT NULL, s.name_sort, s.id`
            )
            .all() as StatusRow[],
      }),
      "consent.notice.record": operation({
        input: z.object({
          staff: ids,
          givenOn: day,
          note: z.string().trim().max(300).default(""),
        }),
        undo: "Aydınlatma kaydı yazıldı",
        run: ({ givenOn, note, staff }) => ({
          ids: staff.map((staffId) =>
            world.record(NOTICE.id).save(
              {
                id: null,
                version: null,
                values: {
                  staff: needStaff(world, staffId).id,
                  given_on: givenOn,
                  note,
                },
              },
              null
            )
          ),
        }),
      }),
      "consent.retention.list": operation({
        input: nothing,
        run: () => ({
          months: countedMonths(world),
          purges: purges
            .list({ orderBy: "purged_at DESC, id DESC" })
            .map((row) => ({
              id: row["id"] as string,
              at: row["purged_at"] as string,
              from: row["from_day"] as string,
              to: row["to_day"] as string,
              passes: row["passes"] as number,
            })),
        }),
      }),
      /** Destroys the readings of the chosen months; the approved timesheets stay. */
      "consent.retention.purge": operation({
        input: z.object({
          periods: z.array(period).min(1, "En az bir ay seçin.").max(120),
        }),
        write: true,
        run: ({ periods: asked }) => {
          const ready = new Map(
            oldMonths(world)
              .filter(({ canPurge }) => canPurge)
              .map((month) => [month.period, month])
          );
          if (asked.some((month) => !ready.has(month)))
            throw workforceError(
              "BLOCKED",
              "Seçilen ayların saklama süresi dolmamış ya da puantajı onaylanmamış.",
              "periods"
            );
          const months = [...new Set(asked)].sort();
          const within = "date(passed_at, '+3 hours') BETWEEN ? AND ?";
          const readings = data.db.prepare(
            `SELECT ${READINGS} AS n FROM entrycontrol_pass WHERE ${within}`
          );
          // A row that takes another back points at it, so it goes first.
          const passes = data.db.prepare(
            `SELECT id FROM entrycontrol_pass WHERE ${within} ORDER BY reverses_id IS NULL, id`
          );
          // Months next to each other are one report; a gap is a month that stayed.
          const runs: string[][] = [];
          for (const month of months) {
            const run = runs.at(-1);
            if (run?.at(-1) === shiftPeriod(month, -1)) run.push(month);
            else runs.push([month]);
          }
          const reports = runs.map((run) => {
            const from = periodDays(run[0] as string).from;
            const to = periodDays(run.at(-1) as string).to;
            const { n: count } = readings.get(from, to) as { n: number };
            const rows = passes.all(from, to) as { id: string }[];
            for (const { id: passId } of rows)
              purgeRecord(data, {
                table: ENTRY_CONTROL_TABLES.pass,
                id: passId,
                reason: "Saklama süresi doldu",
              });
            return {
              id: purges.insert({
                purged_at: clock.now(),
                from_day: from,
                to_day: to,
                passes: count,
                retention_months: setting("consent.retentionMonths"),
              })["id"] as string,
              passes: count,
            };
          });
          // Kept as it is written: what the company changes later never reaches it.
          for (const { id: report } of reports)
            world.outputs.render({ output: "purge-report", record: report });
          undo.clear();
          return { reports };
        },
      }),
    }),
  };
};

export { consentModule, oldMonths };
