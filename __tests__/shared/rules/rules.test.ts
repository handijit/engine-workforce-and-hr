import {
  annualRight,
  anniversary,
  countLeaveDays,
  dedupe,
  dueRights,
  limitWarnings,
  nextRight,
  periodDays,
  periodOf,
  periodTotals,
  shiftPeriod,
  weekdayOf,
} from "@handijitcom/engine-workforce-and-hr";
import type {
  DayPlan,
  Holiday,
  PeriodDay,
} from "@handijitcom/engine-workforce-and-hr";
import { describe, expect, it } from "vitest";

import { planned, punch } from "../../support/day";

describe("repeated readings", () => {
  it("count once at the same reader inside the window", () => {
    const { kept, repeats } = dedupe(
      [
        punch("2026-03-02 08:00"),
        punch("2026-03-02 08:01"),
        punch("2026-03-02 08:01", { pointId: "gate" }),
        punch("2026-03-02 08:02"),
        punch("2026-03-02 08:03"),
      ],
      2
    );
    expect(kept.map(({ at, pointId }) => [at % 60, pointId])).toEqual([
      [0, "door"],
      [1, "gate"],
      [3, "door"],
    ]);
    expect(repeats).toHaveLength(2);
  });
});

describe("the days a leave takes", () => {
  const holidays: Record<string, Holiday> = {
    "2026-05-26": { kind: "half_day", halfFrom: "13:00" },
    "2026-05-27": { kind: "official", halfFrom: null },
    "2026-05-28": { kind: "official", halfFrom: null },
    "2026-05-29": { kind: "official", halfFrom: null },
  };
  const holidayOf = (day: string): Holiday | null => holidays[day] ?? null;

  it("leave out days off and holidays, count the eve (S05)", () => {
    const planOf = (day: string): DayPlan =>
      weekdayOf(day) > 5 ? { kind: "off" } : planned();
    expect(
      countLeaveDays("2026-05-25", "2026-06-03", { planOf, holidayOf })
    ).toBe(5);
  });

  it("rest on Sundays without a pattern", () => {
    expect(
      countLeaveDays("2026-03-02", "2026-03-08", {
        planOf: () => ({ kind: "none" }),
        holidayOf: () => null,
      })
    ).toBe(6);
  });
});

describe("yearly rights (4857 art. 53)", () => {
  it("grow with the years and with the age", () => {
    expect(
      [0, 1, 5, 6, 14, 15, 30].map((years) => annualRight(years, 30))
    ).toEqual([0, 14, 14, 20, 20, 26, 26]);
    expect(annualRight(3, 52)).toBe(20);
    expect(annualRight(3, 50)).toBe(20);
    expect(annualRight(1, 18)).toBe(20);
    expect(annualRight(16, 55)).toBe(26);
    expect(annualRight(3, null)).toBe(14);
  });

  it("come on each anniversary, a leap day's on 1 March", () => {
    expect(anniversary("2024-02-29", 1)).toBe("2025-03-01");
    expect(anniversary("2024-02-29", 4)).toBe("2028-02-29");
    expect(anniversary("2020-05-10", 6)).toBe("2026-05-10");
  });

  const person = { seniorityFrom: "2020-02-01", birthDate: null };
  it("start with the latest one, then miss none", () => {
    expect(dueRights({ ...person, after: null, today: "2026-03-01" })).toEqual([
      { accruedOn: "2026-02-01", days: 20 },
    ]);
    expect(
      dueRights({ ...person, after: "2024-02-01", today: "2026-03-01" })
    ).toEqual([
      { accruedOn: "2025-02-01", days: 14 },
      { accruedOn: "2026-02-01", days: 20 },
    ]);
    expect(
      dueRights({ ...person, after: "2026-02-01", today: "2026-03-01" })
    ).toEqual([]);
    expect(dueRights({ ...person, after: null, today: "2020-12-01" })).toEqual(
      []
    );
    expect(
      dueRights({
        seniorityFrom: "2023-01-01",
        birthDate: "1974-01-01",
        after: null,
        today: "2026-01-02",
      })
    ).toEqual([{ accruedOn: "2026-01-01", days: 20 }]);
  });

  it("say the next one", () => {
    expect(nextRight("2020-02-01", null, "2025-02-01")).toEqual({
      accruedOn: "2026-02-01",
      days: 20,
    });
    expect(nextRight("2026-06-01", "1970-01-01", "2026-03-01")).toEqual({
      accruedOn: "2027-06-01",
      days: 20,
    });
  });
});

