// What somebody who barely knows computers runs into: a reading for a day long past, a way out
// before the way in, a reading left out by mistake, a card that does not count yet.
import { describe, expect, it } from "vitest";

import { createOffice, line } from "../support/office";
import type { Office, Row } from "../support/office";

const manual = (
  office: Office,
  { id: staff }: Row,
  day: string,
  time: string,
  way: "in" | "out"
): Row =>
  office.call("punches.manual.add", {
    staff,
    day,
    time,
    way,
    reason: "Kartını unuttu",
  });
type Month = {
  readonly totals: { readonly absent: number };
  readonly empty: readonly string[];
};
const month = (office: Office, { id: staff }: Row, period: string): Month =>
  office.call("attendance.month", { staff, period });
const readings = (office: Office, { id: staff }: Row, day: string): Row[] =>
  office.call("punches.list", { staff, from: day, to: day });

describe("a reading by hand for a day long past", () => {
  it("is of its person alone: nobody becomes absent since that day", () => {
    const office = createOffice("2026-03-31");
    const [ada, berk] = [office.person("Ada Kaya"), office.person("Berk Ak")];
    office.at("2026-04-01", "18:00");
    office.take(
      office.terminal(),
      line(ada["card_code"], "2026-04-01", "08:00", "17:00")
    );
    manual(office, ada, "2026-02-03", "08:00", "in");
    manual(office, ada, "2026-02-03", "17:00", "out");
    expect(office.day(ada.id, "2026-02-03")).toMatchObject({
      state: "present",
      workedMin: 480,
    });
    for (const period of ["2026-02", "2026-03"]) {
      expect(month(office, ada, period).totals.absent).toBe(
        period === "2026-03" ? 1 : 0
      );
      expect(month(office, berk, period).totals.absent).toBe(
        period === "2026-03" ? 1 : 0
      );
    }
  });

  it("opens a day nothing is known of, up to today and while the person worked here", () => {
    const office = createOffice("2026-04-02");
    const ada = office.person("Ada Kaya", { hired_on: "2026-03-10" });
    expect(month(office, ada, "2026-03").empty.slice(0, 2)).toEqual([
      "2026-03-10",
      "2026-03-11",
    ]);
    expect(month(office, ada, "2026-05").empty).toEqual([]);
    expect(office.day(ada.id, "2026-03-10")).toMatchObject({
      state: "unknown",
      name: "Ada Kaya",
      open: [],
    });
    expect(() => office.day(ada.id, "2026-03-09")).toThrow(
      "Bu günün kaydı yok."
    );
    manual(office, ada, "2026-03-10", "08:00", "in");
    expect(office.day(ada.id, "2026-03-10")).toMatchObject({
      state: "incomplete",
    });
  });
});

describe("a day's order", () => {
  it("refuses a way out before everything read that day", () => {
    const office = createOffice("2026-04-02");
    const ada = office.person("Ada Kaya");
    manual(office, ada, "2026-04-01", "18:44", "in");
    expect(() => manual(office, ada, "2026-04-01", "17:00", "out")).toThrow(
      "Çıkış girişten önce olamaz: günün ilk okuması 18:44."
    );
    manual(office, ada, "2026-04-01", "19:30", "out");
    // A day with nothing read takes the way out, and waits for the way in.
    manual(office, ada, "2026-03-31", "17:00", "out");
    manual(office, ada, "2026-03-31", "08:00", "in");
    expect(office.day(ada.id, "2026-03-31")).toMatchObject({
      state: "present",
    });
  });

  it("tells somebody first read after the shift had ended", () => {
    const office = createOffice("2026-04-02");
    const [ada, berk] = [office.person("Ada Kaya"), office.person("Berk Ak")];
    office.take(
      office.terminal("Kapı", "both"),
      line(ada["card_code"], "2026-04-01", "18:44")
    );
    manual(office, berk, "2026-04-01", "18:45", "in");
    expect(office.day(ada.id, "2026-04-01")).toMatchObject({
      issues: ["single_punch", "off_shift"],
      lateMin: 0,
    });
    // Written as a way in, it is late as well.
    expect(office.day(berk.id, "2026-04-01")).toMatchObject({
      issues: ["single_punch", "off_shift"],
      lateMin: 540,
    });
  });
});

