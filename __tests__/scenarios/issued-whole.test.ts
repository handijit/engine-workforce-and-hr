// A paper is kept in the step that issues it: a step cut off on the way (a fault, the power) leaves
// neither the record nor the paper behind.
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it } from "vitest";

import { createOffice, line } from "../support/office";
import type { Office } from "../support/office";

const databaseOf = (folder: string): DatabaseSync =>
  new DatabaseSync(join(folder, "data.sqlite"));

/** Every row of every table but the search index's own, as text. */
const rowsOf = (db: DatabaseSync): Record<string, string> =>
  Object.fromEntries(
    (
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE '%VIRTUAL%' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_fts_%'"
        )
        .all() as { name: string }[]
    ).map(({ name }) => [
      name,
      JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all()),
    ])
  );

/** What the disk holds: a copy of the file and its journal, opened as after a power cut. */
const onDisk = (office: Office): Record<string, string> => {
  const copy = mkdtempSync(join(tmpdir(), "cut-"));
  cpSync(join(office.directory, "data"), copy, { recursive: true });
  const db = databaseOf(copy);
  try {
    return rowsOf(db);
  } finally {
    db.close();
    rmSync(copy, { recursive: true });
  }
};

/** Runs `step` with the paper's row refused; answers what the disk held at that moment. */
const cutOff = (
  office: Office,
  step: () => unknown
): Record<string, string> => {
  const { raw } = office.engine.db;
  let seen: Record<string, string> | undefined;
  raw.function("cut_off", { directOnly: false }, () => {
    seen = onDisk(office);
    return 1;
  });
  raw.exec(
    `CREATE TEMP TRIGGER cut BEFORE INSERT ON main.doctemplate_print
     BEGIN SELECT cut_off(); SELECT RAISE(ABORT, 'cut off'); END`
  );
  expect(step).toThrow("cut off");
  raw.exec("DROP TRIGGER cut");
  return seen as Record<string, string>;
};

/** The tables that hold something else. */
const changedIn = (
  was: Record<string, string>,
  now: Record<string, string>
): string[] => Object.keys(was).filter((table) => was[table] !== now[table]);

it("leaves nothing of a month approved or of readings destroyed halfway", () => {
  const office = createOffice("2026-03-31");
  const person = office.person("Ayşe Kaya", { hired_on: "2026-03-30" });
  office.take(office.terminal(), [
    ...line(person["card_code"], "2026-03-30", "08:00", "17:00"),
    ...line(person["card_code"], "2026-03-31", "08:00", "17:00"),
  ]);
  const steps = [
    ["2026-05-02", "timesheet.approve", { period: "2026-03" }],
    ["2028-05-02", "consent.retention.purge", { periods: ["2026-03"] }],
  ] as const;
  office.at("2026-05-02");
  office.call("timesheet.calculate", { period: "2026-03" });
  for (const [day, channel, input] of steps) {
    office.at(day);
    // The new day's own upkeep runs before any operation, apart from it.
    office.call("dashboard.today");
    const was = onDisk(office);
    const seen = cutOff(office, () => office.call(channel, input));
    expect(changedIn(was, seen)).toEqual([]);
    expect(changedIn(was, onDisk(office))).toEqual([]);
    // The step goes through once nothing stands in its way.
    office.call(channel, input);
  }
});
