import { checkWorlds, runWorld } from "@handijitcom/engine-kit/testing";
import type { Invariant, WorldStep } from "@handijitcom/engine-kit/testing";
import { shiftDay } from "@handijitcom/engine-workforce-and-hr";
import type { WorkforceWorld } from "@handijitcom/engine-workforce-and-hr/sqlite";
import { createTestWorld } from "@handijitcom/engine-workforce-and-hr/testing";
import type { TestWorld } from "@handijitcom/engine-workforce-and-hr/testing";
import { describe, expect, it } from "vitest";

type World = {
  readonly host: TestWorld;
  readonly engine: WorkforceWorld;
  readonly clock: { now: number };
  readonly reader: string;
  readonly people: string[];
  /** What a reading was when it was first seen: it never changes (section 3.4.1). */
  readonly seen: Map<string, string>;
};
type Id = { readonly id: string };

const START = "2026-02-20";
const DAY_MS = 86_400_000;
const CARDS = ["101", "102", "103", "104", "105"];
const REASON = "Rastgele dünya";

const setup = (): World => {
  const clock = { now: Date.parse(`${START}T09:00:00+03:00`) };
  let engine: WorkforceWorld | undefined;
  const host = createTestWorld({
    now: () => clock.now++,
    sector: {
      operations: (opened) => {
        engine = opened;
        return {};
      },
    },
  });
  host.call("shifts.setup");
  host.call("leave.setup");
  host.call("devices.setup");
  const shifts = host.call<{ rows: Id[] }>("shifts.shift-type:list", {
    limit: 10,
  }).rows;
  host.call("shifts.schedule:save", {
    name: "Dönen",
    cycle_days: 4,
    anchor_on: "2026-01-01",
    days: [...shifts.map(({ id }) => ({ shift: id })), { shift: null }],
  });
  const schedules = host.call<{ rows: Id[] }>("shifts.schedule:list", {
    limit: 10,
  }).rows;
  return {
    host,
    engine: engine as WorkforceWorld,
    clock,
    reader: host.call<Id>("devices.point:save", {
      name: "Kapı",
      kind: "card_terminal",
      direction: "both",
    }).id,
    people: ["Ayşe", "Berk", "Can"].map(
      (name, index) =>
        host.call<Id>("staff.employee:save", {
          name,
          hired_on: "2024-02-25",
          card_code: CARDS[index],
          schedule: schedules[index % 2]?.id,
        }).id
    ),
    seen: new Map(),
  };
};

const pick = <T>(rows: readonly T[], draw: number): T =>
  rows[Math.floor(draw * rows.length)] as T;
const today = ({ clock }: World): string =>
  new Date(clock.now + 3 * 3_600_000).toISOString().slice(0, 10);
const someDay = (world: World, draw: number): string =>
  shiftDay(today(world), -Math.floor(draw * 20));
const someTime = (draw: number): string => {
  const minute = Math.floor(draw * 1440);
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
};

/** What succeeded at least once: a world that only refuses proves nothing. */
const done = new Set<string>();
const ask = ({ host }: World, channel: string, input?: unknown): unknown => {
  const answer = host.answer<{ ok: boolean; code?: string }>(channel, input);
  if (answer.ok) done.add(channel);
  return answer.ok ? "ok" : answer.code;
};
const all = <R>(
  { engine }: World,
  sql: string,
  ...params: (string | number)[]
): R[] => engine.data.db.prepare(sql).all(...params) as R[];
const one = (world: World, table: string, draw: number) =>
  pick(
    all<{ id: string; version: number }>(
      world,
      `SELECT id, version FROM ${table} WHERE deleted_at IS NULL ORDER BY id`
    ),
    draw
  );

type Draw = () => number;
type Step = {
  readonly name: string;
  readonly run: (world: World, draw: Draw) => unknown;
};