it("counts a reading that was left out again, once", () => {
  const office = createOffice("2026-04-02");
  const ada = office.person("Ada Kaya");
  office.take(
    office.terminal(),
    line(ada["card_code"], "2026-04-01", "08:00", "17:00")
  );
  const [first] = readings(office, ada, "2026-04-01");
  const id = first?.id as string;
  const again = (): unknown => office.call("punches.void.reverse", { id });
  expect(again).toThrow("Bu okuma zaten sayılıyor.");
  office.call("punches.void", { id, reason: "Yanlışlıkla okutuldu" });
  expect(office.day(ada.id, "2026-04-01")).toMatchObject({
    state: "incomplete",
  });
  again();
  expect(office.day(ada.id, "2026-04-01")).toMatchObject({
    state: "present",
    workedMin: 480,
  });
  expect(again).toThrow("Bu okuma zaten sayılıyor.");
  expect(readings(office, ada, "2026-04-01").map(({ state }) => state)).toEqual(
    expect.arrayContaining(["void", "counted", "counted"])
  );
});

it("says why the card of somebody not here is not read", () => {
  const office = createOffice("2026-04-01");
  office.at("2026-04-01", "08:00");
  const scan = (code: unknown): Record<string, unknown> =>
    office.call("punches.screen.scan", { code });
  const later = office.person("Ada Kaya", { hired_on: "2030-01-01" });
  const left = office.person("Berk Ak");
  office.call("staff.leave", { staff: left.id, leftOn: "2026-03-20" });
  expect(scan(later["card_code"])).toMatchObject({
    isKnown: false,
    why: "Kartın sahibinin işe girişi 01.01.2030",
  });
  expect(scan("9999")).toMatchObject({ isKnown: false, why: "" });
  expect(
    office
      .call<{ code: string; why: string }[]>("punches.unknown.list")
      .map(({ why }) => why)
      .sort()
  ).toEqual(["", "Kartın sahibinin işe girişi 01.01.2030"]);
});

it("starts a file with the year's holidays, and in December with the next year's", () => {
  const years = (start: string): string[] => [
    ...new Set(
      createOffice(start, { hasHolidays: true })
        .rows("shifts.holiday")
        .map(({ day }) => String(day).slice(0, 4))
    ),
  ];
  expect(years("2026-04-01")).toEqual(["2026"]);
  expect(years("2026-12-20").sort()).toEqual(["2026", "2027"]);
});

it("says in the day's report that somebody is still inside", () => {
  const office = createOffice("2026-04-01");
  const ada = office.person("Ada Kaya");
  office.at("2026-04-01", "08:00");
  office.call("punches.screen.scan", { code: ada["card_code"] });
  const status = (): unknown =>
    office.call<{ rows: { values: Record<string, unknown> }[] }>(
      "dashboard.report.page",
      {
        id: "daily",
        request: {
          filters: { day: { from: "2026-04-01", to: "2026-04-01" } },
          limit: 5,
        },
      }
    ).rows[0]?.values["status"];
  expect(status()).toBe("İçeride");
  office.at("2026-04-03");
  expect(status()).toBe("Tek okuma");
});

it("says so of somebody with no working pattern as well, until the day is over", () => {
  const office = createOffice("2026-04-01");
  const ada = office.person("Ada Kaya", { schedule: null });
  office.at("2026-04-01", "08:00");
  office.call("punches.screen.scan", { code: ada["card_code"] });
  const status = (): unknown =>
    office.call<{ rows: { values: Record<string, unknown> }[] }>(
      "dashboard.report.page",
      {
        id: "daily",
        request: {
          filters: { day: { from: "2026-04-01", to: "2026-04-01" } },
          limit: 5,
        },
      }
    ).rows[0]?.values["status"];
  expect(status()).toBe("İçeride");
  office.at("2026-04-03");
  expect(status()).toBe("Tek okuma");
});

it("keeps the number of somebody whose number is deleted, on an empty day too", () => {
  const office = createOffice("2026-04-01");
  const ada = office.person("Ada Kaya");
  office.save("staff.employee", { code: null }, ada);
  expect(office.day(ada.id, "2026-03-02")).toMatchObject({
    name: "Ada Kaya",
    code: ada["code"],
    state: "unknown",
  });
});
