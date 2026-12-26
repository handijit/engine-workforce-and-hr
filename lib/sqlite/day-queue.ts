import type { SqlConnection } from "@handijitcom/data/sqlite";

import { STAFF_TYPE } from "./services";

/** Every day a file can hold, for a change without an end. */
const FIRST = "'1900-01-01'";
const LAST = "'2999-12-31'";

type Watch = {
  readonly table: string;
  readonly on: "INSERT" | "UPDATE" | "DELETE";
  /** Only when these columns are written. */
  readonly of?: string;
  readonly when?: string;
  /** What to put in the queue, as `SELECT staff, from, to`, over `$` (the new row or the old). */
  readonly queue: string;
};

/** The three writes of a table, an update looked at from both of its rows. */
const everyWrite = (table: string, queue: string, when = "1"): Watch[] => [
  {
    table,
    on: "INSERT",
    queue: queue.replaceAll("$", "NEW"),
    when: when.replaceAll("$", "NEW"),
  },
  {
    table,
    on: "DELETE",
    queue: queue.replaceAll("$", "OLD"),
    when: when.replaceAll("$", "OLD"),
  },
  {
    table,
    on: "UPDATE",
    queue: `${queue.replaceAll("$", "OLD")} UNION ${queue.replaceAll("$", "NEW")}`,
    when: when.replaceAll("$", "NEW"),
  },
];

const EVERYBODY = `SELECT '', ${FIRST}, ${LAST}`;
/** The day of an instant on the company's clock. */
const LOCAL_DAY = "date($.passed_at, '+3 hours')";
const isStaff = `$.subject_type = '${STAFF_TYPE}'`;

/** A reading before every other one that counts: the file knows its days from another day on. */
const isFirst = `${isStaff} AND $.reverses_id IS NULL AND NOT EXISTS (
  SELECT 1 FROM entrycontrol_pass p WHERE p.passed_at < $.passed_at
    AND p.subject_type = '${STAFF_TYPE}' AND p.reversed_by IS NULL AND p.reverses_id IS NULL)`;

/** The days from a rule's change on: a pattern's are those of the people who follow it. */
const RULE_CHANGED = `SELECT '', date($.until_on, '+1 day'), ${LAST} WHERE $.kind <> 'schedule'
  UNION SELECT staff_id, max(starts_on, date($.until_on, '+1 day')), coalesce(ends_on, ${LAST})
    FROM workforce_schedule_assignment
    WHERE $.kind = 'schedule' AND schedule_id = $.subject AND deleted_at IS NULL
      AND (ends_on IS NULL OR ends_on > $.until_on)`;

const WATCHES: readonly Watch[] = [
  ...everyWrite("entrycontrol_pass", EVERYBODY, isFirst),
  ...everyWrite(
    "entrycontrol_pass",
    `SELECT $.subject_id, ${LOCAL_DAY}, ${LOCAL_DAY}`,
    `${isStaff} AND $.reverses_id IS NULL`
  ),
  ...everyWrite(
    "workforce_schedule_assignment",
    `SELECT $.staff_id, $.starts_on, coalesce($.ends_on, ${LAST})`
  ),
  ...everyWrite("workforce_day_override", "SELECT $.staff_id, $.day, $.day"),
  ...everyWrite("workforce_leave", "SELECT $.staff_id, $.starts_on, $.ends_on"),
  ...everyWrite("workforce_holiday", "SELECT '', $.day, $.day"),
  ...everyWrite("employee_staff", `SELECT $.id, ${FIRST}, ${LAST}`),
  {
    table: "workforce_staff_terms",
    on: "UPDATE",
    of: "night_consent",
    queue: `SELECT NEW.staff_id, ${FIRST}, ${LAST}`,
  },
  {
    table: "workforce_staff_terms",
    on: "INSERT",
    queue: `SELECT NEW.staff_id, ${FIRST}, ${LAST}`,
  },
  ...everyWrite("workforce_rule_past", RULE_CHANGED),
  {
    table: "workforce_leave_type",
    on: "UPDATE",
    of: "day_code, annual",
    queue: `SELECT staff_id, starts_on, ends_on FROM workforce_leave WHERE leave_type_id = NEW.id`,
  },
  {
    table: "entrycontrol_point",
    on: "UPDATE",
    of: "direction",
    when: "OLD.direction <> NEW.direction",
    queue: EVERYBODY,
  },
  {
    table: "workforce_period",
    on: "UPDATE",
    of: "status",
    when: "OLD.status IN ('approved', 'locked') AND NEW.status IN ('open', 'calculated')",
    queue: "SELECT '', NEW.period || '-01', NEW.period || '-31'",
  },
];

/**
 * Notes every day a write touches, whoever made it: the engine, a package, the undo stack, the
 * removal of the sample. The triggers live with the connection, so a package that makes its
 * table anew in a later version cannot leave one behind; the queue is in the file, so a day
 * noted before a crash is still worked out at the next start.
 */
const watchDays = (db: SqlConnection): void => {
  WATCHES.forEach(({ of, on, queue, table, when = "1" }, index) => {
    db.exec(`CREATE TEMP TRIGGER workforce_watch_${String(index)}
      AFTER ${on}${of === undefined ? "" : ` OF ${of}`} ON main.${table}
      WHEN ${when} BEGIN
        INSERT OR IGNORE INTO workforce_day_queue (staff_id, from_day, to_day) ${queue};
      END`);
  });
};

export { watchDays };
