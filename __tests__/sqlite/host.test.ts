import {
  defineSectorModule,
  migrateModules,
} from "@handijitcom/engine-kit/sqlite";
import {
  MODULE_LIST,
  defineWorkforceProgram,
} from "@handijitcom/engine-workforce-and-hr";
import {
  createWorkforceDataHost,
  WORKFORCE_MIGRATION_CHAIN,
  WORKFORCE_TABLES,
} from "@handijitcom/engine-workforce-and-hr/sqlite";
import { createTestWorld } from "@handijitcom/engine-workforce-and-hr/testing";
import type { TestWorldOptions } from "@handijitcom/engine-workforce-and-hr/testing";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, onTestFinished } from "vitest";

const open = (options: TestWorldOptions = {}) => {
  const world = createTestWorld(options);
  onTestFinished(world.close);
  return world;
};

describe("the migration chain", () => {
  it("makes every declared table and changes nothing the second time", () => {
    const db = new DatabaseSync(":memory:");
    migrateModules(db, WORKFORCE_MIGRATION_CHAIN);
    const made = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name GLOB 'workforce_*'"
      )
      .all()
      .map((row) => String(row["name"]));
    expect(made.sort()).toEqual(
      [...WORKFORCE_TABLES.map(({ name }) => name), "workforce_schema"].sort()
    );
    expect(
      migrateModules(db, WORKFORCE_MIGRATION_CHAIN).every(
        ({ from, to }) => from === to
      )
    ).toBe(true);
  });

  it("keeps the overtime rule each month of an older file was approved by", () => {
    const db = new DatabaseSync(":memory:");
    const to = (steps: number): void => {
      migrateModules(
        db,
        WORKFORCE_MIGRATION_CHAIN.map((module) =>
          module.name === "workforce"
            ? { ...module, steps: module.steps.slice(0, steps) }
            : module
        )
      );
    };
    to(2);
    const common = "'2026-03-01T09:00:00.000Z', '2026-03-01T09:00:00.000Z', 1";
    db.exec(`INSERT INTO workforce_setting (id, created_at, updated_at, version, key, value_json)
      VALUES ('${randomUUID()}', ${common}, 'attendance.overtimeNeedsApproval', 'true')`);
    for (const [month, status] of [
      ["2026-01", "locked"],
      ["2026-02", "approved"],
      ["2026-03", "open"],
    ] as const)
      db.exec(`INSERT INTO workforce_period (id, created_at, updated_at, version, period, status)
        VALUES ('${randomUUID()}', ${common}, '${month}', '${status}')`);
    // A day of each month, worked out before the rule was kept with it.
    for (const month of ["2026-01", "2026-02", "2026-03"])
      db.exec(`INSERT INTO workforce_day (staff_id, day, worked_min, late_min, early_min, missing_min,
          overtime_min, night_min, status, day_code, issues_json, computed_at)
        VALUES ('a', '${month}-05', 0, 0, 0, 0, 60, 0, 'present', 'X', '[]', '2026-03-01T09:00:00.000Z')`);
    to(3);
    // Between the two upgrades the company lets its overtime count by itself.
    db.exec("UPDATE workforce_setting SET value_json = 'false'");
    to(4);
    expect(
      db
        .prepare(
          "SELECT needs_approval AS rule FROM workforce_day ORDER BY day"
        )
        .all()
        .map(({ rule }) => rule)
    ).toEqual([1, 1, 0]);
    // What the rules said before is not known, and nothing is made up.
    expect(db.prepare("SELECT * FROM workforce_rule_past").all()).toEqual([]);
  });
});

