import { createStore } from "@handijitcom/data/sqlite";
import { uniqueKey } from "@handijitcom/data";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  allOf,
  operation,
  operationTable,
  readPage,
  searchClause,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  BALANCE_COLUMNS,
  countLeaveDays,
  dayText,
  dueRights,
  ENTITLEMENT,
  LEAVE,
  LEAVE_ENTITY,
  LEAVE_TYPE,
  nextRight,
  READY_LEAVE_TYPES,
  shiftDay,
  timeMinutes,
  workforceError,
  yearsBetween,
} from "@handijitcom/engine-workforce-and-hr";
import type { Right } from "@handijitcom/engine-workforce-and-hr";
import { z } from "zod";

import { listMissingHolidayYears } from "../holidays";
import { day, id, nothing, time } from "../input";
import { readPlans } from "../planner";
import { WORKFORCE_TABLE } from "../schema";
import type { WorkforceWorld } from "../world";
import { requireFreeCode, STAFF_COLUMNS, STAFF_JOIN } from "./shifts";

const leaveTypeRecord = (world: WorkforceWorld): RecordService =>
  tableRecord(world.data, {
    table: WORKFORCE_TABLE.leave_type,
    select: `t.code AS code, t.name AS name, t.day_code AS day_code, t.paid AS paid,
      t.annual AS annual, t.needs_document AS needs_document, t.active AS active`,
    booleans: ["paid", "annual", "needs_document", "active"],
    search: "workforce_fold(t.code || ' ' || t.name)",
    name: "workforce_order(t.name)",
    sorts: { code: "t.code_key" },
    filters: { active: "t.active" },
    write: ({ previous, value }) => {
      const letter = (value("day_code") as string).toLocaleUpperCase("tr");
      if (
        world.data.db
          .prepare(
            "SELECT 1 FROM workforce_leave_type WHERE day_code = ? AND id <> ? AND deleted_at IS NULL"
          )
          .get(letter, previous?.id ?? "") !== undefined
      )
        throw workforceError(
          "CONFLICT",
          "Bu puantaj kodu başka bir izin türünde.",
          "day_code"
        );
      return {
        code: value("code"),
        code_key: requireFreeCode(
          world,
          "leave_type",
          value("code") as string,
          previous?.id
        ),
        name: value("name"),
        day_code: letter,
        paid: value("paid"),
        annual: value("annual") === true,
        needs_document: value("needs_document") === true,
        active: value("active"),
      };
    },
    canRemove: ({ id: typeId }) => {
      if (
        world.data.db
          .prepare(
            "SELECT 1 FROM workforce_leave WHERE leave_type_id = ? AND deleted_at IS NULL"
          )
          .get(typeId) !== undefined
      )
        throw workforceError(
          "BLOCKED",
          "İzin yazılmış tür silinmez; “Kullanımda” işaretini kaldırın."
        );
    },
  });

/** What a leave would be: the form asks before it is saved. */
type LeaveAsk = {
  readonly staff: string;
  readonly from: string;
  readonly to: string;
  readonly unit: "day" | "hour";
  readonly fromTime: string | null;
  readonly toTime: string | null;
  readonly except?: string | undefined;
};

/** The leave of the person that stands in the way, said in a sentence; null when none does. */
const overlapOf = (
  { data }: WorkforceWorld,
  { except = "", from, fromTime, staff, to, toTime, unit }: LeaveAsk
): string | null => {
  const met = (
    data.db
      .prepare(
        `SELECT l.starts_on, l.ends_on, l.unit, l.from_time, l.to_time, y.name
          FROM workforce_leave l JOIN workforce_leave_type y ON y.id = l.leave_type_id
          WHERE l.staff_id = ? AND l.id <> ? AND l.ends_on >= ? AND l.starts_on <= ?
            AND l.deleted_at IS NULL ORDER BY l.starts_on`
      )
      .all(staff, except, from, to) as {
      starts_on: string;
      ends_on: string;
      unit: string;
      from_time: string;
      to_time: string;
      name: string;
    }[]
  ).find(
    (leave) =>
      unit === "day" ||
      leave.unit === "day" ||
      ((fromTime as string) < leave.to_time &&
        (toTime as string) > leave.from_time)
  );
  if (met === undefined) return null;
  const range =
    met.starts_on === met.ends_on
      ? dayText(met.starts_on)
      : `${dayText(met.starts_on)} – ${dayText(met.ends_on)}`;
  return `Bu tarihlerde bir izni var: ${met.name}, ${range}.`;
};

