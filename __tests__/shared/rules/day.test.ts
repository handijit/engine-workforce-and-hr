import {
  calculateDay,
  covers,
  legalBreak,
  nightMinutes,
  scheduledShift,
  splitByDay,
  timeOf,
} from "@handijitcom/engine-workforce-and-hr";
import type { DayPlan } from "@handijitcom/engine-workforce-and-hr";
import { describe, expect, it } from "vitest";

import { at, DAY, dayOfWork, planned, punch } from "../../support/day";

const NIGHT = { startsAt: "22:00", endsAt: "06:00", breakMin: 0 };
const EVE = { kind: "half_day", halfFrom: "13:00" } as const;
const FEAST = { kind: "official", halfFrom: null } as const;
const annual = { dayCode: "Y", hours: null, isAnnual: true };

const calculateSplit = (
  planOf: (day: string) => DayPlan,
  read: readonly string[]
): Record<string, string[]> =>
  Object.fromEntries(
    [
      ...splitByDay(
        read.map((text) => punch(text)),
        planOf
      ),
    ].map(([day, { own }]) => [
      day,
      own.map(({ at: minute }) => timeOf(minute)),
    ])
  );

describe("a working day", () => {
  it("takes the first reading as the way in, the last as the way out", () => {
    expect(
      dayOfWork([
        `${DAY} 07:58`,
        `${DAY} 12:00`,
        `${DAY} 13:00`,
        `${DAY} 17:02`,
      ])
    ).toMatchObject({
      status: "present",
      dayCode: "X",
      firstIn: at(`${DAY} 07:58`),
      lastOut: at(`${DAY} 17:02`),
      workedMin: 484,
      overtimeMin: 4,
      lateMin: 0,
      earlyMin: 0,
      missingMin: 0,
      issues: [],
    });
  });

  it("forgives a lateness inside the tolerance and counts the whole of one past it", () => {
    expect(dayOfWork([`${DAY} 08:05`, `${DAY} 17:00`]).lateMin).toBe(0);
    expect(dayOfWork([`${DAY} 08:06`, `${DAY} 17:00`])).toMatchObject({
      lateMin: 6,
      missingMin: 6,
    });
    expect(dayOfWork([`${DAY} 08:00`, `${DAY} 16:55`]).earlyMin).toBe(0);
    expect(dayOfWork([`${DAY} 08:00`, `${DAY} 16:54`]).earlyMin).toBe(6);
  });

  it("starts overtime after the shift type's threshold", () => {
    const plan = planned({ overtimeAfterMin: 30 });
    expect(
      dayOfWork([`${DAY} 08:00`, `${DAY} 17:30`], { plan }).overtimeMin
    ).toBe(0);
    expect(
      dayOfWork([`${DAY} 08:00`, `${DAY} 18:30`], { plan }).overtimeMin
    ).toBe(60);
  });

  it("never works less than nothing", () => {
    expect(dayOfWork([`${DAY} 08:00`, `${DAY} 08:30`])).toMatchObject({
      workedMin: 0,
      earlyMin: 510,
    });
  });

  it("asks about a day read once, by the way that is known", () => {
    expect(dayOfWork([`${DAY} 08:00`])).toMatchObject({
      status: "incomplete",
      firstIn: at(`${DAY} 08:00`),
      lastOut: null,
      workedMin: 0,
      issues: ["single_punch"],
    });
    expect(dayOfWork([punch(`${DAY} 17:00`, { way: "out" })])).toMatchObject({
      firstIn: null,
      lastOut: at(`${DAY} 17:00`),
    });
  });

  it("asks about readings in the wrong order", () => {
    const { issues } = dayOfWork([
      punch(`${DAY} 08:00`, { way: "out" }),
      punch(`${DAY} 17:00`, { way: "out" }),
    ]);
    expect(issues).toEqual(["unknown_order"]);
    expect(
      dayOfWork([
        punch(`${DAY} 08:00`, { way: "in" }),
        punch(`${DAY} 17:00`, { way: "in" }),
      ]).issues
    ).toEqual(["unknown_order"]);
  });

  it("asks about a reading no shift takes", () => {
    expect(dayOfWork([`${DAY} 02:00`])).toMatchObject({
      status: "absent",
      dayCode: "D",
      missingMin: 480,
      issues: ["off_shift"],
    });
    expect(dayOfWork([`${DAY} 02:00`, `${DAY} 08:00`]).issues).toEqual([
      "single_punch",
      "off_shift",
    ]);
  });
});

