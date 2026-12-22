import {
  EMPLOYEE,
  NOTICE_BIOMETRIC,
  REPORTS,
} from "@handijitcom/engine-workforce-and-hr";
import { describe, expect, it } from "vitest";

import { createOffice, line } from "../support/office";
import type { Office, Row } from "../support/office";

const WHY = "Denetimde bulundu";

const annual = (
  office: Office,
  person: Row,
  from: string,
  to: string,
  more: object = {}
) => ({
  staff: person.id,
  type: office.leaveType("YILLIK"),
  starts_on: from,
  ends_on: to,
  unit: "day",
  ...more,
});
const balance = (office: Office, person: Row) =>
  office.call<{
    right: number;
    used: number;
    left: number;
    next: { accruedOn: string; days: number };
  }>("leave.balance", { staff: person.id });

describe("S05: leave over an eve and a feast", () => {
  it("counts the working days alone, whichever is written first", () => {
    const office = createOffice("2026-05-04");
    const person = office.person("Ayşe Kaya", { hired_on: "2024-02-01" });
    expect(balance(office, person)).toMatchObject({ right: 14, left: 14 });
    // The feast of sacrifice of 2026: the eve on Tuesday the 26th, then four days.
    const ask = {
      staff: person.id,
      type: office.leaveType("YILLIK"),
      from: "2026-05-25",
      to: "2026-06-03",
    };
    expect(office.call("leave.count", ask)).toEqual({
      days: 8,
      overlap: null,
      holidaysMissing: [2026],
      left: 14,
      after: 6,
    });
    const leave = office.save(
      "leave.leave",
      annual(office, person, "2026-05-25", "2026-06-03")
    );
    expect(leave["work_days"]).toBe(8);
    const days = office.call<{ day: string; kind: string }[]>(
      "shifts.holidays.suggest",
      { year: 2026 }
    );
    expect(days.find(({ day }) => day === "2026-05-26")).toMatchObject({
      kind: "half_day",
      halfFrom: "13:00",
    });
    office.call("shifts.holidays.accept", {
      year: 2026,
      days: days.map(({ day }) => day),
    });
    // The holidays came later: the leave gives their days back.
    expect(office.rows("leave.leave")[0]?.["work_days"]).toBe(5);
    expect(balance(office, person)).toMatchObject({ used: 5, left: 9 });
    expect(
      office.call<{ after: number }>("leave.count", {
        ...ask,
        except: leave.id,
      })
    ).toMatchObject({ days: 5, left: 14, after: 9 });
    office.at("2026-06-08");
    const month = office.call<{ days: { day: string; dayCode: string }[] }>(
      "attendance.month",
      { staff: person.id, period: "2026-05" }
    );
    const letters = Object.fromEntries(
      month.days.map(({ day, dayCode }) => [day.slice(8), dayCode])
    );
    expect(letters).toMatchObject({
      25: "Y",
      26: "Y",
      27: "G",
      30: "G",
      31: "H",
    });
  });

  it("refuses two leaves on a day and hours that meet", () => {
    const office = createOffice("2026-05-04");
    const person = office.person("Ayşe Kaya");
    office.save(
      "leave.leave",
      annual(office, person, "2026-05-11", "2026-05-12")
    );
    const again = annual(office, person, "2026-05-12", "2026-05-13");
    expect(office.refusal("leave.leave:save", again)).toBe("CONFLICT");
    expect(
      office.call<{ overlap: string }>("leave.count", {
        staff: person.id,
        from: "2026-05-12",
        to: "2026-05-13",
      }).overlap
    ).toBe("Bu tarihlerde bir izni var: Yıllık izin, 11.05.2026 – 12.05.2026.");
    const hours = (from: string, to: string) => ({
      staff: person.id,
      type: office.leaveType("MAZERET"),
      starts_on: "2026-05-14",
      ends_on: "2026-05-14",
      unit: "hour",
      from_time: from,
      to_time: to,
    });
    expect(office.save("leave.leave", hours("08:00", "10:00"))["minutes"]).toBe(
      120
    );
    expect(office.refusal("leave.leave:save", hours("09:30", "11:00"))).toBe(
      "CONFLICT"
    );
    const later = office.save("leave.leave", hours("10:00", "11:00"));
    office.save("leave.leave", hours("10:00", "12:00"), later);
    expect(
      office.refusal(
        "leave.leave:save",
        annual(office, person, "2026-05-20", "2029-05-20")
      )
    ).toBe("INVALID");
    // The form asks before it is whole.
    expect(
      office.call("leave.count", {
        staff: person.id,
        from: "2026-05-14",
        to: "2026-05-14",
        unit: "hour",
      })
    ).toEqual({
      days: 0,
      overlap: null,
      holidaysMissing: [],
      left: null,
      after: null,
    });
    office.call("leave.leave:remove", {
      id: later.id,
      version: later.version + 1,
    });
    expect(office.rows("leave.leave")).toHaveLength(2);
    // Overlapping a day in the list means any of its days.
    expect(
      office.rows("leave.leave", {
        range: { from: "2026-05-12", to: "2026-05-13" },
      })
    ).toHaveLength(1);
  });
});