const workDays = ({ data }: WorkforceWorld, ask: LeaveAsk): number => {
  if (ask.unit === "hour") return 0;
  const plans = readPlans(data);
  return countLeaveDays(ask.from, ask.to, {
    planOf: plans.of(ask.staff).planOf,
    holidayOf: plans.holidayOf,
  });
};

const hourMinutes = (from: string, to: string): number =>
  (timeMinutes(to) - timeMinutes(from) + 1440) % 1440;

const leaveRecord = (world: WorkforceWorld): RecordService =>
  tableRecord(world.data, {
    table: WORKFORCE_TABLE.leave,
    joins: `${STAFF_JOIN} JOIN workforce_leave_type y ON y.id = t.leave_type_id
      LEFT JOIN employee_department u ON u.id = s.department_id`,
    select: `${STAFF_COLUMNS}, u.name AS department_name, t.leave_type_id AS type, y.name AS type_name,
      y.day_code AS day_code, t.starts_on AS starts_on, t.ends_on AS ends_on, t.unit AS unit,
      t.from_time AS from_time, t.to_time AS to_time, t.work_days AS work_days,
      t.minutes AS minutes, NULLIF(t.note, '') AS note,
      y.needs_document = 1 AND NOT EXISTS (SELECT 1 FROM attachment_document d
        WHERE d.entity_type = '${LEAVE_ENTITY}' AND d.entity_id = t.id
          AND d.file_name <> '' AND d.deleted_at IS NULL) AS lacks_document`,
    booleans: ["lacks_document"],
    search: "(s.search || ' ' || workforce_fold(y.name))",
    name: "s.name_sort, t.starts_on",
    sorts: { starts_on: "t.starts_on", staff: "s.name_sort" },
    filters: {
      staff: "t.staff_id",
      type: "t.leave_type_id",
      range: (value) => {
        // A leave is in a range when any of its days is.
        const { from, to } = value as {
          from?: string | null;
          to?: string | null;
        };
        return {
          sql: "t.ends_on >= ? AND t.starts_on <= ?",
          params: [from ?? "0000", to ?? "9999"],
        };
      },
    },
    write: ({ previous, value }) => {
      const isHour = value("unit") === "hour";
      const ask: LeaveAsk = {
        staff: value("staff") as string,
        from: value("starts_on") as string,
        to: value("ends_on") as string,
        unit: isHour ? "hour" : "day",
        fromTime: isHour ? (value("from_time") as string) : null,
        toTime: isHour ? (value("to_time") as string) : null,
        except: previous?.id,
      };
      if (ask.to > shiftDay(ask.from, 730))
        throw workforceError(
          "INVALID",
          "İzin iki yıldan uzun olamaz.",
          "ends_on"
        );
      world.periods.requireOpen(ask.from, ask.to);
      if (previous !== null)
        world.periods.requireOpen(
          previous["starts_on"] as string,
          previous["ends_on"] as string
        );
      const overlap = overlapOf(world, ask);
      if (overlap !== null)
        throw workforceError("CONFLICT", overlap, "starts_on");
      return {
        staff_id: ask.staff,
        leave_type_id: value("type"),
        starts_on: ask.from,
        ends_on: ask.to,
        unit: ask.unit,
        from_time: ask.fromTime,
        to_time: ask.toTime,
        work_days: workDays(world, ask),
        minutes: isHour
          ? hourMinutes(ask.fromTime as string, ask.toTime as string)
          : null,
        note: value("note") ?? "",
      };
    },
    canRemove: ({ ends_on, starts_on }) => {
      world.periods.requireOpen(starts_on as string, ends_on as string);
    },
  });

