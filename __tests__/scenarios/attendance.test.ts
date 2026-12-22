import {
  daysIn,
  minuteOf,
  timeOf,
  weekdayOf,
} from "@handijitcom/engine-workforce-and-hr";
import { describe, expect, it } from "vitest";

import { createOffice, line } from "../support/office";

const REASON = "Çıkışta okutmayı unuttu";
const clock = (instant: unknown): string => timeOf(minuteOf(String(instant)));

describe("S01: a month by card, from the file to the timesheet", () => {
  it("reads, works out, approves, locks and opens again", () => {
    const office = createOffice("2026-03-31");
    const people = Array.from({ length: 20 }, (_, index) =>
      office.person(`Personel ${String(index + 1)}`)
    );
    const reader = office.terminal();
    const days = daysIn("2026-03-02", "2026-03-31").filter(
      (day) => weekdayOf(day) < 6
    );
    office.at("2026-04-01");
    const [first, second, third] = people;
    const lines = people.flatMap((person) =>
      days.flatMap((day) => {
        if (person === third && day === "2026-03-10") return [];
        let entry = "07:55";
        if (day === "2026-03-04" && person === first) entry = "08:04";
        if (day === "2026-03-04" && person === second) entry = "08:06";
        return line(person["card_code"], day, entry, "17:03");
      })
    );
    expect(office.take(reader, lines)).toMatchObject({
      added: lines.length,
      duplicates: 0,
      unknown: 0,
      errorCount: 0,
    });
    expect(office.day(first?.id as string, "2026-03-04")).toMatchObject({
      lateMin: 0,
      state: "present",
      dayCode: "X",
      workedMin: 479,
    });
    expect(office.day(second?.id as string, "2026-03-04")).toMatchObject({
      lateMin: 6,
      state: "late",
    });
    expect(office.day(third?.id as string, "2026-03-10")).toMatchObject({
      state: "absent",
      dayCode: "D",
      missingMin: 480,
    });

    expect(office.refusal("timesheet.approve", { period: "2026-03" })).toBe(
      "WRONG_STATUS"
    );
    expect(office.call("timesheet.calculate", { period: "2026-03" })).toEqual({
      openIssues: 0,
      staff: 20,
    });
    expect(office.call("timesheet.approve", { period: "2026-03" })).toEqual({
      approvalNo: 1,
      staff: 20,
    });
    const sheet = office.call<{
      status: string;
      rows: { name: string; days: string[]; totals: Record<string, number> }[];
    }>("timesheet.read", { period: "2026-03" });
    expect(sheet.status).toBe("approved");
    const row = sheet.rows.find(({ name }) => name === "Personel 3");
    expect(row?.days[9]).toBe("D");
    expect(row?.totals).toMatchObject({
      workedDays: days.length - 1,
      weeklyOff: 9,
      absent: 1,
    });

    // The month is closed to every kind of change.
    const late = line(first?.["card_code"], "2026-03-05", "12:00");
    const file = office.open(reader, late);
    expect(
      office.refusal("punches.import.commit", {
        reader,
        token: file.token,
        mapping: file.mapping,
      })
    ).toBe("PERIOD_LOCKED");
    for (const [channel, input] of [
      [
        "punches.manual.add",
        {
          staff: first?.id,
          day: "2026-03-05",
          time: "12:00",
          way: "in",
          reason: REASON,
        },
      ],
      [
        "leave.leave:save",
        {
          staff: first?.id,
          type: office.leaveType("YILLIK"),
          starts_on: "2026-03-05",
          ends_on: "2026-03-05",
          unit: "day",
        },
      ],
      [
        "shifts.override",
        {
          staff: [first?.id],
          from: "2026-03-05",
          to: "2026-03-05",
          shiftType: null,
        },
      ],
      [
        "shifts.holiday:save",
        { day: "2026-03-05", name: "Tatil", kind: "official" },
      ],
      ["timesheet.calculate", { period: "2026-03" }],
    ] as const)
      expect([channel, office.refusal(channel, input)]).toEqual([
        channel,
        channel === "timesheet.calculate" ? "WRONG_STATUS" : "PERIOD_LOCKED",
      ]);

    // Its other months go on: what is of the closed one is left out and told.
    expect(
      office.take(reader, [
        ...late,
        ...line(first?.["card_code"], "2026-04-01", "08:00"),
      ])
    ).toMatchObject({ added: 1, closed: 1 });

    office.call("timesheet.lock", { period: "2026-03" });
    expect(office.refusal("timesheet.lock", { period: "2026-03" })).toBe(
      "WRONG_STATUS"
    );
    expect(
      office.refusal("timesheet.unlock", { period: "2026-03", reason: "yok" })
    ).toBe("INVALID");
    office.call("timesheet.unlock", {
      period: "2026-03",
      reason: "Bir gün izinliymiş",
    });
    expect(
      office.refusal("timesheet.unlock", {
        period: "2026-03",
        reason: "Bir gün izinliymiş",
      })
    ).toBe("WRONG_STATUS");
    office.save("leave.leave", {
      staff: third?.id,
      type: office.leaveType("MAZERET"),
      starts_on: "2026-03-10",
      ends_on: "2026-03-10",
      unit: "day",
    });
    office.call("timesheet.calculate", { period: "2026-03" });
    expect(office.call("timesheet.approve", { period: "2026-03" })).toEqual({
      approvalNo: 2,
      staff: 20,
    });
    // Both approvals stay in the ledger; the sheet is the last one's.
    expect(
      office.read(
        "SELECT approval_no AS no, count(*) AS n FROM workforce_period_line GROUP BY 1"
      )
    ).toEqual([
      { no: 1, n: 20 },
      { no: 2, n: 20 },
    ]);
    const again = office.call<typeof sheet>("timesheet.read", {
      period: "2026-03",
    });
    expect(again.rows.find(({ name }) => name === "Personel 3")?.days[9]).toBe(
      "M"
    );
    const file2 = office.call<{ fileName: string; bytes: Uint8Array }>(
      "timesheet.csv",
      { period: "2026-03" }
    );
    expect(file2.fileName).toBe("puantaj-2026-03.csv");
    const text = new TextDecoder().decode(file2.bytes);
    expect(text).toContain("Personel 3");
    // A payroll program adds the file's hours up; the paper says them as the screen does.
    expect(text).toContain("Çalışma (saat)");
    const { html } = office.call<{ html: string }>("outputs.render", {
      output: "timesheet",
      record: "2026-03",
    });
    expect(html).toContain("Çalışma (sa:dk)");
    expect(html).toMatch(/<td[^>]*>1\d\d:[0-5]\d<\/td>/);
    expect(html).not.toMatch(/<td[^>]*>\d+\.\d+<\/td>/);
    expect(
      office.call<{ fileName: string }>("outputs.excel", {
        output: "timesheet",
        record: "2026-03",
      }).fileName
    ).toBe("puantaj-2026-03.xlsx");
  });

  it("does not approve a month before its end, or one that has not begun", () => {
    const office = createOffice("2026-04-10");
    office.person("Ayşe Kaya", { hired_on: "2026-04-10" });
    expect(office.refusal("timesheet.calculate", { period: "2026-05" })).toBe(
      "INVALID"
    );
    office.call("timesheet.calculate", { period: "2026-04" });
    office.call("timesheet.calculate", { period: "2026-04" });
    expect(office.refusal("timesheet.approve", { period: "2026-04" })).toBe(
      "BLOCKED"
    );
  });
});

