import { markSample } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { moduleTables } from "@handijitcom/engine-kit/sqlite";

/** The classes whose rows are worked out from others: they hold on to nothing. */
const WORKED_OUT = new Set(["auxiliary", "derived"]);

const isMarked = (table: string, id: string): string =>
  `EXISTS (SELECT 1 FROM data_sample s WHERE s.table_name = '${table}' AND s.row_id = ${id})`;

type RowsOf = readonly [table: string, rows: string];

/**
 * The company's rows that go with the sample: what is judged on its readings, which says nothing
 * once they are gone, and a reading of its people taken back.
 */
const GOES_TOO: readonly RowsOf[] = [
  ["workforce_period_line", "employee_staff", "staff_id"],
  ["workforce_day_approval", "employee_staff", "staff_id"],
  ["workforce_rule_past", "workforce_shift_type", "subject"],
  ["workforce_rule_past", "workforce_schedule", "subject"],
].map(
  ([table, parent, link]) =>
    [
      table as string,
      `SELECT id FROM ${table as string} WHERE ${isMarked(parent as string, link as string)}`,
    ] as const
);
const TAKEN_BACK: readonly RowsOf[] = [
  [
    "entrycontrol_pass",
    `SELECT id FROM entrycontrol_pass WHERE (deleted_at IS NOT NULL OR reversed_by IS NOT NULL OR reverses_id IS NOT NULL)
        AND (${isMarked("employee_staff", "subject_id")} OR ${isMarked("entrycontrol_pass", "reverses_id")})`,
  ],
  [
    "entrycontrol_credential",
    `SELECT id FROM entrycontrol_credential WHERE deleted_at IS NOT NULL AND ${isMarked("employee_staff", "contact_id")}`,
  ],
];
/** A month with a line of the company's own person stays. */
const EMPTY_MONTHS: RowsOf = [
  "workforce_period",
  `SELECT id FROM workforce_period p
    WHERE EXISTS (SELECT 1 FROM workforce_period_line l WHERE l.period_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM workforce_period_line l WHERE l.period_id = p.id
                         AND NOT ${isMarked("workforce_period_line", "l.id")})`,
];

/** The links the file keeps without a foreign key: what a row that stays needs, by its table. */
const LINKS: readonly (readonly [parent: string, needed: string])[] = [
  [
    "employee_staff",
    `SELECT contact_id FROM entrycontrol_credential c WHERE contact_type = 'employee.staff'
        AND NOT ${isMarked("entrycontrol_credential", "c.id")}`,
  ],
  [
    "employee_staff",
    `SELECT subject_id FROM entrycontrol_pass c WHERE subject_type = 'employee.staff'
        AND NOT ${isMarked("entrycontrol_pass", "c.id")}`,
  ],
  [
    "workforce_shift_type",
    `SELECT json_extract(j.value, '$.shift_type_id') FROM workforce_schedule c, json_each(c.days_json) j
      WHERE NOT ${isMarked("workforce_schedule", "c.id")}`,
  ],
  [
    "workforce_shift_type",
    `SELECT json_extract(j.value, '$.shift_type_id') FROM workforce_rule_past c, json_each(c.values_json, '$.days_json') j
      WHERE c.kind = 'schedule' AND NOT ${isMarked("workforce_rule_past", "c.id")}`,
  ],
  // A paper the company added to a sample record.
  ...["employee_staff", "workforce_leave", "workforce_notice"].map(
    (parent) =>
      [
        parent,
        `SELECT entity_id FROM attachment_document c WHERE NOT ${isMarked("attachment_document", "c.id")}`,
      ] as const
  ),
];

/** What a person or a reader is nothing without: it stays with the one that stays. */
const BELONGINGS: readonly (readonly [
  child: string,
  parent: string,
  link: string,
])[] = [
  ["workforce_staff_terms", "employee_staff", "staff_id"],
  ["workforce_past_employment", "employee_staff", "staff_id"],
  ["workforce_schedule_assignment", "employee_staff", "staff_id"],
  ["workforce_leave_entitlement", "employee_staff", "staff_id"],
  ["workforce_period_line", "employee_staff", "staff_id"],
  ["entrycontrol_credential", "employee_staff", "contact_id"],
  ["workforce_reader", "entrycontrol_point", "point_id"],
  ["workforce_rule_past", "workforce_shift_type", "subject"],
  ["workforce_rule_past", "workforce_schedule", "subject"],
];

const unmark = (table: string, rows: string): string =>
  `DELETE FROM data_sample WHERE table_name = '${table}' AND row_id IN (${rows})`;

/** Runs every step, over and over, until none of them changed a row. */
const untilNothingMoves = <T>(
  steps: readonly T[],
  run: (step: T) => number
): void => {
  while (steps.reduce((sum, step) => sum + run(step), 0) > 0);
};

/**
 * Before the sample goes, takes its mark off every row that a row of the company's own needs: the
 * department its own person works in, the person a leave was written for, the reader a file came
 * from. What the company built on stays, and so does what that stands on in turn. A month's sheet
 * and an accepted day of the sample's people are only about the sample, and what was taken back or
 * deleted is nobody's: they go with it.
 */
const keepWhatIsUsed = (
  data: DataContext,
  registry: ReturnType<typeof moduleTables>
): void => {
  const { db } = data;
  // What the foreign keys say. A table of more keys is never marked, so its rows do not say whose
  // they are.
  const keys = registry
    .list()
    .filter(({ class: kind, key }) => key.length === 1 && !WORKED_OUT.has(kind))
    .flatMap(({ key: [own], name: child }) => {
      const isDeletable =
        db
          .prepare(
            "SELECT 1 FROM pragma_table_info(?) WHERE name = 'deleted_at'"
          )
          .get(child) !== undefined;
      return (
        db
          .prepare(
            `SELECT "from" AS "column", "table" AS parent FROM pragma_foreign_key_list(?)`
          )
          .all(child) as { column: string; parent: string }[]
      ).map(({ column, parent }) => ({
        child,
        column,
        parent,
        own: own as string,
        isDeletable,
      }));
    });

  /** Marks the rows not marked yet; answers how many. */
  const mark = ([table, rows]: RowsOf): number => {
    const fresh = db
      .prepare(
        `SELECT r.id FROM (${rows}) r WHERE NOT ${isMarked(table, "r.id")}`
      )
      .all() as { id: string }[];
    markSample(
      data,
      table,
      fresh.map(({ id }) => id)
    );
    return fresh.length;
  };
  const deleted = keys
    .filter(({ isDeletable }) => isDeletable)
    .map(({ child, column, own, parent }): RowsOf => [
      child,
      `SELECT "${own}" AS id FROM "${child}" WHERE deleted_at IS NOT NULL AND ${isMarked(parent, `"${column}"`)}`,
    ]);
  untilNothingMoves([...GOES_TOO, ...TAKEN_BACK, ...deleted], mark);
  mark(EMPTY_MONTHS);

  const releases = [
    ...keys.map(({ child, column, own, parent }) =>
      unmark(
        parent,
        `SELECT c."${column}" FROM "${child}" c WHERE NOT ${isMarked(child, `c."${own}"`)}`
      )
    ),
    ...LINKS.map(([parent, needed]) => unmark(parent, needed)),
    ...BELONGINGS.map(([child, parent, link]) =>
      unmark(
        child,
        `SELECT c.id FROM ${child} c JOIN ${parent} p ON p.id = c.${link} WHERE NOT ${isMarked(parent, "p.id")}`
      )
    ),
  ].map((sql) => db.prepare(sql));
  untilNothingMoves(releases, (release) => Number(release.run().changes));
};

export { keepWhatIsUsed };
