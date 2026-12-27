// A company's file as the published Kartlı PDKS 1.0.4 left it opens with nothing lost. The fixture was
// written by that program's own packages (engine 2.1.1, domain-employee 1.7.1) through the engine's
// operations: two people, two imports, an approved month, a leave, a shift and a rule changed later.
// The JSON beside it is what 1.0.4 answered for the days and the months.
import { EMPLOYEE_SCHEMA_VERSION } from "@handijitcom/domain-employee/sqlite";
import { defineWorkforceProgram } from "@handijitcom/engine-workforce-and-hr";
import { createWorkforceDataHost } from "@handijitcom/engine-workforce-and-hr/sqlite";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";
import { expect, it, onTestFinished } from "vitest";

type Row = Record<string, unknown>;

const FIXTURE = resolve(
  import.meta.dirname,
  "../fixtures/kartli-pdks-1.0.4.sqlite.gz"
);
const SAID = JSON.parse(
  readFileSync(FIXTURE.replace(".sqlite.gz", ".json"), "utf8")
) as {
  readonly days: readonly { staff: string; day: string; row: Row }[];
  readonly timesheets: readonly { period: string; table: Row }[];
};
/** What the engine writes about itself at a start, not the company's records. */
const OWN = /_schema$|_fts|^sqlite_/;

/** Every table's rows by its name, in one order. */
const readAll = (file: string): Map<string, Row[]> => {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return new Map(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all()
        .map(({ name }) => String(name))
        .filter((name) => !OWN.test(name))
        .map((name) => [
          name,
          db.prepare(`SELECT * FROM "${name}" ORDER BY 1, 2`).all() as Row[],
        ])
    );
  } finally {
    db.close();
  }
};

it("opens the file of Kartlı PDKS 1.0.4 with every record and every answer", () => {
  const directory = mkdtempSync(join(tmpdir(), "workforce-published-"));
  const data = join(directory, "data");
  mkdirSync(data);
  const file = join(data, "data.sqlite");
  writeFileSync(file, gunzipSync(readFileSync(FIXTURE)));

  // The engine writes no staff account, but the table is rebuilt: a row in it must come through.
  const old = new DatabaseSync(file);
  const staff = String(SAID.days[0]?.staff);
  expect(
    old.prepare("SELECT version FROM employee_schema").get()?.["version"]
  ).toBe(4);
  old.exec(`INSERT INTO employee_ledger_entry
      (id, version, created_at, updated_at, staff_id, kind, date, month, amount, description)
    VALUES ('01a2b526-0000-7000-8000-000000000001', 1, '2026-01-20T09:00:00.000Z',
      '2026-01-20T09:00:00.000Z', '${staff}', 'advance', '2026-01-20', '2026-01', 50000, 'Avans')`);
  old.close();
  const before = readAll(file);
  expect(before.get("entrycontrol_pass")).toHaveLength(108);

  const host = createWorkforceDataHost({
    program: defineWorkforceProgram({
      id: "test",
      name: "Test",
      glyph: "program-frame",
    }),
    stylesheet: "",
    now: () => Date.parse("2026-02-11T09:30:00+03:00"),
  });
  onTestFinished(() => {
    host.close();
    rmSync(directory, { recursive: true, force: true });
  });
  expect(
    host.answer(1, {
      type: "init",
      dataDirectory: data,
      backupDirectory: join(directory, "backups"),
    })
  ).toMatchObject({ ok: true });

  const after = readAll(file);
  for (const [table, rows] of before) {
    // A column a step adds is not of the old file; everything the old file said is said still.
    const kept = (after.get(table) ?? []).map((row) =>
      Object.fromEntries(
        Object.keys(rows[0] ?? {}).map((column) => [column, row[column]])
      )
    );
    expect(kept.slice(0, rows.length), table).toEqual(rows);
  }
  const db = new DatabaseSync(file, { readOnly: true });
  expect(
    db.prepare("SELECT version FROM employee_schema").get()?.["version"]
  ).toBe(EMPLOYEE_SCHEMA_VERSION);
  expect(
    db
      .prepare(
        "SELECT amount, reversal_of, reversed_by FROM employee_ledger_entry"
      )
      .all()
  ).toEqual([{ amount: 50_000, reversal_of: null, reversed_by: null }]);
  expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  db.close();

  let id = 1;
  const ask = (channel: string, input: object): unknown => {
    const reply = host.answer(++id, {
      type: "op",
      channel,
      input,
      actorId: null,
    });
    const result = (reply.ok ? reply.result : reply) as Row;
    return "value" in result ? result["value"] : result;
  };
  const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
  for (const { staff: person, day, row } of SAID.days)
    expect(
      plain(ask("attendance.staff-day", { staff: person, day })),
      day
    ).toMatchObject({ row });
  for (const { period, table } of SAID.timesheets)
    expect(plain(ask("timesheet.read", { period })), period).toEqual(table);
});