describe("S02: the same file and a second reading", () => {
  it("takes a file once and counts a double reading once", () => {
    const office = createOffice("2026-04-01", {});
    const person = office.person("Ayşe Kaya");
    const reader = office.terminal();
    office.at("2026-04-02");
    const lines = line(
      person["card_code"],
      "2026-04-01",
      "08:00",
      "08:01",
      "17:00"
    );
    office.take(reader, lines);
    const file = office.open(reader, lines, "başka-ad.csv");
    expect(file.isTaken).toBe(true);
    expect(
      office.refusal("punches.import.commit", {
        reader,
        token: file.token,
        mapping: file.mapping,
      })
    ).toBe("CONFLICT");
    // The terminal's next file has the old lines too.
    expect(
      office.take(reader, [
        ...lines,
        ...line(person["card_code"], "2026-04-02", "08:00"),
      ])
    ).toMatchObject({ added: 1, duplicates: 3 });
    expect(
      office
        .call<{ time: string; state: string }[]>("punches.list", {
          staff: person.id,
          from: "2026-04-01",
          to: "2026-04-01",
        })
        .map(({ state, time }) => [time, state])
    ).toEqual([
      ["08:00", "counted"],
      ["08:01", "repeat"],
      ["17:00", "counted"],
    ]);
    expect(office.day(person.id, "2026-04-01")).toMatchObject({
      issues: [],
      workedMin: 480,
    });
  });
});

