import { packJournal } from "@handijitcom/data/sqlite";
import type { WorkforceWorld } from "@handijitcom/engine-workforce-and-hr/sqlite";
import { createTestWorld } from "@handijitcom/engine-workforce-and-hr/testing";
import type {
  TestWorld,
  TestWorldOptions,
} from "@handijitcom/engine-workforce-and-hr/testing";
import { onTestFinished } from "vitest";

type Id = { readonly id: string };
type Row = Record<string, unknown> & Id & { readonly version: number };

/** A small office on a clock the test sets: every step as its screen makes it. */
type Office = TestWorld & {
  readonly engine: WorkforceWorld;
  readonly now: () => number;
  /** Moves the clock, on the wall of the company. */
  readonly at: (day: string, time?: string) => void;
  readonly save: (channel: string, values: object, row?: Row) => Row;
  readonly rows: (
    channel: string,
    filters?: object,
    search?: string
  ) => readonly Row[];
  readonly shift: (name: string) => string;
  /** A person, by default from January with a card, in the ready pattern. */
  readonly person: (name: string, values?: object) => Row;
  /** A card terminal. */
  readonly terminal: (name?: string, direction?: string) => string;
  /** Reads a file's text through the wizard's three steps. */
  readonly take: (
    reader: string,
    lines: readonly string[] | string,
    fileName?: string
  ) => {
    readonly id: string;
    readonly added: number;
    readonly duplicates: number;
    readonly unknown: number;
    readonly closed: number;
    readonly errorCount: number;
  };
  readonly open: (
    reader: string,
    lines: readonly string[] | string,
    fileName?: string
  ) => {
    readonly token: string;
    readonly mapping: Record<string, number | null>;
    readonly headers: string[];
    readonly isTaken: boolean;
    readonly rows: number;
  };
  readonly day: (staff: string, day: string) => Record<string, unknown>;
  readonly leaveType: (code: string) => string;
  /** Leaves everything written so far in the packed journal, half a year on. */
  readonly pack: () => void;
  /** Takes the last step back, as "Geri al" does while its message is the last. */
  readonly undo: () => string;
};

const DAY = 86_400_000;
const HEADER = "Kart No;Tarih;Saat";

/**
 * An office without a public holiday, whatever the day it opens on: a test writes the ones it is
 * about. `hasHolidays` leaves those a new file starts with.
 */
const createOffice = (
  start = "2026-04-01",
  {
    hasHolidays = false,
    ...options
  }: TestWorldOptions & { readonly hasHolidays?: boolean } = {}
): Office => {
  let now = Date.parse(`${start}T06:00:00+03:00`);
  let engine: WorkforceWorld | undefined;
  const world = createTestWorld({
    now: () => now++,
    sector: {
      operations: (opened) => {
        engine = opened;
        return {};
      },
    },
    ...options,
  });
  onTestFinished(world.close);
  const save: Office["save"] = (channel, values, row) =>
    world.call<Row>(
      `${channel}:save`,
      row === undefined
        ? values
        : { id: row.id, version: row.version, ...values }
    );
  const rows: Office["rows"] = (channel, filters = {}, search = "") =>
    world.call<{ rows: Row[] }>(`${channel}:list`, {
      search,
      filters,
      limit: 100,
    }).rows;
  world.call("shifts.setup");
  if (!hasHolidays)
    for (const { id, version } of rows("shifts.holiday"))
      world.call("shifts.holiday:remove", { id, version });
  world.call("leave.setup");
  world.call("devices.setup");
  let cards = 1000;
  const open: Office["open"] = (reader, lines, fileName = "okuma.csv") =>
    world.call("punches.import.read", {
      reader,
      fileName,
      bytes: new TextEncoder().encode(
        typeof lines === "string" ? lines : [HEADER, ...lines].join("\r\n")
      ),
    });
  return {
    ...world,
    get engine() {
      return engine as WorkforceWorld;
    },
    now: () => now,
    at: (day, time = "09:00") => {
      now = Date.parse(`${day}T${time}:00+03:00`);
    },
    save,
    rows,
    shift: (name) =>
      rows("shifts.shift-type").find((row) => row["name"] === name)
        ?.id as string,
    person: (name, values = {}) =>
      save("staff.employee", {
        name,
        hired_on: "2026-01-05",
        card_code: String(++cards),
        schedule: rows("shifts.schedule")[0]?.id,
        ...values,
      }),
    terminal: (name = "Kapı", direction = "both") =>
      save("devices.point", { name, kind: "card_terminal", direction }).id,
    open,
    take: (reader, lines, fileName) => {
      const { mapping, token } = open(reader, lines, fileName);
      const input = { reader, token, mapping };
      const seen = world.call("punches.import.preview", input);
      const taken = world.call<ReturnType<Office["take"]>>(
        "punches.import.commit",
        input
      );
      const count = Object.fromEntries(
        Object.entries(taken).filter(([key]) => key !== "id")
      );
      if (JSON.stringify(seen) !== JSON.stringify(count))
        throw new Error(
          `The preview said ${JSON.stringify(seen)}, the import did ${JSON.stringify(count)}`
        );
      return taken;
    },
    day: (staff, day) =>
      world.call<{ row: Record<string, unknown> }>("attendance.staff-day", {
        staff,
        day,
      }).row,
    pack: () => {
      const { data } = engine as WorkforceWorld;
      now += 100 * DAY;
      data.transaction(() => {
        for (let count = 0; count < 2500; count += 1)
          data.journal.event({
            type: "test.filler",
            table: "workforce_setting",
            rowId: "filler",
          });
      });
      now += 100 * DAY;
      if (
        packJournal(data.db, data.transaction, {
          before: data.now(),
          limit: 100,
        }) === 0
      )
        throw new Error("Nothing was packed");
    },
    undo: () => {
      const last = world.call<{ step: number }>("core.undo.peek");
      return world.call<{ label: string }>("core.undo", { step: last.step })
        .label;
    },
    leaveType: (code) =>
      rows("leave.type").find((row) => row["code"] === code)?.id as string,
  };
};

/** The lines of a day's readings of a card. */
const line = (card: unknown, day: string, ...times: string[]): string[] =>
  times.map(
    (time) => `${String(card)};${day.split("-").reverse().join(".")};${time}`
  );

export type { Office, Row };
export { createOffice, line };