describe("the data process", () => {
  it("asks for the first start once and keeps its answer over a restart", () => {
    const world = open();
    expect(world.call("shell.firstRun")).toMatchObject({
      due: true,
      company: { name: "Örnek İşletme" },
    });
    world.call("shell.firstRun.done");
    world.restart();
    expect(world.call("shell.firstRun")).toMatchObject({ due: false });
  });

  it("keeps a setting under its version", () => {
    const world = open();
    world.call("core.settings.save", { key: "shell.zoom", value: 2 });
    expect(world.call("core.settings.get", { keys: ["shell.zoom"] })).toEqual({
      "shell.zoom": { value: 2, version: 1 },
    });
    expect(
      world.refusal("core.settings.save", {
        key: "shell.zoom",
        value: 3,
        version: 7,
      })
    ).toBe("VERSION_CONFLICT");
  });

  it("loads and removes the sector's sample", () => {
    const world = open({
      sector: {
        sample: (call) => {
          call("core.settings.save", { key: "sample.note", value: "örnek" });
        },
      },
    });
    const note = (): unknown =>
      world.call<Record<string, { value: unknown }>>("core.settings.get", {
        keys: ["sample.note"],
      })["sample.note"]?.value;
    // A setting is no record: it is not counted, and goes with the sample all the same.
    expect(world.call("sample.load")).toEqual({ rows: 0 });
    expect(note()).toBe("örnek");
    world.call("sample.clear");
    expect(note()).toBeNull();
  });

  it("answers the reports, the search and the transfer", () => {
    const world = open({ now: () => Date.parse("2026-12-22T09:00:00Z") });
    expect(world.call("dashboard.report.list")).toBeInstanceOf(Array);
    expect(world.call("shell.search", { text: "yok" })).toEqual([]);
    expect(world.call("transfer.export.tables")).toBeInstanceOf(Array);
    expect(
      world.refusal("outputs.render", { output: "yok", record: "1" })
    ).toBe("NOT_FOUND");
    expect(world.refusal("outputs.merge", { items: [] })).toBe("INVALID");
    expect(
      world.refusal("outputs.merge", {
        items: [{ output: "yok", record: "1" }],
      })
    ).toBe("NOT_FOUND");
  });

  it("throws a refusal with its fields: a test that fails says why", () => {
    const world = open();
    expect(() => world.call("outputs.merge", { items: [] })).toThrow(
      /^outputs\.merge: .+ items: .+/
    );
    const broken = open({
      sector: { sample: (call) => call("outputs.merge", { items: [] }) },
    });
    // Which step of the sample stopped it.
    expect(() => broken.call("sample.load")).toThrow(/"outputs\.merge"/);
  });

  it("refuses the operations of a module the program lacks", () => {
    const world = open({
      program: defineWorkforceProgram({
        id: "az",
        name: "Az",
        glyph: "program-frame",
        modules: MODULE_LIST.filter((module) => module !== "dashboard"),
      }),
    });
    expect(world.refusal("dashboard.report.list")).toBe("ENGINE_MODULE_OFF");
  });

  it("takes a sector's tables and operations", () => {
    const world = open({
      sector: {
        modules: [
          defineSectorModule("deneme", {
            tables: [],
            steps: ["CREATE TABLE paket_deneme_not (id TEXT PRIMARY KEY);"],
          }),
        ],
        operations: ({ clock }) => ({ "sector.today": () => clock.today() }),
      },
    });
    expect(world.call("sector.today")).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(world.read("SELECT id FROM paket_deneme_not")).toEqual([]);
  });

  it("keeps the engine's settings inside their limits", () => {
    const world = open();
    for (const [key, value] of [
      ["punches.dedupMinutes", 61],
      ["attendance.nightStart", "25:00"],
      ["attendance.overtimeNeedsApproval", "evet"],
      ["consent.retentionMonths", 0],
      ["devices.silentHours", 1.5],
    ])
      expect(world.refusal("core.settings.save", { key, value })).toBe(
        "INVALID"
      );
  });

  it("prints an output under the company's letterhead", () => {
    const world = open({
      company: "Demir Ticaret",
      sector: {
        operations: ({ outputs }) => {
          outputs.register({
            code: "deneme",
            layouts: {
              A5: {
                key: "deneme",
                name: "Deneme",
                kind: "receipt",
                paper: "A5",
                source: "{{> letterhead}}<p>{{note}}</p>",
              },
            },
            title: () => "Deneme",
            data: (record, company) => ({
              company,
              document: { title: "DENEME", subtitle: "" },
              note: `Kayıt ${record}`,
            }),
          });
          return {
            "sector.saved": () => ({ ok: true, row: { id: "7" } }),
            "sector.none": () => null,
            "sector.count": () => ({ ok: true, rows: 2 }),
          };
        },
      },
    });
    const { html } = world.call<{ html: string }>("outputs.render", {
      output: "deneme",
      record: "12",
    });
    expect(html).toContain("Demir Ticaret");
    expect(html).toContain("Kayıt 12");
    // A record's save answers its row, a value of its own is answered as it is.
    expect(world.call("sector.saved")).toEqual({ id: "7" });
    expect(world.call("sector.none")).toBeNull();
    expect(world.call("sector.count")).toEqual({ ok: true, rows: 2 });
    expect(world.refusal("sector.none")).toBeUndefined();
  });

  it("says why a file does not open", () => {
    const broken = defineSectorModule("deneme", {
      tables: [],
      steps: ["BU SQL DEĞİL"],
    });
    expect(() => createTestWorld({ sector: { modules: [broken] } })).toThrow();
  });

  it("throws a fault with its code", () => {
    const world = open();
    expect(() => world.call("no.such.operation")).toThrow();
    world.call("core.settings.save", { key: "a", value: 1 });
    expect(() =>
      world.call("core.settings.save", { key: "a", value: 1, version: 9 })
    ).toThrow(/core\.settings\.save/);
  });

  it("answers a program that watches nothing", () => {
    const directory = mkdtempSync(join(tmpdir(), "workforce-host-"));
    const host = createWorkforceDataHost({
      program: defineWorkforceProgram({
        id: "deneme",
        name: "Deneme",
        glyph: "program-frame",
      }),
      stylesheet: "",
    });
    onTestFinished(() => {
      host.close();
      rmSync(directory, { recursive: true, force: true });
    });
    host.answer(1, {
      type: "init",
      dataDirectory: join(directory, "data"),
      backupDirectory: join(directory, "backups"),
    });
    expect(
      host.answer(2, {
        type: "op",
        channel: "shell.firstRun",
        input: undefined,
        actorId: null,
      })
    ).toMatchObject({ ok: true, result: { ok: true, value: { due: true } } });
  });

  it("fails a test whose operation writes outside a transaction, not one that breaks", () => {
    const world = open({
      sector: {
        operations: ({ db }) => ({
          "sector.torn": () => {
            db.raw.exec("UPDATE data_company SET name = 'Yarım'");
            return null;
          },
          "sector.broken": () => {
            throw new TypeError("bozuk");
          },
        }),
      },
    });
    expect(() => world.call("sector.torn")).toThrow(
      "sector.torn writes outside a transaction: data_company"
    );
    expect(() => world.call("sector.broken")).toThrow(
      expect.not.objectContaining({
        message: expect.stringContaining("transaction") as string,
      }) as Error
    );
    // The next operation is judged by itself.
    expect(world.call("shell.firstRun")).toMatchObject({ due: true });
  });
});