describe("S03: a night at the end of the month", () => {
  it("writes the night to the day it began and tells the limit", () => {
    const office = createOffice("2026-03-31");
    const night = office.save("shifts.shift-type", {
      code: "N",
      name: "Gece 22",
      starts_at: "22:00",
      ends_at: "06:00",
      break_min: 0,
    });
    const schedule = office.save("shifts.schedule", {
      name: "Hep gece",
      cycle_days: 1,
      anchor_on: "2026-01-01",
      days: [{ shift: night.id }],
    });
    const [plain, told] = [
      office.person("Can Er", { schedule: schedule.id }),
      office.person("Ece Su", { schedule: schedule.id, night_consent: true }),
    ];
    const reader = office.terminal();
    office.at("2026-04-02");
    for (const person of [plain, told])
      office.take(reader, [
        ...line(person["card_code"], "2026-03-31", "21:55"),
        ...line(person["card_code"], "2026-04-01", "06:10"),
      ]);
    const row = office.day(plain.id, "2026-03-31");
    expect(row).toMatchObject({
      nightMin: 485,
      issues: ["night_over_limit"],
      open: [],
      dayCode: "X",
    });
    expect(clock(row["lastOut"])).toBe("06:10");
    expect(office.day(told.id, "2026-03-31")["issues"]).toEqual([]);
    const march = office.call<{ totals: { nightMin: number } }>(
      "attendance.month",
      { staff: plain.id, period: "2026-03" }
    );
    expect(march.totals.nightMin).toBe(485);
    expect(
      office.call<{ kind: string }[]>("attendance.limits", {
        day: "2026-03-31",
        staff: plain.id,
      })
    ).toMatchObject([{ kind: "night", on: "2026-03-31", minutes: 485 }]);
  });
});

