import { describe, expect, it } from "vitest";

import { createOffice, line } from "../support/office";
import type { Office } from "../support/office";

type Today = {
  readonly counts: Readonly<Record<string, number>>;
  readonly items: readonly {
    readonly group: string;
    readonly record: string;
    readonly title: string;
  }[];
};

const today = (office: Office): Today => office.call<Today>("dashboard.today");
const days = (office: Office) =>
  office
    .read<{ day: string; n: number }>(
      "SELECT day, count(*) AS n FROM workforce_day GROUP BY day ORDER BY day DESC LIMIT 3"
    )
    .map(({ day, n }) => `${day} ${String(n)}`);
const missing = (office: Office) =>
  today(office)
    .items.filter(({ group }) => group === "holidays")
    .map(({ record }) => record);

describe("a moment written on an earlier day", () => {
  it("loses nobody's day of today", () => {
    const office = createOffice("2026-04-08");
    const [ayse, berk] = ["Ayşe", "Berk", "Can"].map((name) =>
      office.person(name)
    );
    // Not the first reading of the file, which works out everybody's days again.
    office.take(
      office.terminal(),
      line(berk?.["card_code"], "2026-04-06", "08:00", "17:00")
    );
    expect(today(office).counts).toMatchObject({ all: 3 });
    office.engine.clock.at("2026-04-07", "17:00", () => {
      office.call("punches.screen.scan", { code: ayse?.["card_code"] });
      expect(today(office).counts).toMatchObject({ all: 3, came: 1 });
      // Nothing is known of a day that has not come.
      expect(days(office)[0]).toBe("2026-04-07 3");
    });
    expect(today(office).counts).toMatchObject({ all: 3, came: 0 });
    expect(days(office).slice(0, 2)).toEqual(["2026-04-08 3", "2026-04-07 3"]);
  });

  it("may be before every day of the file", () => {
    const office = createOffice("2026-04-08");
    const person = office.person("Ayşe");
    office.take(
      office.terminal(),
      line(person["card_code"], "2026-04-07", "08:00", "17:00")
    );
    office.engine.clock.at("2020-01-01", "09:00", () => {
      expect(today(office).counts).toMatchObject({ all: 0 });
      expect(days(office)).toEqual([]);
    });
    expect(today(office).counts).toMatchObject({ all: 1 });
    expect(office.day(person.id, "2026-04-07")).toMatchObject({
      firstIn: expect.any(String) as string,
    });
  });
});

describe("a year whose official holidays were not added", () => {
  const count = (office: Office, staff: string) =>
    office.call<{ days: number; holidaysMissing: number[] }>("leave.count", {
      staff,
      type: office.leaveType("YILLIK"),
      from: "2027-01-01",
      to: "2027-01-07",
    });
  const accept = (office: Office, year: number) => {
    const known = office.call<
      { day: string; isKept: boolean; isClosed: boolean }[]
    >("shifts.holidays.suggest", { year });
    office.call("shifts.holidays.accept", {
      year,
      days: known.filter((day) => !day.isClosed).map(({ day }) => day),
    });
  };

  it("is said while a leave is written, and its leaves are counted again", () => {
    const office = createOffice("2026-10-05");
    const person = office.person("Ayşe");
    accept(office, 2026);
    expect(missing(office)).toEqual([]);
    expect(count(office, person.id)).toMatchObject({
      days: 5,
      holidaysMissing: [2027],
    });
    const leave = office.save("leave.leave", {
      staff: person.id,
      type: office.leaveType("YILLIK"),
      starts_on: "2027-01-01",
      ends_on: "2027-01-07",
      unit: "day",
    });
    // Bugün asks at once: a leave is written there already.
    expect(missing(office)).toEqual(["2027"]);
    accept(office, 2027);
    expect(missing(office)).toEqual([]);
    expect(count(office, person.id).holidaysMissing).toEqual([]);
    expect(
      office.rows("leave.leave").find(({ id }) => id === leave.id)
    ).toMatchObject({ work_days: 4 });
  });

  it("waits on Bugün from December on, and only with somebody to work", () => {
    const office = createOffice("2026-11-20");
    expect(missing(office)).toEqual([]);
    office.person("Ayşe");
    expect(missing(office)).toEqual(["2026"]);
    accept(office, 2026);
    expect(missing(office)).toEqual([]);
    office.at("2026-12-01");
    expect(missing(office)).toEqual(["2027"]);
    expect(
      today(office).items.find(({ group }) => group === "holidays")?.title
    ).toBe("2027 resmî tatilleri eklenmedi");
    // The program does not know that year's days: there is nothing to add.
    office.at("2100-06-01");
    expect(missing(office)).toEqual([]);
  });
});