describe("a night shift", () => {
  it("is written to the day it began, its night minutes counted (S03)", () => {
    const night = { plan: planned(NIGHT) };
    const read = [`${DAY} 21:55`, "2026-03-03 06:10"];
    expect(dayOfWork(read, night)).toMatchObject({
      status: "present",
      nightMin: 485,
      workedMin: 495,
      overtimeMin: 15,
      issues: ["night_over_limit"],
    });
    expect(dayOfWork(read, { ...night, hasNightConsent: true }).issues).toEqual(
      []
    );
  });

  it("counts a night that does not cross midnight", () => {
    expect(
      nightMinutes(
        { from: at(`${DAY} 00:30`), to: at(`${DAY} 04:00`) },
        {
          start: "01:00",
          end: "05:00",
        }
      )
    ).toBe(180);
  });

  it("reads an hourly leave of its morning on the next day", () => {
    expect(
      dayOfWork([`${DAY} 22:00`, "2026-03-03 04:00"], {
        plan: planned(NIGHT),
        leaves: [
          {
            dayCode: "M",
            hours: { from: "04:00", to: "06:00" },
            isAnnual: false,
          },
        ],
      })
    ).toMatchObject({ earlyMin: 0, overtimeMin: 0, workedMin: 360 });
  });
});

describe("a day nobody came", () => {
  it("has a leave's letter first, then the holiday's, then the day off's", () => {
    const sick = { dayCode: "R", hours: null, isAnnual: false };
    const off = { kind: "off" } as const;
    expect(dayOfWork([], { leaves: [annual] })).toMatchObject({
      status: "leave",
      dayCode: "Y",
      missingMin: 0,
    });
    expect(dayOfWork([], { plan: off, leaves: [sick] }).dayCode).toBe("R");
    expect(dayOfWork([], { plan: off, leaves: [annual] }).dayCode).toBe("H");
    expect(dayOfWork([], { holiday: FEAST, leaves: [annual] }).dayCode).toBe(
      "G"
    );
    expect(dayOfWork([], { plan: off, holiday: EVE })).toMatchObject({
      status: "weekly_off",
      dayCode: "H",
    });
    expect(dayOfWork([], { plan: off, holiday: FEAST }).status).toBe("holiday");
    expect(dayOfWork([])).toMatchObject({ status: "absent", dayCode: "D" });
  });

  it("is not an absence without a plan, or outside the employment", () => {
    expect(dayOfWork([], { plan: { kind: "none" } })).toMatchObject({
      status: "unplanned",
      dayCode: "",
    });
    expect(dayOfWork([`${DAY} 08:00`], { isEmployed: false })).toMatchObject({
      status: "not_employed",
      firstIn: null,
      plannedStart: null,
      issues: [],
    });
  });
});

describe("holidays", () => {
  it("shorten the eve's shift to its first half", () => {
    expect(
      dayOfWork([`${DAY} 08:00`, `${DAY} 13:00`], { holiday: EVE })
    ).toMatchObject({
      plannedEnd: at(`${DAY} 13:00`),
      workedMin: 270,
      earlyMin: 0,
      overtimeMin: 0,
      dayCode: "X",
    });
    // A shift that ended before the holiday began is as it was.
    expect(
      dayOfWork([`${DAY} 06:00`, `${DAY} 12:00`], {
        holiday: EVE,
        plan: planned({ startsAt: "06:00", endsAt: "12:00" }),
      }).workedMin
    ).toBe(300);
  });

  it("deduct the shift's own break from work that goes on into the half day", () => {
    const plan = planned({ startsAt: "09:00", endsAt: "18:00", breakMin: 60 });
    const until = (time: string) =>
      dayOfWork([`${DAY} 09:00`, `${DAY} ${time}`], { holiday: EVE, plan });
    expect(until("18:00")).toMatchObject({ workedMin: 480, overtimeMin: 255 });
    // Leaving at noon is the short day with its short break, and leaving a little late loses nothing.
    expect(until("13:00")).toMatchObject({ workedMin: 225, overtimeMin: 0 });
    expect(until("13:20")).toMatchObject({ workedMin: 225, overtimeMin: 0 });
    expect(until("14:00")).toMatchObject({ workedMin: 240, overtimeMin: 15 });
  });

  it("take the whole of a shift that starts after the eve's noon", () => {
    const plan = planned({ startsAt: "16:00", endsAt: "00:00" });
    expect(dayOfWork([], { holiday: EVE, plan })).toMatchObject({
      status: "holiday",
      dayCode: "G",
    });
    expect(
      dayOfWork([`${DAY} 16:00`, `${DAY} 23:30`], { holiday: EVE, plan })
    ).toMatchObject({ dayCode: "G", issues: ["holiday_work"] });
  });

  it("count the work of a rest day apart and keep the day's letter", () => {
    expect(
      dayOfWork([`${DAY} 08:00`, `${DAY} 17:00`], { holiday: FEAST })
    ).toMatchObject({
      status: "present",
      dayCode: "G",
      workedMin: 480,
      overtimeMin: 0,
      issues: ["holiday_work"],
    });
    expect(
      dayOfWork([`${DAY} 09:00`, `${DAY} 13:00`], { plan: { kind: "off" } })
    ).toMatchObject({
      dayCode: "H",
      workedMin: 225,
      issues: ["holiday_work"],
    });
  });
});

