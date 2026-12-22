import { createTestWorld } from "@handijitcom/engine-workforce-and-hr/testing";
import { describe, expect, it, onTestFinished } from "vitest";

const open = (day: string) => {
  let now = Date.parse(`${day}T09:00:00+03:00`);
  const world = createTestWorld({ now: () => now++ });
  onTestFinished(world.close);
  return world;
};
const count = (world: ReturnType<typeof open>, table: string, where = "1") =>
  world.read<{ n: number }>(
    `SELECT count(*) AS n FROM ${table} WHERE ${where}`
  )[0]?.n;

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
});
