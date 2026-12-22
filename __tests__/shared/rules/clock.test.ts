import {
  dayOf,
  daysIn,
  dayStart,
  durationText,
  instantOf,
  minuteOf,
  overlap,
  shiftDay,
  timeOf,
  weekdayOf,
} from "@handijitcom/engine-workforce-and-hr";
import { describe, expect, it } from "vitest";

describe("the company's clock in minutes", () => {
  it("reads an instant three hours ahead of UTC, summer and winter", () => {
    for (const day of ["2026-01-15", "2026-07-15"]) {
      const minute = minuteOf(`${day}T21:30:59.000Z`);
      expect([dayOf(minute), timeOf(minute)]).toEqual([
        shiftDay(day, 1),
        "00:30",
      ]);
      expect(instantOf(minute)).toBe(`${day}T21:30:00.000Z`);
    }
  });

  it("walks days over the end of a month and a leap day", () => {
    expect(daysIn("2028-02-28", "2028-03-01")).toEqual([
      "2028-02-28",
      "2028-02-29",
      "2028-03-01",
    ]);
    expect(daysIn("2026-03-02", "2026-03-01")).toEqual([]);
  });

  it("knows the day of the week, before 1970 too", () => {
    expect(weekdayOf("2026-03-02")).toBe(1);
    expect(weekdayOf("2026-03-08")).toBe(7);
    expect(weekdayOf("1969-12-31")).toBe(3);
  });

  it("measures what two spans share and says a length", () => {
    expect(overlap(0, 10, 5, 20)).toBe(5);
    expect(overlap(0, 10, 10, 20)).toBe(0);
    expect(dayStart("1970-01-02")).toBe(1440);
    expect(durationText(485)).toBe("8:05");
    expect(durationText(-61)).toBe("-1:01");
  });
});
