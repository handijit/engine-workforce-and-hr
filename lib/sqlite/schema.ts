import { defineTable } from "@handijitcom/data";
import type { ColumnSpec, TableDefinition } from "@handijitcom/data";
import {
  COMMON_COLUMNS_SQL,
  liveUniqueIndexSql,
} from "@handijitcom/data/sqlite";
import {
  DAY_STATUSES,
  PERIOD_STATUSES,
} from "@handijitcom/engine-workforce-and-hr";
import { settingTable } from "@handijitcom/engine-kit/sqlite";

/** The engine's catalog short name and its tables' prefix (engine document section 1). */
const ENGINE = Object.freeze({ name: "workforce", prefix: "workforce_" });

const SETTING = settingTable(ENGINE.prefix);

/**
 * One column written once: its SQL (`$` stands for its name) and its declaration for the store.
 * The table's SQL and its `defineTable` declaration are both made from it, so they never differ.
 */
type Column = { readonly sql: string; readonly spec: ColumnSpec };

const text: Column = {
  sql: "TEXT NOT NULL DEFAULT ''",
  spec: { type: "text" },
};
const required: Column = {
  sql: "TEXT NOT NULL CHECK ($ <> '')",
  spec: { type: "text" },
};
const day: Column = {
  sql: "TEXT NOT NULL CHECK (length($) = 10)",
  spec: { type: "date" },
};
const optionalDay: Column = {
  sql: "TEXT CHECK (length($) = 10)",
  spec: { type: "date", nullable: true },
};
const time: Column = {
  sql: "TEXT NOT NULL CHECK (length($) = 5)",
  spec: { type: "time-of-day" },
};
const optionalTime: Column = {
  sql: "TEXT CHECK (length($) = 5)",
  spec: { type: "time-of-day", nullable: true },
};
const instant: Column = {
  sql: "TEXT NOT NULL",
  spec: { type: "instant" },
};
const optionalInstant: Column = {
  sql: "TEXT",
  spec: { type: "instant", nullable: true },
};
const list: Column = {
  sql: "TEXT NOT NULL DEFAULT '[]' CHECK (json_valid($))",
  spec: { type: "json" },
};
const json: Column = {
  sql: "TEXT NOT NULL CHECK (json_valid($))",
  spec: { type: "json" },
};
const optionalId: Column = {
  sql: "TEXT",
  spec: { type: "id", nullable: true },
};
/** The folded key of a text column, unique among live rows (its index is in `unique`). */
const key = (of: string): Column => ({
  sql: "TEXT NOT NULL",
  spec: { type: "text", businessKey: of },
});
const flag = (isOn = false): Column => ({
  sql: `INTEGER NOT NULL DEFAULT ${isOn ? "1" : "0"} CHECK ($ IN (0,1))`,
  spec: { type: "boolean" },
});
const whole = (check = "$ >= 0", initial?: number): Column => ({
  sql: `INTEGER NOT NULL${initial === undefined ? "" : ` DEFAULT ${String(initial)}`} CHECK (${check})`,
  spec: { type: "integer" },
});
const optionalWhole: Column = {
  sql: "INTEGER CHECK ($ >= 0)",
  spec: { type: "integer", nullable: true },
};
const ref = (table: string): Column => ({
  sql: `TEXT NOT NULL REFERENCES ${table} (id)`,
  spec: { type: "id", references: table },
});
const optionalRef = (table: string): Column => ({
  sql: `TEXT REFERENCES ${table} (id)`,
  spec: { type: "id", references: table, nullable: true },
});
const choice = (values: readonly string[]): Column => ({
  sql: `TEXT NOT NULL CHECK ($ IN (${values.map((value) => `'${value}'`).join(",")}))`,
  spec: { type: "text" },
});

type Table = {
  readonly class?: "main" | "ledger";
  readonly columns: Readonly<Record<string, Column>>;
  /** Unique among live rows. */
  readonly unique?: readonly (readonly string[])[];
  /** Unique among the rows a condition holds for. */
  readonly uniqueWhere?: {
    readonly columns: readonly string[];
    readonly where: string;
  };
  readonly index?: readonly (readonly string[])[];
  readonly checks?: readonly string[];
};