describe("the legal limits", () => {
  const week = (workedMin: number, nightMin = 0) =>
    ["02", "03", "04", "05", "06", "07"].map((day) => ({
      day: `2026-03-${day}`,
      workedMin,
      nightMin,
    }));
  it("tell a week over 45 hours and a night over seven and a half", () => {
    const facts = { year: "2026", overtimeMin: 0, hasNightConsent: false };
    expect(limitWarnings({ ...facts, days: week(450) })).toEqual([]);
    expect(limitWarnings({ ...facts, days: week(451, 451) })).toMatchObject([
      { kind: "week", on: "2026-03-02", minutes: 2706, limitMin: 2700 },
      ...week(0).map(({ day }) => ({ kind: "night", on: day })),
    ]);
    expect(
      limitWarnings({ ...facts, days: week(400, 451), hasNightConsent: true })
    ).toEqual([]);
  });

  it("tell the year's overtime at 216 and at 270 hours (S07)", () => {
    const kinds = (hours: number) =>
      limitWarnings({
        days: [],
        year: "2026",
        overtimeMin: hours * 60,
        hasNightConsent: false,
      }).map(({ kind }) => kind);
    expect(kinds(215)).toEqual([]);
    expect(kinds(216)).toEqual(["overtime_near"]);
    expect(kinds(270)).toEqual(["overtime_over"]);
  });
});

describe("a period", () => {
  it("has its days and its neighbours", () => {
    expect(periodDays("2028-02")).toEqual({
      from: "2028-02-01",
      to: "2028-02-29",
    });
    expect(periodDays("2026-12").to).toBe("2026-12-31");
    expect(periodOf("2026-03-31")).toBe("2026-03");
    expect(shiftPeriod("2026-01", -1)).toBe("2025-12");
    expect(shiftPeriod("2026-12", 1)).toBe("2027-01");
  });

  it("adds a person's days up, a rest day's work apart", () => {
    const day = (values: Partial<PeriodDay>): PeriodDay => ({
      day: "2026-03-02",
      status: "present",
      state: "present",
      dayCode: "X",
      workedMin: 480,
      lateMin: 6,
      nightMin: 10,
      overtimeMin: 30,
      issues: [],
      ...values,
    });
    const quiet = {
      workedMin: 0,
      lateMin: 0,
      nightMin: 0,
      overtimeMin: 0,
    };
    expect(
      periodTotals([
        day({}),
        day({ ...quiet, status: "incomplete", issues: ["single_punch"] }),
        day({ ...quiet, status: "weekly_off", dayCode: "H" }),
        day({
          ...quiet,
          workedMin: 240,
          dayCode: "G",
          issues: ["holiday_work"],
        }),
        day({ ...quiet, status: "absent", state: "absent", dayCode: "D" }),
        day({ ...quiet, status: "absent", state: "expected", dayCode: "" }),
        day({ ...quiet, status: "leave", dayCode: "Y" }),
        day({ ...quiet, status: "leave", dayCode: "Y" }),
        day({ ...quiet, status: "not_employed", dayCode: "" }),
      ])
    ).toEqual({
      workedDays: 2,
      workedMin: 480,
      overtimeMin: 30,
      nightMin: 10,
      weeklyOff: 1,
      holidays: 1,
      holidayWorkMin: 240,
      absent: 1,
      lateMin: 6,
      leaves: { Y: 2 },
    });
  });
});
