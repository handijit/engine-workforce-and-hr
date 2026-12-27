// A page whose read is refused never opens: the data process answers each read the records' pages and
// drawers wait for, over the sample, again once everything that can end or be cancelled has, and once
// more after what can be taken back is.
import { ALL_RECORDS, shiftDay } from "@handijitcom/engine-workforce-and-hr";
import { createTestWorld } from "@handijitcom/engine-workforce-and-hr/testing";
import { expect, it, onTestFinished } from "vitest";

const TODAY = "2026-12-22";
const REASON = "Yanlış okundu";

it("answers the reads of every page whatever became of its record", () => {
  let now = Date.parse(`${TODAY}T09:00:00+03:00`);
  const world = createTestWorld({ now: () => now++, isWatched: false });
  onTestFinished(world.close);
  world.call("sample.load");
  const idsOf = (sql: string): readonly string[] =>
    world.read<{ id: string }>(sql).map(({ id }) => id);
  const staff = idsOf("SELECT id FROM employee_staff WHERE deleted_at IS NULL");
  const month = { from: shiftDay(TODAY, -31), to: TODAY };
  /** Why a read is refused; undefined when it is answered. */
  const refused = (channel: string, input: unknown): string | undefined => {
    try {
      world.call(channel, input);
      return undefined;
    } catch (error) {
      return `${channel} ${JSON.stringify(input)}: ${String(error)}`;
    }
  };
  const reads: readonly (readonly [string, unknown])[] = [
    ...staff.flatMap((id) => [
      ["leave.balance", { staff: id }] as const,
      ["attendance.limits", { day: TODAY, staff: id }] as const,
      ["attendance.month", { staff: id, period: "2026-12" }] as const,
      ["punches.list", { staff: id, ...month }] as const,
    ]),
    ...["2026-10", "2026-11", "2026-12"].map(
      (period) => ["timesheet.read", { period, department: null }] as const
    ),
    ["devices.status", undefined],
    ["punches.unknown.list", undefined],
    ["consent.status", undefined],
    ["dashboard.today", undefined],
    ...ALL_RECORDS.flatMap(({ channel = "" }) =>
      world
        .call<{ rows: { id: string }[] }>(`${channel}:list`, { limit: 100 })
        .rows.map(({ id }) => [`${channel}:get`, id] as const)
    ),
  ];
  /** The days a person's calendar has now: a file taken back leaves none of its own. */
  const daysNow = (): readonly (readonly [string, unknown])[] =>
    staff.flatMap((id) =>
      world
        .call<{ days: { day: string }[] }>("attendance.month", {
          staff: id,
          period: "2026-12",
        })
        .days.map(
          ({ day }) => ["attendance.staff-day", { staff: id, day }] as const
        )
    );
  const readAll = (): void => {
    const days = daysNow();
    expect(days.length).toBeGreaterThan(100);
    expect(
      [...reads, ...days]
        .map(([channel, input]) => refused(channel, input))
        .filter((why) => why !== undefined)
    ).toEqual([]);
  };
  expect(new Set(reads.map(([channel]) => channel)).size).toBeGreaterThan(17);
  readAll();

  /** Ends every one of them that can be ended. */
  const end = (channel: string, inputs: readonly object[]): void => {
    const why = inputs.map((input) => refused(channel, input));
    expect(why, channel).toContain(undefined);
  };
  end(
    "punches.void",
    idsOf(
      `SELECT id FROM entrycontrol_pass WHERE passed_at >= '${shiftDay(TODAY, -4)}' AND reverses_id IS NULL LIMIT 20`
    ).map((id) => ({ id, reason: REASON }))
  );
  end(
    "punches.import.undo",
    idsOf("SELECT id FROM workforce_punch_import").map((id) => ({ id }))
  );
  end(
    "staff.credential.stop",
    idsOf("SELECT id FROM entrycontrol_credential LIMIT 5").map((id) => ({
      id,
    }))
  );
  end(
    "staff.leave",
    staff.map((id) => ({ staff: id, leftOn: TODAY }))
  );
  readAll();

  const back = world.call<{ step: number }>("core.undo.peek");
  world.call("core.undo", { step: back.step });
  now += 86_400_000;
  end(
    "staff.return",
    staff.map((id) => ({ staff: id, hiredOn: shiftDay(TODAY, 1) }))
  );
  readAll();
}, 120_000);