const STEPS: Step[] = [
  {
    name: "a day goes by",
    run: (world, draw) => {
      world.clock.now += Math.ceil(draw() * 6) * DAY_MS;
      return world.host.call("dashboard.today") !== null;
    },
  },
  {
    name: "a scan on an earlier day",
    run: (world, draw) => {
      const [on, card] = [
        shiftDay(someDay(world, draw()), -1),
        pick(CARDS, draw()),
      ];
      // Before the file was made it knows nobody's days.
      if (today(world) <= START) return "no day before";
      return world.engine.clock.at(
        on < START ? START : on,
        someTime(draw()),
        () => ask(world, "punches.screen.scan", { code: card })
      );
    },
  },
  {
    name: "a file",
    run: (world, draw) => {
      const lines = Array.from({ length: 12 }, () =>
        [
          pick(CARDS, draw()),
          someDay(world, draw()).split("-").reverse().join("."),
          someTime(draw()),
        ].join(";")
      );
      const file = world.host.call<{ token: string; mapping: object }>(
        "punches.import.read",
        {
          reader: world.reader,
          fileName: "okuma.csv",
          bytes: new TextEncoder().encode(
            ["Kart No;Tarih;Saat", ...lines].join("\r\n")
          ),
        }
      );
      return ask(world, "punches.import.commit", {
        reader: world.reader,
        token: file.token,
        mapping: file.mapping,
      });
    },
  },
  {
    name: "a file taken back",
    run: (world, draw) =>
      ask(world, "punches.import.undo", {
        id: one(world, "workforce_punch_import", draw())?.id ?? "yok",
      }),
  },
  {
    name: "a scan",
    run: (world, draw) =>
      ask(world, "punches.screen.scan", { code: pick(CARDS, draw()) }),
  },
  {
    name: "a reading by hand",
    run: (world, draw) =>
      ask(world, "punches.manual.add", {
        staff: pick(world.people, draw()),
        day: someDay(world, draw()),
        time: someTime(draw()),
        way: draw() < 0.5 ? "in" : "out",
        reason: REASON,
      }),
  },
  {
    name: "a reading voided",
    run: (world, draw) =>
      ask(world, "punches.void", {
        id: one(world, "entrycontrol_pass", draw())?.id ?? "yok",
        reason: REASON,
      }),
  },
  {
    name: "an unknown card",
    run: (world, draw) => {
      const codes = world.host.call<{ code: string }[]>("punches.unknown.list");
      return ask(world, "punches.unknown.assign", {
        code: pick(codes, draw())?.code ?? "yok",
        staff: pick(world.people, draw()),
      });
    },
  },
  {
    name: "a leave",
    run: (world, draw) => {
      const from = someDay(world, draw());
      return ask(world, "leave.leave:save", {
        staff: pick(world.people, draw()),
        type: one(world, "workforce_leave_type", draw())?.id,
        starts_on: from,
        ends_on: shiftDay(from, Math.floor(draw() * 5)),
        unit: "day",
      });
    },
  },
  {
    name: "a leave removed",
    run: (world, draw) =>
      ask(
        world,
        "leave.leave:remove",
        one(world, "workforce_leave", draw()) ?? { id: "yok", version: 1 }
      ),
  },
  {
    name: "a pattern",
    run: (world, draw) =>
      ask(world, "shifts.assign", {
        staff: [pick(world.people, draw())],
        schedule: one(world, "workforce_schedule", draw())?.id,
        startsOn: someDay(world, draw()),
      }),
  },
  {
    name: "a single day",
    run: (world, draw) => {
      const day = someDay(world, draw());
      return ask(world, "shifts.override", {
        staff: [pick(world.people, draw())],
        from: day,
        to: day,
        shiftType:
          draw() < 0.4 ? null : one(world, "workforce_shift_type", draw())?.id,
      });
    },
  },
  {
    name: "a holiday",
    run: (world, draw) =>
      ask(world, "shifts.holiday:save", {
        day: someDay(world, draw()),
        name: "Tatil",
        kind: "official",
      }),
  },
  {
    name: "a day accepted",
    run: (world, draw) => {
      const { rows } = world.host.call<{
        rows: { staff: string; day: string; open: string[] }[];
      }>("attendance.issues", {});
      const row = pick(rows, draw());
      return ask(world, "attendance.issues.accept", {
        staff: row?.staff ?? "yok",
        day: row?.day ?? START,
        issues: row?.open ?? ["single_punch"],
        reason: REASON,
      });
    },
  },
  {
    name: "a month closed",
    run: (world) => {
      const period = "2026-02";
      const { rows } = world.host.call<{
        rows: { staff: string; day: string; open: string[] }[];
      }>("attendance.issues", { to: "2026-02-28", limit: 500 });
      for (const { day, open, staff } of rows)
        ask(world, "attendance.issues.accept", {
          staff,
          day,
          issues: open,
          reason: REASON,
        });
      return [
        ask(world, "timesheet.calculate", { period }),
        ask(world, "timesheet.approve", { period }),
      ];
    },
  },
  {
    name: "a month opened",
    run: (world) =>
      ask(world, "timesheet.unlock", { period: "2026-02", reason: REASON }),
  },
  {
    name: "a person leaves",
    run: (world, draw) =>
      draw() < 0.7
        ? "stays"
        : ask(world, "staff.leave", {
            staff: pick(world.people, draw()),
            leftOn: someDay(world, draw() / 4),
          }),
  },
  {
    name: "a person comes back",
    run: (world, draw) =>
      ask(world, "staff.return", {
        staff: pick(world.people, draw()),
        hiredOn: "2024-02-25",
      }),
  },
  {
    name: "undo",
    run: (world) =>
      ask(world, "core.undo", {
        step:
          world.host.call<{ step: number } | null>("core.undo.peek")?.step ?? 0,
      }),
  },
];