const STAFF = "employee_staff";

/** Section 3.1's tables in its order, by the module that writes them. */
const TABLES = {
  // staff
  staff_terms: {
    columns: {
      staff_id: ref(STAFF),
      weekly_minutes: whole("$ BETWEEN 0 AND 2700", 2700),
      leave_seniority_from: optionalDay,
      night_consent: flag(),
    },
    unique: [["staff_id"]],
  },
  // devices
  reader: {
    columns: {
      point_id: ref("entrycontrol_point"),
      /** What is read there: a card or a QR code, never a body. */
      reads: choice(["card", "qr"]),
      profile_id: optionalId,
      watch_folder: text,
      /** Why the watched folder's last file could not be taken; empty when it was. */
      watch_error: text,
      active: flag(true),
    },
    unique: [["point_id"]],
  },
  // shifts
  shift_type: {
    columns: {
      code: required,
      code_key: key("code"),
      name: required,
      starts_at: time,
      ends_at: time,
      break_min: whole("$ BETWEEN 0 AND 240", 0),
      late_grace_min: whole("$ BETWEEN 0 AND 120", 5),
      early_grace_min: whole("$ BETWEEN 0 AND 120", 5),
      overtime_after_min: whole("$ >= 0", 0),
      active: flag(true),
    },
    unique: [["code_key"]],
    checks: ["starts_at <> ends_at"],
  },
  schedule: {
    columns: {
      name: required,
      cycle_days: whole("$ BETWEEN 1 AND 56", 7),
      anchor_on: day,
      days_json: json,
    },
    checks: ["json_array_length(days_json) = cycle_days"],
  },
  schedule_assignment: {
    columns: {
      staff_id: ref(STAFF),
      schedule_id: ref("workforce_schedule"),
      starts_on: day,
      ends_on: optionalDay,
    },
    index: [["staff_id", "starts_on"], ["schedule_id"]],
    checks: ["ends_on IS NULL OR ends_on >= starts_on"],
  },
  day_override: {
    columns: {
      staff_id: ref(STAFF),
      day,
      shift_type_id: optionalRef("workforce_shift_type"),
      reason: text,
    },
    unique: [["staff_id", "day"]],
    index: [["day"]],
  },
  holiday: {
    columns: {
      day,
      name: required,
      kind: choice(["official", "half_day", "administrative"]),
      half_from: optionalTime,
      source: choice(["tr_codes", "user"]),
    },
    unique: [["day"]],
    checks: ["kind <> 'half_day' OR half_from IS NOT NULL"],
  },
  // leave
  leave_type: {
    columns: {
      code: required,
      code_key: key("code"),
      name: required,
      day_code: {
        sql: "TEXT NOT NULL CHECK (length($) BETWEEN 1 AND 2)",
        spec: { type: "text" },
      },
      paid: flag(),
      annual: flag(),
      needs_document: flag(),
      active: flag(true),
    },
    unique: [["code_key"], ["day_code"]],
  },
  leave: {
    columns: {
      staff_id: ref(STAFF),
      leave_type_id: ref("workforce_leave_type"),
      starts_on: day,
      ends_on: day,
      unit: choice(["day", "hour"]),
      from_time: optionalTime,
      to_time: optionalTime,
      work_days: whole(),
      minutes: optionalWhole,
      note: text,
    },
    index: [["staff_id", "starts_on"], ["starts_on"]],
    checks: [
      "ends_on >= starts_on",
      "unit <> 'hour' OR (from_time IS NOT NULL AND to_time IS NOT NULL AND starts_on = ends_on)",
    ],
  },
  leave_entitlement: {
    columns: {
      staff_id: ref(STAFF),
      accrued_on: day,
      days: { sql: "INTEGER NOT NULL", spec: { type: "integer" } },
      source: choice(["legal", "opening", "manual"]),
      note: text,
    },
    uniqueWhere: {
      columns: ["staff_id", "accrued_on", "source"],
      where: "source = 'legal' AND deleted_at IS NULL",
    },
    index: [["staff_id", "accrued_on"]],
  },
  // attendance
  day_approval: {
    columns: {
      staff_id: ref(STAFF),
      day,
      overtime_approved_min: optionalWhole,
      accepted_issues_json: list,
      note: text,
    },
    unique: [["staff_id", "day"]],
    checks: ["accepted_issues_json = '[]' OR note <> ''"],
  },
  // timesheet
  period: {
    columns: {
      period: {
        sql: "TEXT NOT NULL CHECK (length($) = 7)",
        spec: { type: "period" },
      },
      status: choice(PERIOD_STATUSES),
      // Of the files 1.0.7 and before wrote; nothing reads it.
      calculated_at: optionalInstant,
      approved_at: optionalInstant,
      approval_no: whole("$ >= 0", 0),
      unlock_reason: text,
    },
    unique: [["period"]],
  },
  period_line: {
    class: "ledger",
    columns: {
      period_id: ref("workforce_period"),
      staff_id: ref(STAFF),
      approval_no: whole("$ >= 1"),
      days_json: json,
      totals_json: json,
    },
    uniqueWhere: {
      columns: ["period_id", "staff_id", "approval_no"],
      where: "deleted_at IS NULL",
    },
  },
  // punches
  punch_import: {
    columns: {
      point_id: ref("entrycontrol_point"),
      file_hash: { sql: "TEXT NOT NULL", spec: { type: "hash" } },
      file_name: required,
      imported_at: instant,
      profile_id: optionalId,
      rows: whole(),
      added: whole(),
      duplicates: whole(),
      unknown: whole(),
      /** Rows of an approved or locked month, which are not taken. */
      closed: whole("$ >= 0", 0),
      errors_json: list,
    },
    uniqueWhere: {
      columns: ["point_id", "file_hash"],
      where: "deleted_at IS NULL",
    },
  },
  // consent
  notice: {
    columns: {
      staff_id: ref(STAFF),
      given_on: day,
      file_id: optionalId,
      note: text,
    },
    index: [["staff_id", "given_on"]],
  },
  /** A destruction of readings, for its report: nothing personal stays in it. */
  purge: {
    columns: {
      purged_at: instant,
      from_day: day,
      to_day: day,
      passes: whole("$ >= 1"),
      retention_months: whole("$ >= 1"),
    },
  },
} as const satisfies Readonly<Record<string, Table>>;