describe("S06: the yearly right", () => {
  it("follows article 53 and is written once", () => {
    const office = createOffice("2026-05-04");
    const rights = [
      office.person("Beş", { hired_on: "2021-04-04" }),
      office.person("Altı", { hired_on: "2020-04-04" }),
      office.person("Elli iki", {
        hired_on: "2023-04-04",
        birth_date: "1974-01-01",
      }),
      office.person("Yeni", { hired_on: "2026-01-05" }),
    ].map((person) => balance(office, person).right);
    expect(rights).toEqual([14, 20, 20, 0]);
    expect(office.call("leave.accrue.scan")).toEqual({ added: 0 });
    office.at("2027-04-05");
    office.call("dashboard.today");
    expect(office.rows("leave.entitlement", { source: ["legal"] }).length).toBe(
      7
    );
  });

  it("starts again from an opening balance", () => {
    const office = createOffice("2026-05-04");
    const person = office.person("Ayşe Kaya", { hired_on: "2018-02-01" });
    office.save(
      "leave.leave",
      annual(office, person, "2026-05-05", "2026-05-06")
    );
    expect(balance(office, person)).toMatchObject({ right: 20, used: 2 });
    const opening = office.save("leave.entitlement", {
      staff: person.id,
      accrued_on: "2026-05-10",
      days: 7,
      source: "opening",
    });
    expect(balance(office, person)).toMatchObject({ right: 7, used: 0 });
    office.save("leave.entitlement", {
      staff: person.id,
      accrued_on: "2026-05-11",
      days: -1,
      source: "manual",
    });
    expect(
      office.call<{ rows: object[]; total: number }>("leave.balances", {
        search: "ayşe",
      })
    ).toMatchObject({
      total: 1,
      rows: [{ left: 6, next: { accruedOn: "2027-02-01", days: 20 } }],
    });
    const [legal] = office.rows("leave.entitlement", { source: ["legal"] });
    expect(
      office.refusal("leave.entitlement:remove", {
        id: legal?.id,
        version: legal?.version,
      })
    ).toBe("BLOCKED");
    expect(
      office.refusal("leave.entitlement:save", {
        id: legal?.id,
        version: legal?.version,
        days: 30,
        source: "manual",
      })
    ).toBe("BLOCKED");
    office.call("leave.entitlement:remove", {
      id: opening.id,
      version: opening.version,
    });
    expect(balance(office, person)).toMatchObject({ right: 19 });
    expect(office.call("leave.balance", { staff: "yok" })).toBeNull();
  });
});