const entitlementRecord = (world: WorkforceWorld): RecordService =>
  tableRecord(world.data, {
    table: WORKFORCE_TABLE.leave_entitlement,
    joins: STAFF_JOIN,
    select: `${STAFF_COLUMNS}, t.accrued_on AS accrued_on, t.days AS days, t.source AS source,
      NULLIF(t.note, '') AS note`,
    search: "s.search",
    name: "s.name_sort, t.accrued_on DESC",
    sorts: { accrued_on: "t.accrued_on", staff: "s.name_sort" },
    filters: { staff: "t.staff_id", source: "t.source" },
    write: ({ previous, value }) => {
      if (previous?.["source"] === "legal") throw keepLegal();
      return {
        staff_id: value("staff"),
        accrued_on: value("accrued_on"),
        days: value("days"),
        source: value("source"),
        note: value("note") ?? "",
      };
    },
    canRemove: ({ source }) => {
      if (source === "legal") throw keepLegal();
    },
  });

const keepLegal = () =>
  workforceError(
    "BLOCKED",
    "Yasal hakkı program yazar; farkı “Elle” bir satırla düzeltin."
  );

/** A person's yearly leave as it stands. */
type LeaveBalance = {
  readonly right: number;
  readonly used: number;
  readonly left: number;
  readonly next: Right;
};
type BalanceRow = {
  id: string;
  name: string;
  code: string;
  department: string | null;
  rights: number;
  used: number;
  seniority_from: string;
  birth_date: string | null;
};

const BALANCE_FROM = `employee_staff t
  JOIN party_contact p ON p.id = t.contact_id
  LEFT JOIN employee_department d ON d.id = t.department_id
  LEFT JOIN workforce_staff_terms w ON w.staff_id = t.id AND w.deleted_at IS NULL`;
const BALANCE_SELECT = `t.id, t.name, t.code, d.name AS department, ${BALANCE_COLUMNS},
  coalesce(w.leave_seniority_from, t.hired_on) AS seniority_from, p.birth_date`;

const balanceOf = (
  { birth_date, rights, seniority_from, used }: BalanceRow,
  today: string
): LeaveBalance => ({
  right: rights,
  used,
  left: rights - used,
  next: nextRight(seniority_from, birth_date, today),
});

const readBalance = (
  { clock, data }: WorkforceWorld,
  staffId: string
): LeaveBalance | null => {
  const row = data.db
    .prepare(
      `SELECT ${BALANCE_SELECT} FROM ${BALANCE_FROM} WHERE t.id = ? AND t.hired_on IS NOT NULL`
    )
    .get(staffId) as BalanceRow | undefined;
  return row === undefined ? null : balanceOf(row, clock.today());
};

/** Writes the yearly rights whose anniversary came (section 5.2). */
const accrueRights = ({ clock, data }: WorkforceWorld): number => {
  const today = clock.today();
  const people = data.db
    .prepare(
      `SELECT t.id, coalesce(w.leave_seniority_from, t.hired_on) AS seniorityFrom,
          p.birth_date AS birthDate, (SELECT max(e.accrued_on) FROM workforce_leave_entitlement e
            WHERE e.staff_id = t.id AND e.source IN ('legal', 'opening')
              AND e.deleted_at IS NULL) AS after
        FROM ${BALANCE_FROM}
        WHERE t.deleted_at IS NULL AND t.status = 'active' AND t.hired_on IS NOT NULL`
    )
    .all() as {
    id: string;
    seniorityFrom: string;
    birthDate: string | null;
    after: string | null;
  }[];
  const store = createStore(data, WORKFORCE_TABLE.leave_entitlement);
  let written = 0;
  for (const { id: staffId, ...facts } of people)
    for (const { accruedOn, days } of dueRights({ ...facts, today })) {
      store.insert({
        staff_id: staffId,
        accrued_on: accruedOn,
        days,
        source: "legal",
        note: `${String(yearsBetween(facts.seniorityFrom, accruedOn))}. yıl (4857 md. 53)`,
      });
      written += 1;
    }
  return written;
};