describe("hourly leaves", () => {
  const hours = (from: string, to: string) => [
    { dayCode: "M", hours: { from, to }, isAnnual: false },
  ];
  it("move the start or the end they touch", () => {
    expect(
      dayOfWork([`${DAY} 10:00`, `${DAY} 17:00`], {
        leaves: hours("08:00", "10:00"),
      })
    ).toMatchObject({ lateMin: 0, overtimeMin: 0 });
    expect(
      dayOfWork([`${DAY} 08:00`, `${DAY} 15:00`], {
        leaves: hours("15:00", "17:00"),
      })
    ).toMatchObject({ earlyMin: 0, overtimeMin: 0 });
  });

  it("are taken off the work when they stand in the middle", () => {
    expect(
      dayOfWork([`${DAY} 08:00`, `${DAY} 17:00`], {
        leaves: hours("10:00", "12:00"),
      })
    ).toMatchObject({ workedMin: 360, overtimeMin: 0 });
  });

  it("make a day of leave when they take the whole shift", () => {
    const leaves = hours("08:00", "17:00");
    expect(dayOfWork([], { leaves })).toMatchObject({
      status: "leave",
      dayCode: "M",
    });
    expect(
      dayOfWork([`${DAY} 08:00`, `${DAY} 09:00`], { leaves })
    ).toMatchObject({ lateMin: 0, overtimeMin: 0 });
  });
});

describe("the readings around a shift", () => {
  it("go to the nearer of two shifts, the earlier when they are as near", () => {
    const evening = planned({ startsAt: "16:00", endsAt: "00:00" });
    const plan = (day: string) => (day === DAY ? evening : planned());
    // 07:55 is within eight hours of the evening's end and five minutes before the morning.
    const next = dayOfWork([], {});
    expect(next.status).toBe("absent");
    const split = calculateSplit(plan, [
      "2026-03-03 00:05",
      "2026-03-03 07:55",
    ]);
    expect(split).toEqual({ [DAY]: ["00:05"], "2026-03-03": ["07:55"] });
    expect(calculateSplit(plan, ["2026-03-03 04:00"])).toEqual({
      [DAY]: ["04:00"],
    });
  });

  it("stay on their calendar day without a plan", () => {
    expect(
      dayOfWork([`${DAY} 09:00`, `${DAY} 18:00`], { plan: { kind: "none" } })
    ).toMatchObject({ status: "present", workedMin: 480, dayCode: "X" });
  });
});

describe("patterns", () => {
  it("repeat from their first day, before it too", () => {
    const pattern = { anchorOn: "2026-03-02", days: ["a", "b", null] };
    expect(
      [
        "2026-03-01",
        "2026-03-02",
        "2026-03-03",
        "2026-03-04",
        "2026-03-05",
      ].map((day) => scheduledShift(pattern, day))
    ).toEqual([null, "a", "b", null, "a"]);
  });

  it("hold between their two days", () => {
    const range = { startsOn: "2026-03-02", endsOn: "2026-03-05" };
    expect(covers(range, "2026-03-05")).toBe(true);
    expect(covers(range, "2026-03-06")).toBe(false);
    expect(covers({ ...range, endsOn: null }, "2030-01-01")).toBe(true);
    expect(covers(range, "2026-03-01")).toBe(false);
  });

  it("have the break the law gives their length", () => {
    expect([0, 240, 241, 450, 451].map(legalBreak)).toEqual([
      0, 15, 30, 30, 60,
    ]);
  });
});

describe("the same facts", () => {
  it("give the same row", () => {
    const facts = {
      day: DAY,
      isEmployed: true,
      plan: planned(),
      holiday: null,
      leaves: [],
      night: { start: "20:00", end: "06:00" },
      hasNightConsent: false,
      punches: { own: [punch(`${DAY} 08:00`)], stray: [] },
    };
    expect(calculateDay(facts)).toEqual(calculateDay(facts));
  });
});