describe("S07: overtime over the year", () => {
  it("tells 80% and the limit, and stops nothing", () => {
    const office = createOffice("2026-01-02");
    const person = office.person("Ayşe Kaya", { hired_on: "2026-01-01" });
    const reader = office.terminal();
    const evenings = (from: number, count: number) =>
      Array.from({ length: count }, (_, index) => {
        const day = new Date(Date.UTC(2026, 0, 5 + from + index));
        return day.getUTCDay() % 6 === 0
          ? []
          : line(
              person["card_code"],
              day.toISOString().slice(0, 10),
              "08:00",
              "22:00"
            );
      }).flat();
    const limits = () =>
      office
        .call<{ items: { group: string; tone: string }[] }>("dashboard.today")
        .items.filter(({ group }) => group === "limit")
        .map(({ tone }) => tone);
    office.at("2026-06-01");
    // Five hours on each of 40 days, then of 48, then of 54.
    office.take(reader, evenings(0, 56));
    expect(limits()).toEqual([]);
    office.take(reader, evenings(56, 10), "2.csv");
    expect(limits()).toEqual(["warning"]);
    office.take(reader, evenings(66, 10), "3.csv");
    expect(limits()).toEqual(["danger"]);
    const { rows } = office.call<{ rows: Record<string, unknown>[] }>(
      "dashboard.report.page",
      {
        id: "overtime",
        request: { filters: {}, page: 0, pageSize: 20 },
      }
    );
    expect(rows).toMatchObject([
      { values: { warning: "Sınır aşıldı", hours: 275, remaining: 0 } },
    ]);
  });

  it("counts only what is approved when the business approves it", () => {
    const office = createOffice("2026-04-01");
    const person = office.person("Ayşe Kaya");
    const reader = office.terminal();
    office.at("2026-04-02");
    office.take(
      reader,
      line(person["card_code"], "2026-04-01", "08:00", "19:00")
    );
    const counted = () =>
      office.day(person.id, "2026-04-01")["countedOvertimeMin"];
    expect(counted()).toBe(120);
    office.call("core.settings.save", {
      key: "attendance.overtimeNeedsApproval",
      value: true,
    });
    expect(counted()).toBe(0);
    const day = { staff: person.id, day: "2026-04-01" };
    expect(
      office.refusal("attendance.overtime.approve", { ...day, minutes: 121 })
    ).toBe("INVALID");
    office.call("attendance.overtime.approve", {
      ...day,
      minutes: 90,
      note: "Sayım",
    });
    expect(counted()).toBe(90);
    expect(
      office.call("attendance.overtime", { period: "2026-04" })
    ).toMatchObject([{ approvedMin: 90, overtimeMin: 120, note: "Sayım" }]);
    office.call("attendance.overtime.approve", { ...day, minutes: null });
    expect(counted()).toBe(0);
    expect(
      office.refusal("attendance.overtime.approve", {
        staff: person.id,
        day: "2025-01-01",
        minutes: 0,
      })
    ).toBe("NOT_FOUND");
  });
});

describe("S08: a QR code on the entry screen", () => {
  it("is printed, read, and an unknown code is given its person", () => {
    const office = createOffice("2026-04-01");
    const person = office.person("Ayşe Kaya", { card_code: null });
    expect(
      office.refusal("outputs.render", { output: "qr-card", record: person.id })
    ).toBe("INVALID");
    office.call("staff.credential.issue", { staff: person.id, kind: "qr" });
    const [qr] = office.rows("staff.credential");
    expect(String(qr?.["code"])).toHaveLength(12);
    for (const layout of ["card-cr80", "A4"])
      expect(
        office.call<{ html: string; missing: string[] }>("outputs.render", {
          output: "qr-card",
          record: [person.id, person.id].join(","),
          layout,
        })
      ).toMatchObject({ missing: [], html: expect.stringContaining("Ayşe") });
    expect(
      office.call("punches.screen.scan", { code: qr?.["code"] })
    ).toMatchObject({ isKnown: true, name: "Ayşe Kaya", way: "in" });
    expect(office.call("punches.screen.scan", { code: "7788" })).toMatchObject({
      isKnown: false,
      name: "",
      way: "in",
    });
    expect(office.call("punches.unknown.list")).toMatchObject([
      { code: "7788", count: 1, readers: "Giriş ekranı" },
    ]);
    const { items } = office.call<{ items: { group: string }[] }>(
      "dashboard.today"
    );
    expect(items.map(({ group }) => group)).toContain("unknown");
    const other = office.person("Berk Ata", { card_code: null });
    expect(
      office.call("punches.unknown.assign", { code: "7788", staff: other.id })
    ).toEqual({ assigned: 1, skipped: 0 });
    expect(office.call("punches.unknown.list")).toEqual([]);
    expect(office.day(other.id, "2026-04-01")).toMatchObject({
      state: "inside",
    });
    // The same person again, whose card it is now: nothing is left to give.
    expect(
      office.call("punches.unknown.assign", { code: "7788", staff: other.id })
    ).toEqual({ assigned: 0, skipped: 0 });
    expect(
      office.refusal("punches.unknown.assign", {
        code: "7788",
        staff: person.id,
      })
    ).toBe("CONFLICT");
  });

  it("needs a screen in use", () => {
    const office = createOffice("2026-04-01");
    const [screen] = office.rows("devices.point");
    office.save("devices.point", { active: false }, screen);
    expect(office.refusal("punches.screen.scan", { code: "1" })).toBe(
      "NOT_FOUND"
    );
  });
});