/** The tables the third step makes. */
const PAST_TABLES = {
  /** The time a person worked here before they left and came back; the card has the last one. */
  past_employment: {
    columns: {
      staff_id: ref(STAFF),
      hired_on: day,
      left_on: day,
    },
    index: [["staff_id"]],
  },
} as const satisfies Readonly<Record<string, Table>>;

/** The table the fourth step makes. */
const RULE_TABLES = {
  /**
   * What a shift type's hours, a pattern's days or a rule of the timesheet said up to a day, when
   * they were changed from the next one on (`rule-past.ts`). `subject` is the row's id, or the
   * setting's key.
   */
  rule_past: {
    columns: {
      kind: choice(["shift_type", "schedule", "setting"]),
      subject: required,
      until_on: day,
      values_json: json,
    },
    unique: [["kind", "subject", "until_on"]],
  },
} as const satisfies Readonly<Record<string, Table>>;

const LATER_TABLES = { ...PAST_TABLES, ...RULE_TABLES };

type WorkforceTableName =
  "setting" | keyof typeof LATER_TABLES | keyof typeof TABLES;

const ENTRIES = Object.entries(TABLES) as readonly [string, Table][];

/** A table's `CREATE TABLE` with its indexes. */
const sqlOf = (short: string, table: Table): string => {
  const name = `${ENGINE.prefix}${short}`;
  const lines = [
    COMMON_COLUMNS_SQL,
    ...Object.entries(table.columns).map(
      ([column, { sql }]) => `${column} ${sql.replaceAll("$", column)}`
    ),
    ...(table.checks ?? []).map((check) => `CHECK (${check})`),
  ];
  const index = (kind: "i" | "u", position: number): string =>
    `${name}_${kind}${String(position + 1)}_idx`;
  return [
    `CREATE TABLE ${name} (\n  ${lines.join(",\n  ")}\n)`,
    ...(table.unique ?? []).map((columns, position) =>
      liveUniqueIndexSql(index("u", position), name, [...columns])
    ),
    ...(table.uniqueWhere === undefined
      ? []
      : [
          `CREATE UNIQUE INDEX ${index("u", 0)} ON ${name} (${table.uniqueWhere.columns.join(", ")}) WHERE ${table.uniqueWhere.where}`,
        ]),
    ...(table.index ?? []).map(
      (columns, position) =>
        `CREATE INDEX ${index("i", position)} ON ${name} (${columns.join(", ")})`
    ),
  ]
    .map((statement) => `${statement};`)
    .join("\n");
};

