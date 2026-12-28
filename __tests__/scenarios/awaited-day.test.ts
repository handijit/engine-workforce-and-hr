import { describe, expect, it } from "vitest";

import { createOffice, line } from "../support/office";
import type { Office, Row } from "../support/office";

const MONTH = { from: "2026-03-01", to: "2026-03-31" };

type Totals = { readonly absent: number; readonly workedDays: number };
type Sheet = {
  readonly rows: readonly {
    readonly staff: string;
    readonly days: readonly string[];
    readonly totals: Totals;
  }[];
};

const reportRows = (
  office: Office,
  id: string,
  day: object
): readonly Record<string, unknown>[] =>
  office
    .call<{ rows: { values: Record<string, unknown> }[] }>(
      "dashboard.report.page",
      { id, request: { filters: { day }, limit: 200 } }
    )
    .rows.map(({ values }) => values);

/** What every place says of a person's day and of their March, asked at the same moment. */
const said = (office: Office, person: Row, day: string) => {
  const month = office.call<{
    days: { day: string; state: string; missingMin: number }[];
    totals: Totals;
  }>("attendance.month", { staff: person.id, period: "2026-03" });
  const sheet = office
    .call<Sheet>("timesheet.read", { period: "2026-03" })
    .rows.find(({ staff }) => staff === person.id);
  const own = month.days.find((each) => each.day === day);
  const { html } = office.call<{ html: string }>("outputs.render", {
    output: "staff-month",
    record: person.id,
    params: { from: "2026-03-01", to: "2026-03-31" },
  });
  return {
    state: own?.state,
    missingMin: own?.missingMin,
    letter: sheet?.days[Number(day.slice(8)) - 1],
    calendar: month.totals.absent,
    sheet: sheet?.totals.absent,
    paper: Number(/Devamsız (\d+) gün/u.exec(html)?.[1]),
    report: reportRows(office, "absence", MONTH).filter(
      ({ name }) => name === person["name"]
    ).length,
    daily: reportRows(office, "daily", { from: day, to: day }).find(
      ({ name }) => name === person["name"]
    )?.["status"],
    boxes: office.call<{ counts: { absent: number } }>("attendance.day", {
      day,
    }).counts.absent,
  };
};

const absences = (count: number) => ({
  calendar: count,
  sheet: count,
  paper: count,
  report: count,
});
const AWAITED = {
  state: "expected",
  missingMin: 0,
  letter: "",
  daily: "Bekleniyor",
  boxes: 0,
};
const ABSENT = {
  state: "absent",
  letter: "D",
  daily: "Gelmedi",
  boxes: 1,
};

/** A pattern of one night shift, every day. */
const everyNight = (office: Office): string => {
  const shift = office.save("shifts.shift-type", {
    code: "N",
    name: "Gece 22",
    starts_at: "22:00",
    ends_at: "06:00",
    break_min: 30,
  });
  return office.save("shifts.schedule", {
    name: "Hep gece",
    cycle_days: 1,
    anchor_on: "2026-01-01",
    days: [{ shift: shift.id }],
  }).id;
};

describe("a day whose shift has not begun", () => {
  it("is no absence before the shift, and is one from its first minute", () => {
    const office = createOffice("2026-03-02");
    const person = office.person("Ayşe Kaya");
    office.at("2026-03-02", "07:15");
    expect(said(office, person, "2026-03-02")).toEqual({
      ...AWAITED,
      ...absences(0),
    });
    office.at("2026-03-02", "07:59");
    expect(said(office, person, "2026-03-02")).toMatchObject(AWAITED);
    office.at("2026-03-02", "08:00");
    expect(said(office, person, "2026-03-02")).toEqual({
      ...ABSENT,
      missingMin: 480,
      ...absences(1),
    });
  });

  it("leaves the days gone by of a month counted", () => {
    const office = createOffice("2026-03-02");
    const person = office.person("Ayşe Kaya");
    const reader = office.terminal();
    office.at("2026-03-12", "07:15");
    office.take(
      reader,
      ["02", "03", "04", "05", "06", "09", "11"].flatMap((day) =>
        line(person["card_code"], `2026-03-${day}`, "08:00", "17:00")
      )
    );
    // The 10th was missed; the 12th has not begun.
    expect(said(office, person, "2026-03-12")).toEqual({
      ...AWAITED,
      ...absences(1),
    });
    expect(said(office, person, "2026-03-10")).toMatchObject({
      ...ABSENT,
      missingMin: 480,
    });
    office.at("2026-03-12", "10:00");
    expect(said(office, person, "2026-03-12")).toMatchObject(absences(2));
  });

  it("waits for a night shift until it begins, past midnight too", () => {
    const office = createOffice("2026-03-02");
    const schedule = everyNight(office);
    const person = office.person("Can Ak", {
      hired_on: "2026-03-02",
      schedule,
    });
    office.at("2026-03-02", "21:59");
    expect(said(office, person, "2026-03-02")).toEqual({
      ...AWAITED,
      ...absences(0),
    });
    office.at("2026-03-02", "22:00");
    expect(said(office, person, "2026-03-02")).toMatchObject({
      ...ABSENT,
      ...absences(1),
    });
    // After midnight last night's is an absence, tonight's is not.
    office.at("2026-03-03", "00:30");
    expect(said(office, person, "2026-03-02")).toMatchObject({
      ...ABSENT,
      ...absences(1),
    });
    expect(said(office, person, "2026-03-03")).toEqual({
      ...AWAITED,
      ...absences(1),
    });
  });

  it("changes nothing of a month that is over, open or approved", () => {
    const office = createOffice("2026-03-02");
    const person = office.person("Ayşe Kaya");
    const reader = office.terminal();
    office.at("2026-04-01", "07:15");
    office.take(
      reader,
      line(person["card_code"], "2026-03-02", "08:00", "17:00")
    );
    const before = said(office, person, "2026-03-31");
    expect(before).toMatchObject({ ...ABSENT, letter: "D" });
    expect(before.sheet).toBeGreaterThan(10);
    expect(before).toMatchObject(absences(before.sheet as number));
    office.at("2026-04-01", "12:00");
    expect(said(office, person, "2026-03-31")).toEqual(before);
    office.call("timesheet.approve", { period: "2026-03" });
    office.at("2026-04-02", "07:15");
    expect(said(office, person, "2026-03-31")).toEqual(before);
  });
});