describe("S09: the notice and the end of the keeping time", () => {
  it("prints and records the notice, destroys old readings and keeps the sheets", () => {
    const office = createOffice("2026-03-31");
    const person = office.person("Ayşe Kaya", {
      hired_on: "2026-03-30",
    });
    const print = { output: "privacy-notice", record: person.id };
    expect(office.refusal("outputs.render", print)).toBe("INVALID");
    const company = office.call<Row>("core.company.get");
    office.call("core.company.save", {
      version: company.version,
      name: "Demir Ticaret",
      address: "Sanayi Cad. 5, Diyarbakır",
    });
    const paper = office.call<{ html: string; missing: string[] }>(
      "outputs.render",
      print
    );
    expect(paper.missing).toEqual([]);
    expect(paper.html).toContain(NOTICE_BIOMETRIC);
    expect(paper.html).not.toMatch(/kabul ediyorum|onaylıyorum/i);
    expect(office.call("consent.status")).toMatchObject([{ givenOn: null }]);
    office.call("consent.notice.record", {
      staff: [person.id],
      givenOn: "2026-03-31",
    });
    expect(office.call("consent.status")).toMatchObject([
      { givenOn: "2026-03-31" },
    ]);
    expect(
      office.refusal("consent.notice.record", {
        staff: [person.id],
        givenOn: "2026-05-01",
      })
    ).toBe("INVALID");

    const reader = office.terminal();
    office.at("2026-05-02");
    office.take(reader, [
      ...line(person["card_code"], "2026-03-31", "08:00", "17:00"),
      ...line(person["card_code"], "2026-04-01", "08:00", "17:00"),
      ...line("999", "2026-04-01", "08:00"),
    ]);
    office.call("core.settings.save", {
      key: "consent.retentionMonths",
      value: 1,
    });
    const list = () =>
      office.call<{
        months: { period: string; passes: number; canPurge: boolean }[];
        purges: { id: string; passes: number }[];
      }>("consent.retention.list");
    expect(list().months).toMatchObject([
      { period: "2026-03", passes: 2, canPurge: false },
    ]);
    expect(
      office.refusal("consent.retention.purge", { periods: ["2026-03"] })
    ).toBe("BLOCKED");
    office.call("timesheet.calculate", { period: "2026-03" });
    office.call("timesheet.approve", { period: "2026-03" });
    const read = () =>
      office.call<{ rows: unknown }>("timesheet.read", { period: "2026-03" })
        .rows;
    const sheet = read();
    expect(
      office
        .call<{ items: { group: string }[] }>("dashboard.today")
        .items.map(({ group }) => group)
    ).toContain("retention");
    const { reports } = office.call<{ reports: { id: string }[] }>(
      "consent.retention.purge",
      { periods: ["2026-03"] }
    );
    expect(list()).toMatchObject({ months: [], purges: [{ passes: 2 }] });
    const report = office.call<{ html: string }>("outputs.render", {
      output: "purge-report",
      record: reports[0]?.id,
    });
    expect(report.html).toContain("01.03.2026 – 31.03.2026");
    expect(read()).toEqual(sheet);
    expect(office.day(person.id, "2026-03-31")).toMatchObject({
      workedMin: 480,
    });
    expect(
      office.read(
        "SELECT count(*) AS n FROM entrycontrol_pass WHERE passed_at < '2026-04-01'"
      )
    ).toEqual([{ n: 0 }]);
    // Worked out again without its readings the month would be a month of absence.
    expect(
      office.refusal("timesheet.unlock", { period: "2026-03", reason: WHY })
    ).toBe("BLOCKED");
  });

  it("writes a report for each run of months", () => {
    const office = createOffice("2026-01-05");
    const person = office.person("Ayşe Kaya");
    const reader = office.terminal();
    office.at("2026-06-01");
    office.take(reader, [
      ...line(person["card_code"], "2026-01-06", "08:00", "17:00"),
      ...line(person["card_code"], "2026-02-06", "08:00", "17:00"),
      ...line(person["card_code"], "2026-03-06", "08:00", "17:00"),
      ...line(person["card_code"], "2026-04-06", "08:00", "17:00"),
    ]);
    office.call("core.settings.save", {
      key: "consent.retentionMonths",
      value: 1,
    });
    for (const period of ["2026-01", "2026-02", "2026-03", "2026-04"]) {
      office.call("timesheet.calculate", { period });
      office.call("timesheet.approve", { period });
    }
    expect(
      office
        .call<{ reports: { passes: number }[] }>("consent.retention.purge", {
          periods: ["2026-04", "2026-02", "2026-01"],
        })
        .reports.map(({ passes }) => passes)
    ).toEqual([4, 2]);
  });
});