const declared = (short: string, table: Table): TableDefinition =>
  defineTable({
    name: `${ENGINE.prefix}${short}`,
    prefix: ENGINE.prefix,
    class: table.class ?? "main",
    columns: Object.fromEntries(
      Object.entries(table.columns).map(([column, { spec }]) => [column, spec])
    ),
  });

const minutes = whole();
const DAY_COLUMNS = {
  staff_id: { sql: "TEXT NOT NULL", spec: { type: "id" } },
  day,
  shift_type_id: optionalId,
  planned_start: optionalInstant,
  planned_end: optionalInstant,
  first_in: optionalInstant,
  last_out: optionalInstant,
  worked_min: minutes,
  late_min: minutes,
  early_min: minutes,
  missing_min: minutes,
  overtime_min: minutes,
  night_min: minutes,
  status: choice(DAY_STATUSES),
  day_code: text,
  issues_json: list,
  computed_at: instant,
} as const satisfies Readonly<Record<string, Column>>;

/** The columns the fourth step adds to the days. */
const DAY_LATER = {
  /** Whether the day's overtime counts only once it is approved, as the rule was on the day. */
  needs_approval: flag(),
} as const satisfies Readonly<Record<string, Column>>;

/**
 * The days worked out from the readings, the patterns, the leaves and the holidays, and the days
 * that wait to be worked out again (`day-queue.ts` fills it; `staff_id` empty is everybody). Both
 * are made again from the rest: no version, no journal.
 */
const DERIVED_SQL = `CREATE TABLE workforce_day (
  ${Object.entries(DAY_COLUMNS)
    .map(([column, { sql }]) => `${column} ${sql.replaceAll("$", column)}`)
    .join(",\n  ")},
  PRIMARY KEY (staff_id, day)
) WITHOUT ROWID;
CREATE INDEX workforce_day_i1_idx ON workforce_day (day, status);
CREATE INDEX workforce_day_i2_idx ON workforce_day (day, staff_id) WHERE issues_json <> '[]';

CREATE TABLE workforce_day_queue (
  staff_id TEXT NOT NULL,
  from_day TEXT NOT NULL,
  to_day TEXT NOT NULL,
  PRIMARY KEY (staff_id, from_day, to_day)
) WITHOUT ROWID;`;

const DAY_TABLE = defineTable({
  name: "workforce_day",
  prefix: ENGINE.prefix,
  class: "derived",
  key: ["staff_id", "day"],
  columns: Object.fromEntries(
    Object.entries({ ...DAY_COLUMNS, ...DAY_LATER }).map(
      ([column, { spec }]) => [column, spec]
    )
  ),
});

const DAY_QUEUE_TABLE = defineTable({
  name: "workforce_day_queue",
  prefix: ENGINE.prefix,
  class: "auxiliary",
  key: ["staff_id", "from_day", "to_day"],
  columns: {
    staff_id: { type: "text" },
    from_day: { type: "text" },
    to_day: { type: "text" },
  },
});