const DAYS = `SELECT staff_id, day, shift_type_id, planned_start, planned_end, first_in, last_out,
  worked_min, late_min, early_min, missing_min, overtime_min, night_min, status, day_code,
  issues_json FROM workforce_day ORDER BY staff_id, day`;

const none = (world: World, sql: string): string[] =>
  all<Record<string, unknown>>(world, sql).map((row) => JSON.stringify(row));

const INVARIANTS: Invariant<World>[] = [
  {
    name: "a reading never changes (3.4.1)",
    check: (world) => {
      const problems: string[] = [];
      for (const row of all<Record<string, unknown> & Id>(
        world,
        "SELECT * FROM entrycontrol_pass"
      )) {
        const text = JSON.stringify({
          ...row,
          reversed_by: null,
          updated_at: null,
          version: null,
        });
        const before = world.seen.get(row.id);
        if (before !== undefined && before !== text) problems.push(row.id);
        world.seen.set(row.id, text);
      }
      const { n } = all<{ n: number }>(
        world,
        "SELECT count(*) AS n FROM entrycontrol_pass"
      )[0] as { n: number };
      return n === world.seen.size ? problems : ["a reading is gone"];
    },
  },
  {
    name: "one pattern a day (3.4.2)",
    check: (world) =>
      none(
        world,
        `SELECT a.id FROM workforce_schedule_assignment a JOIN workforce_schedule_assignment b
          ON b.staff_id = a.staff_id AND b.id > a.id AND b.deleted_at IS NULL
            AND b.starts_on <= coalesce(a.ends_on, '9999') AND a.starts_on <= coalesce(b.ends_on, '9999')
          WHERE a.deleted_at IS NULL`
      ),
  },
  {
    name: "the days are what the rest says (3.4.3)",
    check: (world) => {
      world.host.call("dashboard.today");
      const before = none(world, DAYS);
      world.engine.days.rebuild(null, "2026-01-28", today(world));
      const after = none(world, DAYS);
      return before
        .filter((row) => !after.includes(row))
        .concat(after.filter((row) => !before.includes(row)));
    },
  },
  {
    name: "today knows everybody, and nothing is known of tomorrow",
    check: (world) => {
      world.host.call("dashboard.today");
      const on = today(world);
      const missing = all<{ name: string }>(
        world,
        `SELECT name FROM employee_staff s WHERE deleted_at IS NULL AND hired_on <= ?
          AND (left_on IS NULL OR left_on >= ?) AND NOT EXISTS (
            SELECT 1 FROM workforce_day d WHERE d.staff_id = s.id AND d.day = ?)`,
        on,
        on,
        on
      ).map(({ name }) => `${name} is not in ${on}`);
      const ahead = all<{ day: string }>(
        world,
        `SELECT DISTINCT day FROM workforce_day WHERE day > ? AND NOT EXISTS (
          SELECT 1 FROM workforce_period p WHERE p.period = substr(day, 1, 7)
            AND p.status IN ('approved', 'locked') AND p.deleted_at IS NULL)`,
        on
      ).map(({ day }) => `${day} is worked out on ${on}`);
      return [...missing, ...ahead];
    },
  },
  {
    name: "a card is one person's, and nobody's who left (3.4.4)",
    check: (world) => [
      ...none(
        world,
        `SELECT code_key FROM entrycontrol_credential WHERE active = 1 AND deleted_at IS NULL
          GROUP BY code_key HAVING count(*) > 1`
      ),
      ...none(
        world,
        `SELECT p.id FROM entrycontrol_pass p JOIN employee_staff s ON s.id = p.subject_id
          WHERE p.source <> 'manual' AND p.reversed_by IS NULL AND p.reverses_id IS NULL
            AND s.left_on IS NOT NULL AND p.created_at > s.updated_at
            AND date(p.passed_at, '+3 hours') > s.left_on`
      ),
    ],
  },
  {
    name: "a closed month is its approval (3.4.5)",
    check: (world) => {
      const [period] = all<Id & { approval_no: number }>(
        world,
        "SELECT id, approval_no FROM workforce_period WHERE status IN ('approved', 'locked')"
      );
      if (period === undefined) return [];
      return all<{ staff_id: string; days_json: string }>(
        world,
        `SELECT staff_id, days_json FROM workforce_period_line WHERE period_id = ? AND approval_no = ?`,
        period.id,
        period.approval_no
      ).flatMap(({ days_json, staff_id }) => {
        const days = all<{ day: string; day_code: string }>(
          world,
          "SELECT day, day_code FROM workforce_day WHERE staff_id = ? AND day LIKE '2026-02-%'",
          staff_id
        );
        const letters = JSON.parse(days_json) as string[];
        return days
          .filter(
            ({ day, day_code }) =>
              letters[Number(day.slice(8)) - 1] !== day_code
          )
          .map(({ day }) => `${staff_id} ${day}`);
      });
    },
  },
  {
    name: "what is left is the rights less the days used (3.4.7)",
    check: (world) =>
      world.people.flatMap((staff) => {
        const balance = world.host.call<{
          right: number;
          used: number;
          left: number;
        }>("leave.balance", { staff });
        const [sum] = all<{ rights: number; used: number }>(
          world,
          `SELECT (SELECT coalesce(sum(days), 0) FROM workforce_leave_entitlement
              WHERE staff_id = ?1 AND deleted_at IS NULL) AS rights,
            (SELECT coalesce(sum(l.work_days), 0) FROM workforce_leave l
              JOIN workforce_leave_type y ON y.id = l.leave_type_id AND y.annual = 1
              WHERE l.staff_id = ?1 AND l.deleted_at IS NULL) AS used`,
          staff
        );
        return balance.left === (sum?.rights ?? 0) - (sum?.used ?? 0)
          ? []
          : [staff];
      }),
  },
  {
    name: "the journal is whole",
    check: ({ engine }) =>
      engine.data.journal.verify().ok ? [] : ["the journal is broken"],
  },
];