/** `leave`: the types, the leaves, the yearly rights and what is left of them. */
const leaveModule = (world: WorkforceWorld): OperationTable => {
  const { bridge, clock, data, operations } = world;
  return {
    ...bridge(LEAVE_TYPE, leaveTypeRecord(world)),
    ...bridge(LEAVE, leaveRecord(world)),
    ...bridge(ENTITLEMENT, entitlementRecord(world)),
    ...operationTable(operations, "leave", {
      /** The ready leave types, in a file that has none; once. */
      "leave.setup": operation({
        input: nothing,
        write: true,
        run: () => {
          const types = createStore(data, WORKFORCE_TABLE.leave_type);
          if (types.list().length > 0) return { added: 0 };
          for (const type of READY_LEAVE_TYPES)
            types.insert({ ...type, code_key: uniqueKey(type.code) });
          return { added: READY_LEAVE_TYPES.length };
        },
      }),
      "leave.count": operation({
        input: z.object({
          staff: id,
          type: id.nullable().default(null),
          from: day,
          to: day,
          unit: z.enum(["day", "hour"]).default("day"),
          fromTime: time.nullable().default(null),
          toTime: time.nullable().default(null),
          /** The leave being changed. */
          except: id.optional(),
        }),
        run: ({ type, ...ask }) => {
          const isReady =
            ask.from <= ask.to &&
            ask.to <= shiftDay(ask.from, 730) &&
            (ask.unit === "day" ||
              (ask.fromTime !== null && ask.toTime !== null));
          const days = isReady ? workDays(world, ask) : 0;
          const isAnnual =
            type !== null &&
            world.record(LEAVE_TYPE.id).get(type)?.["annual"] === true;
          const balance = isAnnual ? readBalance(world, ask.staff) : null;
          const kept =
            ask.except === undefined
              ? null
              : world.record(LEAVE.id).get(ask.except);
          // A leave being changed already took its own days.
          const own =
            kept !== null &&
            world.record(LEAVE_TYPE.id).get(kept["type"] as string)?.[
              "annual"
            ] === true
              ? (kept["work_days"] as number)
              : 0;
          return {
            days,
            overlap: isReady ? overlapOf(world, ask) : null,
            /** The years of the leave whose official holidays were never added. */
            holidaysMissing:
              isReady && ask.unit === "day"
                ? listMissingHolidayYears(world, ask.from, ask.to)
                : [],
            left: balance === null ? null : balance.left + own,
            after: balance === null ? null : balance.left + own - days,
          };
        },
      }),
      "leave.balance": operation({
        input: z.object({ staff: id }),
        run: ({ staff }) => readBalance(world, staff),
      }),
      "leave.balances": operation({
        input: z.object({
          search: z.string().max(200).default(""),
          department: id.nullable().default(null),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(500).default(50),
        }),
        run: ({ department, limit, offset, search }) => {
          const page = readPage<BalanceRow>(data.db, {
            select: BALANCE_SELECT,
            from: BALANCE_FROM,
            where: allOf([
              {
                sql: "t.deleted_at IS NULL AND t.status = 'active' AND t.hired_on IS NOT NULL AND (? IS NULL OR t.department_id = ?)",
                params: [department, department],
              },
              searchClause("t.search", search),
            ]),
            orderBy: "t.name_sort, t.id",
            offset,
            limit,
          });
          return {
            total: page.total,
            rows: page.rows.map((row) => ({
              staff: row.id,
              name: row.name,
              code: row.code,
              department: row.department,
              seniorityFrom: row.seniority_from,
              ...balanceOf(row, clock.today()),
            })),
          };
        },
      }),
      "leave.accrue.scan": operation({
        input: nothing,
        write: true,
        run: () => ({ added: accrueRights(world) }),
      }),
    }),
  };
};

export type { LeaveBalance };
export { accrueRights, leaveModule, readBalance };