describe("the destruction of corrected readings", () => {
  it("takes a reading with the rows that took it back or gave it to a holder, once", () => {
    const office = createOffice("2026-03-02");
    const person = office.person("Ayşe Kaya");
    const holder = office.person("Can Ak");
    const reader = office.terminal();
    office.at("2026-05-20");
    office.take(reader, [
      ...line(person["card_code"], "2026-03-02", "08:00", "17:00"),
      ...line("777", "2026-03-03", "08:00", "17:00"),
    ]);
    office.call("punches.unknown.assign", { code: "777", staff: holder.id });
    const wrong = office.call<{ id: string }>("punches.manual.add", {
      staff: person.id,
      day: "2026-03-02",
      time: "19:00",
      way: "out",
      reason: WHY,
    });
    office.call("punches.void", { id: wrong.id, reason: WHY });
    office.call("core.settings.save", {
      key: "consent.retentionMonths",
      value: 1,
    });
    office.call("timesheet.calculate", { period: "2026-03" });
    office.call("timesheet.approve", { period: "2026-03" });
    expect(
      office.call<{ months: object[] }>("consent.retention.list").months
    ).toMatchObject([{ period: "2026-03", passes: 5 }]);
    expect(
      office.call("consent.retention.purge", { periods: ["2026-03"] })
    ).toMatchObject({ reports: [{ passes: 5 }] });
    expect(office.read("SELECT count(*) AS n FROM entrycontrol_pass")).toEqual([
      { n: 0 },
    ]);
  });
});

describe("S10: a person who left", () => {
  it("has no day after the last one, and their card belongs to nobody", () => {
    const office = createOffice("2026-04-01");
    const person = office.person("Ayşe Kaya");
    const reader = office.terminal();
    office.at("2026-04-08");
    expect(
      office.refusal("staff.leave", { staff: person.id, leftOn: "2026-04-09" })
    ).toBe("INVALID");
    office.call("staff.leave", { staff: person.id, leftOn: "2026-04-06" });
    expect(
      office.refusal("staff.leave", { staff: person.id, leftOn: "2026-04-06" })
    ).toBe("WRONG_STATUS");
    expect(
      office.take(reader, [
        ...line(person["card_code"], "2026-04-06", "08:00", "17:00"),
        ...line(person["card_code"], "2026-04-07", "08:00"),
      ])
    ).toMatchObject({ added: 3, unknown: 1 });
    expect(office.day(person.id, "2026-04-06")).toMatchObject({
      state: "present",
    });
    expect(office.day(person.id, "2026-04-07")).toMatchObject({
      status: "not_employed",
      dayCode: "",
    });
    expect(office.rows("staff.credential")[0]?.["state"]).toBe("passive");
    expect(office.rows("staff.employee", { active: false })).toHaveLength(1);
    // The card may be another person's from now on.
    office.person("Berk Ata", { card_code: person["card_code"] });
    office.call("staff.return", { staff: person.id, hiredOn: "2026-04-08" });
    expect(
      office.refusal("staff.return", {
        staff: person.id,
        hiredOn: "2026-04-08",
      })
    ).toBe("WRONG_STATUS");
    expect(
      office.refusal("staff.leave", { staff: "yok", leftOn: "2026-04-06" })
    ).toBe("NOT_FOUND");
  });

  it("still reads the way out of the last day", () => {
    const office = createOffice("2026-04-01");
    const person = office.person("Ayşe Kaya");
    office.call("staff.leave", { staff: person.id, leftOn: "2026-04-01" });
    expect(
      office.call("punches.screen.scan", { code: person["card_code"] })
    ).toMatchObject({ isKnown: true });
    office.at("2026-04-02");
    expect(
      office.call("punches.screen.scan", { code: person["card_code"] })
    ).toMatchObject({ isKnown: false });
  });
});