const run = (steps: readonly WorldStep[], log?: (line: string) => void) =>
  runWorld<World>({
    steps,
    setup,
    exec: (world, { draws, op }) => {
      let next = 0;
      return STEPS.find(({ name }) => name === op)?.run(
        world,
        () => draws[next++ % draws.length] as number
      );
    },
    invariants: INVARIANTS,
    teardown: ({ host }) => {
      host.close();
    },
    ...(log === undefined ? {} : { log }),
  });

describe("random worlds (engine document section 3.4)", () => {
  it("hold in 200 of them", () => {
    expect(
      checkWorlds({
        seeds: Array.from({ length: 200 }, (_, index) => index + 1),
        length: 18,
        draws: 40,
        // A month is opened only after one was closed: drawn twice as often.
        ops: [...STEPS.map(({ name }) => name), "a month opened"],
        run,
      })
    ).toEqual([]);
    expect([...done].sort()).toEqual([
      "attendance.issues.accept",
      "core.undo",
      "leave.leave:remove",
      "leave.leave:save",
      "punches.import.commit",
      "punches.import.undo",
      "punches.manual.add",
      "punches.screen.scan",
      "punches.unknown.assign",
      "punches.void",
      "shifts.assign",
      "shifts.holiday:save",
      "shifts.override",
      "staff.leave",
      "staff.return",
      "timesheet.approve",
      "timesheet.calculate",
      "timesheet.unlock",
    ]);
  }, 600_000);
});