describe("S04: a missing reading", () => {
  it("is corrected, voided or accepted, and comes back with a new issue", () => {
    const office = createOffice("2026-03-31");
    const person = office.person("Ayşe Kaya");
    const reader = office.terminal();
    office.at("2026-04-03");
    office.take(reader, [
      ...line(person["card_code"], "2026-04-01", "08:00"),
      ...line(person["card_code"], "2026-04-02", "08:00"),
    ]);
    const waiting = () =>
      office
        .call<{ rows: { day: string; open: string[] }[] }>(
          "attendance.issues",
          {}
        )
        .rows.map(({ day, open }) => [day, ...open]);
    expect(waiting()).toEqual([
      ["2026-04-02", "single_punch"],
      ["2026-04-01", "single_punch"],
    ]);
    const add = {
      staff: person.id,
      day: "2026-04-01",
      time: "17:00",
      way: "out",
    };
    expect(office.refusal("punches.manual.add", { ...add, reason: "" })).toBe(
      "INVALID"
    );
    const before = office.read("SELECT * FROM entrycontrol_pass ORDER BY id");
    office.call("punches.manual.add", { ...add, reason: REASON });
    expect(office.day(person.id, "2026-04-01")).toMatchObject({
      workedMin: 480,
      state: "present",
      open: [],
    });
    const wrong = office.call<{ id: string }>("punches.manual.add", {
      ...add,
      time: "19:00",
      reason: REASON,
    });
    expect(office.day(person.id, "2026-04-01")["overtimeMin"]).toBe(120);
    expect(office.refusal("punches.void", { id: wrong.id, reason: "" })).toBe(
      "INVALID"
    );
    office.call("punches.void", {
      id: wrong.id,
      reason: "Yanlış saat yazıldı",
    });
    expect(office.day(person.id, "2026-04-01")["overtimeMin"]).toBe(0);
    expect(
      office.refusal("punches.void", {
        id: wrong.id,
        reason: "Yanlış saat yazıldı",
      })
    ).toBe("WRONG_STATUS");
    // What the terminal wrote is as it was.
    expect(
      office.read(
        "SELECT * FROM entrycontrol_pass WHERE source = 'file' ORDER BY id"
      )
    ).toEqual(before);

    const accept = {
      staff: person.id,
      day: "2026-04-02",
      issues: ["single_punch"],
    };
    expect(
      office.refusal("attendance.issues.accept", { ...accept, reason: "" })
    ).toBe("INVALID");
    expect(
      office.refusal("attendance.issues.accept", {
        ...accept,
        issues: ["off_shift"],
        reason: REASON,
      })
    ).toBe("CONFLICT");
    office.call("attendance.issues.accept", { ...accept, reason: REASON });
    expect(office.day(person.id, "2026-04-02")).toMatchObject({
      state: "accepted",
      workedMin: 0,
      note: REASON,
    });
    expect(waiting()).toEqual([]);
    // A reading nobody planned brings the day back.
    office.take(
      reader,
      line(person["card_code"], "2026-04-02", "02:10"),
      "gece.csv"
    );
    expect(waiting()).toEqual([["2026-04-02", "off_shift"]]);
    office.call("attendance.issues.accept", {
      ...accept,
      issues: ["off_shift"],
      reason: REASON,
    });
    expect(waiting()).toEqual([]);
    office.call("core.undo");
    expect(waiting()).toEqual([["2026-04-02", "off_shift"]]);
  });

  it("refuses a reading of the future or of a day the person was not here", () => {
    const office = createOffice("2026-04-03");
    const person = office.person("Ayşe Kaya", { hired_on: "2026-04-01" });
    const add = { staff: person.id, way: "in", reason: REASON };
    for (const input of [
      { day: "2026-03-31", time: "08:00" },
      { day: "2026-04-03", time: "23:00" },
    ])
      expect(office.refusal("punches.manual.add", { ...add, ...input })).toBe(
        "INVALID"
      );
    expect(office.refusal("punches.void", { id: "yok", reason: REASON })).toBe(
      "NOT_FOUND"
    );
  });
});

describe("the day as it stands", () => {
  it("counts who came, who is late and who is inside", () => {
    const office = createOffice("2026-04-01");
    const [early, late, , away] = ["Ayşe", "Berk", "Can", "Derya"].map((name) =>
      office.person(name)
    );
    office.save("leave.leave", {
      staff: away?.id,
      type: office.leaveType("RAPOR"),
      starts_on: "2026-04-01",
      ends_on: "2026-04-01",
      unit: "day",
    });
    office.at("2026-04-01", "07:50");
    const look = (view = "all") =>
      office
        .call<{ rows: { name: string; state: string }[] }>("attendance.day", {
          day: "2026-04-01",
          view,
        })
        .rows.map(({ name, state }) => `${name} ${state}`);
    expect(look()).toEqual([
      "Ayşe expected",
      "Berk expected",
      "Can expected",
      "Derya leave",
    ]);
    const scan = (card: unknown) =>
      office.call("punches.screen.scan", { code: card });
    expect(scan(early?.["card_code"])).toMatchObject({
      isKnown: true,
      name: "Ayşe",
      way: "in",
    });
    office.at("2026-04-01", "08:20");
    scan(late?.["card_code"]);
    expect(look()).toEqual([
      "Ayşe inside",
      "Berk inside",
      "Can absent",
      "Derya leave",
    ]);
    expect(look("late")).toEqual(["Berk inside"]);
    expect(look("early")).toEqual([]);
    office.at("2026-04-01", "15:00");
    expect(scan(early?.["card_code"])).toMatchObject({ way: "out" });
    expect(look("early")).toEqual(["Ayşe early"]);
    const today = office.call<{ counts: Record<string, number> }>(
      "dashboard.today"
    );
    expect(today.counts).toEqual({
      all: 4,
      late: 1,
      early: 1,
      absent: 1,
      inside: 1,
      came: 2,
      leave: 1,
    });
    // The next morning, by itself.
    office.at("2026-04-02", "10:00");
    expect(
      office.call<{ counts: Record<string, number> }>("dashboard.today").counts
    ).toMatchObject({ absent: 4, came: 0 });
  });
});