/**
 * The engine's tables (engine document section 3.1) as one migration step. Until the engine is
 * published this step may change; once a program has shipped, every change is a new step.
 */
const WORKFORCE_SCHEMA_V1_SQL = [
  SETTING.step,
  ...ENTRIES.map(([short, table]) => sqlOf(short, table)),
  DERIVED_SQL,
].join("\n\n");

/**
 * What a file keeps of the past: the earlier employments, and the overtime rule each month was
 * approved by. A month approved before takes the rule of the day it is upgraded on.
 */
const WORKFORCE_PAST_SQL = [
  ...Object.entries(PAST_TABLES).map(([short, table]) => sqlOf(short, table)),
  "ALTER TABLE workforce_period ADD COLUMN overtime_by_approval INTEGER CHECK (overtime_by_approval IN (0,1));",
  `UPDATE workforce_period SET overtime_by_approval = coalesce((SELECT value_json = 'true'
    FROM workforce_setting WHERE key = 'attendance.overtimeNeedsApproval' AND deleted_at IS NULL), 0)
    WHERE status IN ('approved', 'locked');`,
].join("\n\n");

/**
 * What the rules said before a change, and the overtime rule on each day in place of each month.
 * What was changed before the upgrade is not known: a rule said what it says now all along, and an
 * approved month keeps the rule it was approved by.
 */
const WORKFORCE_RULES_SQL = [
  ...Object.entries(RULE_TABLES).map(([short, table]) => sqlOf(short, table)),
  ...Object.entries(DAY_LATER).map(
    ([column, { sql }]) =>
      `ALTER TABLE workforce_day ADD COLUMN ${column} ${sql.replaceAll("$", column)};`
  ),
  `UPDATE workforce_day SET needs_approval = coalesce(
    (SELECT m.overtime_by_approval FROM workforce_period m
      WHERE m.period = substr(workforce_day.day, 1, 7) AND m.status IN ('approved', 'locked')
        AND m.deleted_at IS NULL),
    (SELECT value_json = 'true' FROM workforce_setting
      WHERE key = 'attendance.overtimeNeedsApproval' AND deleted_at IS NULL), 0);`,
  "ALTER TABLE workforce_period DROP COLUMN overtime_by_approval;",
].join("\n\n");

/** The setting that says up to when a reading by hand could tell from when the file knows its days. */
const BY_HAND_UNTIL = "attendance.byHandUntil";
/** What the readings written by hand before the rule said of the past stays as it was. */
const WORKFORCE_START_SQL = `INSERT INTO workforce_setting
    (id, version, created_at, updated_at, key, value_json)
  SELECT '01a2b526-0000-7000-8000-00000000a7d1', 1, max(created_at), max(created_at),
    '${BY_HAND_UNTIL}', '"' || max(created_at) || '"'
  FROM entrycontrol_pass WHERE source = 'manual' HAVING max(created_at) IS NOT NULL;`;

/** The declarations of the tables with common columns by their short name, for the store. */
const WORKFORCE_TABLE = Object.freeze({
  setting: SETTING.table,
  ...Object.fromEntries(
    [...ENTRIES, ...Object.entries(LATER_TABLES)].map(([short, table]) => [
      short,
      declared(short, table),
    ])
  ),
}) as Readonly<Record<WorkforceTableName, TableDefinition>>;

/** The declarations of the tables, for the undo stack, the sample and the backup. */
const WORKFORCE_TABLES: readonly TableDefinition[] = Object.freeze([
  ...Object.values(WORKFORCE_TABLE),
  DAY_TABLE,
  DAY_QUEUE_TABLE,
]);

const SETTING_TABLE = SETTING.table;

export type { WorkforceTableName };
export {
  BY_HAND_UNTIL,
  ENGINE,
  SETTING_TABLE,
  WORKFORCE_PAST_SQL,
  WORKFORCE_RULES_SQL,
  WORKFORCE_SCHEMA_V1_SQL,
  WORKFORCE_START_SQL,
  WORKFORCE_TABLE,
  WORKFORCE_TABLES,
};
