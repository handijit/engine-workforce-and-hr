import { createTestWorld } from "@handijitcom/engine-workforce-and-hr/testing";
import { describe, expect, it, onTestFinished } from "vitest";

const open = (day: string, time = "09:00") => {
  let now = Date.parse(`${day}T${time}:00+03:00`);
  const world = createTestWorld({ now: () => now++ });
  onTestFinished(world.close);
  return world;
};
const count = (world: ReturnType<typeof open>, table: string, where = "1") =>
  world.read<{ n: number }>(
    `SELECT count(*) AS n FROM ${table} WHERE ${where}`
  )[0]?.n;

type Counts = Readonly<Record<string, number>>;

describe("the sample (engine document section 10)", () => {
  it.each(["2026-12-22", "2026-03-02", "2036-01-05"])(
    "loads on %s and goes back whole",
    (day) => {
      const world = open(day);
      world.call("sample.load");
      expect(count(world, "employee_department")).toBe(3);
      expect(count(world, "employee_staff")).toBe(25);
      expect(count(world, "entrycontrol_credential", "kind = 'qr'")).toBe(3);
      expect(count(world, "workforce_shift_type")).toBe(3);
      expect(count(world, "workforce_schedule")).toBe(2);
      expect(count(world, "workforce_leave")).toBe(6);
      expect(count(world, "entrycontrol_pass")).toBeGreaterThan(1500);
      const { total } = world.call<{ total: number }>("attendance.issues", {});
      expect(total).toBeGreaterThan(5);
      expect(total).toBeLessThan(60);
      // Nobody is away for the years before the file, and a day away is an exception.
      const absent = count(world, "workforce_day", "status = 'absent'");
      expect(absent).toBeGreaterThan(0);
      expect(absent).toBeLessThan(40);
      expect(
        count(world, "workforce_day", "status = 'present'")
      ).toBeGreaterThan(900);
      expect(
        world.call<{ code: string }[]>("punches.unknown.list")
      ).toMatchObject([{ code: "40777" }]);
      expect(world.call("sample.clear")).toBeTruthy();
      expect(count(world, "employee_staff")).toBe(0);
      expect(count(world, "entrycontrol_pass")).toBe(0);
      expect(count(world, "workforce_day")).toBe(0);
    },
    60_000
  );

  it.each(["2026-12-22", "2026-12-21", "2026-12-23", "2026-03-03"])(
    "shows everybody on Bugün and in Giriş çıkış on %s",
    (day) => {
      const world = open(day);
      world.call("sample.load");
      const { counts } = world.call<{ counts: Counts }>("dashboard.today");
      const { rows } = world.call<{ rows: { staff: string; state: string }[] }>(
        "attendance.day",
        { day }
      );
      expect(new Set(rows.map(({ staff }) => staff)).size).toBe(25);
      // Each person is in one box, or their shift has not begun yet.
      const waiting = rows.filter(
        ({ state }) =>
          !["present", "inside", "absent", "leave", "done"].includes(state)
      ).length;
      expect(counts["all"]).toBe(25);
      expect(
        (counts["came"] ?? 0) +
          (counts["absent"] ?? 0) +
          (counts["leave"] ?? 0) +
          waiting
      ).toBe(25);
    },
    60_000
  );

  it.each(["07:00", "09:00", "17:30", "23:00"])(
    "has no reader that brings nothing at %s",
    (time) => {
      const world = open("2026-12-22", time);
      world.call("sample.load");
      const { items } = world.call<{ items: { group: string }[] }>(
        "dashboard.today"
      );
      expect(items.filter(({ group }) => group === "reader")).toEqual([]);
      expect(
        world.call<{ counts: Counts }>("dashboard.today").counts["all"]
      ).toBe(25);
    },
    60_000
  );

  it("adds the holidays of every year a leave touches", () => {
    const world = open("2026-12-22");
    world.call("sample.load");
    // 01.01.2027 is a Friday and a holiday, the days after it are a weekend.
    expect(
      world.read<{ starts_on: string; ends_on: string; work_days: number }>(
        "SELECT starts_on, ends_on, work_days FROM workforce_leave WHERE ends_on > '2027'"
      )
    ).toEqual([
      { starts_on: "2027-01-01", ends_on: "2027-01-07", work_days: 4 },
    ]);
    const { items } = world.call<{ items: { group: string }[] }>(
      "dashboard.today"
    );
    expect(items.some(({ group }) => group === "holidays")).toBe(false);
  });
});