describe("the printed papers and the reports", () => {
  it("prints every output and opens every report", () => {
    const office = createOffice("2026-03-31");
    const department = office.save("staff.department", { name: "Üretim" });
    const person = office.person("Ayşe Kaya", {
      hired_on: "2024-01-10",
      department: department.id,
    });
    const reader = office.terminal();
    office.at("2026-04-03");
    office.take(reader, [
      ...line(person["card_code"], "2026-04-01", "08:20", "18:00"),
      ...line(person["card_code"], "2026-04-02", "08:00"),
    ]);
    const leaves = [
      annual(office, person, "2026-04-06", "2026-04-10", { note: "Köy" }),
      {
        ...annual(office, person, "2026-04-13", "2026-04-13"),
        type: office.leaveType("MAZERET"),
        unit: "hour",
        from_time: "08:00",
        to_time: "10:00",
      },
    ].map((leave) => office.save("leave.leave", leave));
    const print = (output: string, record: string, params = {}) => {
      const paper = office.call<{ html: string; missing: string[] }>(
        "outputs.render",
        { output, record, params }
      );
      expect([output, paper.missing]).toEqual([output, []]);
      return paper.html;
    };
    expect(print("timesheet", "2026-04")).toContain("onaylanmadı");
    expect(print("staff-month", person.id, { period: "2026-04" })).toContain(
      "Tek okuma"
    );
    expect(print("day-list", "2026-04-01")).toContain("Geç kaldı");
    expect(
      print("day-list", "2026-04-01", { department: department.id })
    ).toContain("Üretim");
    const form = print("leave-form", leaves[0]?.id as string);
    expect(form).toContain("5 iş günü");
    // Back on the Monday after the weekend.
    expect(form).toContain("13.04.2026");
    expect(print("leave-form", leaves[1]?.id as string)).not.toContain(
      "yol izni"
    );
    for (const [output, record, params] of [
      ["staff-month", person.id, {}],
      ["day-list", "dün", {}],
      ["timesheet", "2026", {}],
      ["leave-form", "yok", {}],
      ["purge-report", "yok", {}],
      ["staff-month", "yok", { period: "2026-04" }],
    ] as const)
      expect(
        office.refusal("outputs.render", { output, record, params })
      ).toMatch(/INVALID|NOT_FOUND/);
    for (const { id } of REPORTS)
      expect(
        office.call("dashboard.report.page", {
          id,
          request: { filters: {}, page: 0, pageSize: 20 },
        })
      ).toHaveProperty("rows");
  });

  it("prints an approved sheet as it was approved", () => {
    const office = createOffice("2026-03-31");
    const person = office.person("Ayşe Kaya", { hired_on: "2026-03-30" });
    office.at("2026-04-01");
    office.call("timesheet.calculate", { period: "2026-03" });
    office.call("timesheet.approve", { period: "2026-03" });
    const print = () =>
      office.call<{ html: string }>("outputs.render", {
        output: "timesheet",
        record: "2026-03",
      }).html;
    expect(print()).toContain("Ayşe Kaya");
    office.save("staff.employee", { name: "Ayşe Demir" }, person);
    expect(print()).toContain("Ayşe Kaya");
  });
});

describe("the search in the top bar", () => {
  it("finds a person by name, number, T.C. number and card", () => {
    const office = createOffice("2026-04-01");
    const department = office.save("staff.department", { name: "Depo" });
    const person = office.person("Işıl Çakır", {
      code: "A-17",
      tckn: "10000000146",
      department: department.id,
    });
    for (const text of ["isil", "a-17", "10000000146", person["card_code"]])
      expect([
        text,
        office.call<{ id: string }[]>("shell.search", { text }),
      ]).toMatchObject([
        text,
        [
          {
            kind: EMPLOYEE.id,
            id: person.id,
            title: "Işıl Çakır",
            subtitle: "Sicil A-17 · Depo",
          },
        ],
      ]);
    office.call("staff.leave", { staff: person.id, leftOn: "2026-04-01" });
    expect(office.call("shell.search", { text: "isil" })).toMatchObject([
      { subtitle: "Sicil A-17 · Depo · Ayrıldı" },
    ]);
    expect(office.call("shell.firstRun")).toMatchObject({ due: false });
  });
});
