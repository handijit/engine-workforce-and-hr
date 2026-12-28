// The edges of the operations: what a form lets through, what a filter leaves out, what is not there.
import { writeXlsx } from "@handijitcom/data/sheet";
import {
  LEAVE_ENTITY,
  MODULE_LIST,
  defineWorkforceProgram,
} from "@handijitcom/engine-workforce-and-hr";
import { describe, expect, it } from "vitest";

import { createOffice, line } from "../support/office";
import type { Row } from "../support/office";

const REASON = "Yönetici bildirdi";
const versionOf = ({ id, version }: Row) => ({ id, version });

describe("the forms", () => {
  it("refuse what makes no sense, on its own field", () => {
    const office = createOffice("2026-04-01");
    const person = office.person("Ayşe Demir");
    const schedule = office.rows("shifts.schedule")[0]?.id;
    const fieldsOf = (channel: string, values: object): string[] =>
      office
        .answer<{ fields?: { field: string }[] }>(`${channel}:save`, values)
        .fields?.map(({ field }) => field) ?? [];
    const leave = {
      staff: person.id,
      type: office.leaveType("MAZERET"),
      starts_on: "2026-04-06",
      ends_on: "2026-04-06",
      unit: "hour",
    };
    expect([
      fieldsOf("leave.leave", { ...leave, ends_on: "2026-04-03" }),
      fieldsOf("leave.leave", { ...leave, ends_on: "2026-04-07" }),
      fieldsOf("leave.leave", leave),
      fieldsOf("leave.entitlement", {
        staff: person.id,
        accrued_on: "2026-01-01",
        days: 5,
        source: "legal",
      }),
      fieldsOf("leave.entitlement", {
        staff: person.id,
        accrued_on: "2026-01-01",
        days: 0,
        source: "manual",
      }),
      fieldsOf("shifts.shift-type", {
        code: "X",
        name: "Boş",
        starts_at: "08:00",
        ends_at: "08:00",
        break_min: 0,
        late_grace_min: 0,
        early_grace_min: 0,
        overtime_after_min: 0,
      }),
      fieldsOf("shifts.schedule", {
        name: "Kısa",
        cycle_days: 7,
        anchor_on: "2026-04-01",
        days: [{ shift: null }],
      }),
      fieldsOf("shifts.assignment", {
        staff: person.id,
        schedule,
        starts_on: "2026-04-10",
        ends_on: "2026-04-01",
      }),
      fieldsOf("shifts.holiday", {
        day: "2026-04-10",
        name: "Yarım",
        kind: "half_day",
      }),
      fieldsOf("staff.employee", {
        name: "Can",
        hired_on: "2026-01-05",
        birth_date: "2026-02-01",
        leave_seniority_from: "2026-01-01",
      }),
    ]).toEqual([
      ["ends_on"],
      ["ends_on"],
      ["to_time"],
      ["source"],
      ["days"],
      ["ends_at"],
      ["days", "anchor_on"],
      ["ends_on"],
      ["half_from"],
      ["birth_date", "leave_seniority_from"],
    ]);
  });

  it("keep a card's own number, and give one back with Geri al", () => {
    const office = createOffice("2026-04-01");
    const person = office.person("Ayşe Demir", { weekly_hours: null });
    expect(
      office.refusal("staff.credential.issue", {
        staff: person.id,
        kind: "card",
      })
    ).toBe("INVALID");
    const card = office.save("staff.credential", {
      staff: person.id,
      kind: "card",
      code: "777",
    });
    office.save("staff.credential", { label: "Yedek kart" }, card);
    expect(
      office.refusal("staff.credential.replace", { id: card.id, reason: "" })
    ).toBe("INVALID");
    const before = office.rows("staff.credential").length;
    office.save("staff.credential", {
      staff: person.id,
      kind: "card",
      code: "778",
    });
    office.undo();
    expect(office.rows("staff.credential")).toHaveLength(before);
  });

  it("keep and remove a notice", () => {
    const office = createOffice("2026-04-01");
    const person = office.person("Ayşe Demir");
    const notice = office.save("consent.notice", {
      staff: person.id,
      given_on: "2026-04-01",
    });
    office.call("consent.notice:remove", versionOf(notice));
    expect(office.rows("consent.notice")).toEqual([]);
  });

  it("move a single day to another one", () => {
    const office = createOffice("2026-04-01");
    const person = office.person("Ayşe Demir");
    const day = office.save("shifts.day-override", {
      staff: person.id,
      day: "2026-04-08",
      shift_type: office.shift("Akşam"),
    });
    office.save("shifts.day-override", { day: "2026-04-09" }, day);
    expect(
      office.rows("shifts.day-override", { staff: [person.id] })
    ).toMatchObject([{ day: "2026-04-09" }]);
    office.save("shifts.holiday", {
      day: "2026-04-10",
      name: "Tatil",
      kind: "official",
    });
    expect(
      office.rows("shifts.holiday", { day: { from: null, to: "2026-04-08" } })
    ).toEqual([]);
  });
});

describe("the lists", () => {
  it("filter by department, state and an open range", () => {
    const office = createOffice("2026-04-01");
    const department = office.save("staff.department", { name: "Üretim" });
    const person = office.person("Ayşe Demir", { department: department.id });
    const other = office.person("Berk Ata", { schedule: null });
    const reader = office.terminal();
    office.at("2026-04-08");
    office.take(
      reader,
      [person, other].flatMap((each) =>
        line(each["card_code"], "2026-04-06", "08:00")
      )
    );
    const issues = (input: object) =>
      office.call<{ total: number }>("attendance.issues", input).total;
    expect([
      issues({}),
      issues({ department: department.id }),
      issues({ issue: "off_shift" }),
      issues({ issue: "single_punch" }),
    ]).toEqual([2, 1, 0, 2]);
    expect(
      office.call<{ rows: unknown[] }>("timesheet.read", {
        period: "2026-04",
        department: department.id,
      }).rows
    ).toHaveLength(1);
    expect(office.rows("shifts.shift-type", { active: true })).toHaveLength(3);
    office.save("leave.leave", {
      staff: person.id,
      type: office.leaveType("MAZERET"),
      starts_on: "2026-04-07",
      ends_on: "2026-04-07",
      unit: "hour",
      from_time: "08:00",
      to_time: "10:00",
    });
    expect(
      office.rows("leave.leave", { range: { from: "2026-04-01", to: null } })
    ).toHaveLength(1);
    expect(
      office.rows("leave.leave", { range: { from: null, to: "2026-04-01" } })
    ).toEqual([]);
    expect(
      office.call<{ leaves: unknown[] }>("attendance.staff-day", {
        staff: person.id,
        day: "2026-04-07",
      }).leaves
    ).toHaveLength(1);
    // A person without a pattern: the lists say so.
    for (const [output, record, params] of [
      ["day-list", "2026-04-06", {}],
      ["staff-month", other.id, { from: "2026-04-01", to: "2026-04-30" }],
    ] as const)
      expect(
        office.call<{ html: string }>("outputs.render", {
          output,
          record,
          params,
        }).html
      ).toContain("–");
    office.call("core.settings.save", {
      key: "attendance.overtimeNeedsApproval",
      value: true,
    });
    expect(
      office.call("attendance.limits", { day: "2026-04-08" })
    ).toBeTruthy();
    expect(
      office.call("dashboard.report.page", {
        id: "overtime",
        request: { filters: {}, page: 1, pageSize: 20 },
      })
    ).toBeTruthy();
  });

  it("count half an hourly leave: hours not chosen yet are nothing", () => {
    const office = createOffice("2026-04-01");
    const ask = {
      staff: office.person("Ayşe Demir").id,
      from: "2026-04-06",
      to: "2026-04-06",
      unit: "hour",
      fromTime: "08:00",
    };
    expect(office.call("leave.count", ask)).toMatchObject({ days: 0 });
  });

  it("leave out whoever did not work in the month", () => {
    const office = createOffice("2026-04-01");
    const person = office.person("Ayşe Demir", { hired_on: "2026-04-20" });
    office.at("2026-04-15");
    expect(
      office.call<{ rows: unknown[] }>("timesheet.read", { period: "2026-04" })
        .rows
    ).toEqual([]);
    expect(person.id).toBeTruthy();
  });

  it("know the holidays that meet on one day", () => {
    const office = createOffice("2026-04-01");
    const suggest = (year: number) =>
      office.call<{ day: string; name: string; isKept: boolean }[]>(
        "shifts.holidays.suggest",
        { year }
      );
    expect(suggest(2023).find(({ day }) => day === "2023-04-23")?.name).toMatch(
      /, /
    );
    office.call("shifts.holidays.accept", {
      year: 2026,
      days: ["2026-04-23"],
    });
    expect(
      suggest(2026)
        .filter(({ isKept }) => isKept)
        .map(({ day }) => day)
    ).toEqual(["2026-04-23"]);
  });
});

describe("the readings", () => {
  it("of a card whose person was taken back are nobody's again", () => {
    const office = createOffice("2026-04-08");
    const reader = office.terminal();
    office.take(reader, line("7001", "2026-04-07", "08:00"));
    const person = office.person("Ayşe Demir");
    office.call("punches.unknown.assign", { code: "7001", staff: person.id });
    // The card was no step of its own: the person goes.
    office.undo();
    expect(
      office.take(reader, line("7001", "2026-04-08", "08:00"), "2.csv")
    ).toMatchObject({ added: 1, unknown: 1 });
    const other = office.person("Berk Kaya");
    expect(
      office.call("punches.unknown.assign", { code: "7001", staff: other.id })
    ).toMatchObject({ assigned: 1 });
  });

  it("say what is wrong with a file, and forget the oldest one read", () => {
    const office = createOffice("2026-04-08");
    const person = office.person("Ayşe Demir");
    const reader = office.terminal();
    expect(
      office.refusal("punches.import.commit", {
        reader,
        ...(({ mapping, token }) => ({ mapping, token }))(
          office.open(reader, "Kart No;Tarih;Saat\r\n;;")
        ),
      })
    ).toBe("INVALID");
    const files = [1, 2, 3, 4].map((day) =>
      office.open(
        reader,
        line(person["card_code"], `2026-04-0${String(day)}`, "08:00", "17:00")
      )
    );
    const preview = ({ mapping, token }: (typeof files)[number]) =>
      office.refusal("punches.import.preview", { reader, token, mapping });
    expect(files.map(preview)).toEqual([
      "NOT_FOUND",
      undefined,
      undefined,
      undefined,
    ]);
    expect(office.refusal("punches.folder.watch", { reader: "yok" })).toBe(
      "INVALID"
    );
  });

  it("read a file with an unreadable line beside a closed month", () => {
    const office = createOffice("2026-04-02");
    const person = office.person("Ayşe Demir");
    const reader = office.terminal();
    office.take(reader, line(person["card_code"], "2026-03-02", "08:00"));
    expect(
      office.refusal("timesheet.approve", { period: "2026-03" })
    ).toBeTruthy();
    expect(office.refusal("timesheet.approve", { period: "2026-03" })).toBe(
      "BLOCKED"
    );
    office.call("punches.manual.add", {
      staff: person.id,
      day: "2026-03-02",
      time: "17:00",
      way: "out",
      reason: REASON,
    });
    office.call("timesheet.approve", { period: "2026-03" });
    expect(
      office.take(reader, [
        "1001;bozuk;08:00",
        ...line(person["card_code"], "2026-03-05", "08:00"),
        ...line(person["card_code"], "2026-04-01", "08:00"),
      ])
    ).toMatchObject({ added: 1, closed: 1, errorCount: 1 });
    // Exactly the closed month: nothing of it is worked out again.
    expect(
      office.call("attendance.rebuild", {
        from: "2026-03-01",
        to: "2026-03-31",
      })
    ).toMatchObject({ days: 0 });
    // Somebody written late follows the pattern from the first open day.
    const late = office.person("Berk Ata", { hired_on: "2026-01-05" });
    expect(
      office.rows("shifts.assignment", { staff: [late.id] })
    ).toMatchObject([{ starts_on: "2026-04-01" }]);
  });

  it("choose the screen asked for, and show a voided reading as void", () => {
    const office = createOffice("2026-04-01");
    const person = office.person("Ayşe Demir");
    const second = office.save("devices.point", {
      name: "Arka kapı",
      kind: "screen",
      direction: "both",
    });
    office.call("punches.screen.scan", {
      code: person["card_code"],
      reader: second.id,
    });
    const punches = () =>
      office.call<{ id: string; state: string; reader: string }[]>(
        "punches.list",
        { staff: person.id, from: "2026-04-01", to: "2026-04-01" }
      );
    const [punch] = punches();
    expect(punch?.reader).toBe("Arka kapı");
    office.call("punches.void", { id: punch?.id, reason: REASON });
    expect(punches().map(({ state }) => state)).toContain("void");
  });

  it("come from an Excel file with real dates, empty lines left out", () => {
    const office = createOffice("2026-04-08");
    const person = office.person("Ayşe Demir");
    const reader = office.terminal();
    const code = String(person["card_code"]);
    const at = (day: number, hour: number) =>
      new Date(Date.UTC(2026, 3, day, hour, 0));
    const bytes = (rows: (string | Date | null)[][]) =>
      writeXlsx([
        { name: "Okuma", columns: [], rows } as unknown as Parameters<
          typeof writeXlsx
        >[0][number],
      ]);
    const file = office.call<{ token: string; mapping: object; rows: number }>(
      "punches.import.read",
      {
        reader,
        fileName: "okuma.xlsx",
        bytes: bytes([
          [code, at(6, 8)],
          [null, null],
          [code, at(6, 17)],
        ]),
      }
    );
    expect(
      office.call("punches.import.commit", {
        reader,
        token: file.token,
        mapping: file.mapping,
      })
    ).toMatchObject({ added: 2, errorCount: 0 });
    expect(office.day(person.id, "2026-04-06")).toMatchObject({
      status: "present",
    });
  });

  it("say when a file with the known headers has cut lines", () => {
    const office = createOffice("2026-04-08");
    const person = office.person("Ayşe Demir");
    const reader = office.terminal();
    office.take(reader, line(person["card_code"], "2026-04-06", "08:00"));
    const { mapping, token } = office.open(
      reader,
      "Kart No;Tarih;Saat\r\n1001\r\n1002"
    );
    expect(
      office.refusal("punches.import.commit", { reader, token, mapping })
    ).toBe("INVALID");
  });

  it("belong to nobody before the day a person came", () => {
    const office = createOffice("2026-04-08");
    const person = office.person("Ayşe Demir", { hired_on: "2026-04-07" });
    expect(
      office.take(
        office.terminal(),
        line(person["card_code"], "2026-04-06", "08:00")
      )
    ).toMatchObject({ unknown: 1 });
  });
});

describe("the printed days", () => {
  it("say all that happened, and the way back after a long rest", () => {
    const office = createOffice("2026-04-01");
    const person = office.person("Ayşe Demir");
    const resting = office.person("Berk Ata", {
      schedule: office.save("shifts.schedule", {
        name: "Boş",
        cycle_days: 1,
        anchor_on: "2026-01-01",
        days: [{ shift: null }],
      }).id,
    });
    const reader = office.terminal();
    const back = office.terminal("Çıkış", "out");
    office.save("shifts.holiday", {
      day: "2026-04-07",
      name: "Tatil",
      kind: "official",
    });
    office.at("2026-04-08");
    office.take(reader, [
      ...line(person["card_code"], "2026-04-06", "08:30"),
      ...line(person["card_code"], "2026-04-07", "22:00", "23:30"),
    ]);
    office.take(back, line(resting["card_code"], "2026-04-06", "17:00"));
    const list = (day: string) =>
      office.call<{ html: string }>("outputs.render", {
        output: "day-list",
        record: day,
      }).html;
    expect(list("2026-04-06")).toContain("geç geldi");
    expect(list("2026-04-07")).toContain("tatilde çalış");
    const form = (staff: string, day: string) =>
      office.call<{ html: string }>("outputs.render", {
        output: "leave-form",
        record: office.save("leave.leave", {
          staff,
          type: office.leaveType("UCRETSIZ"),
          starts_on: day,
          ends_on: day,
          unit: "day",
        }).id,
      }).html;
    for (const [day, kind, half] of [
      ["2026-04-14", "official", null],
      ["2026-04-15", "half_day", "13:00"],
    ])
      office.save("shifts.holiday", {
        day,
        name: "Tatil",
        kind,
        half_from: half,
      });
    expect(form(person.id, "2026-04-13")).toContain("15.04.2026");
    expect(form(resting.id, "2026-04-13")).toContain("14.04.2026");
  });
});

describe("a program without attachments", () => {
  it("has none of their operations", () => {
    const office = createOffice("2026-04-01", {
      program: defineWorkforceProgram({
        id: "az",
        name: "Az",
        glyph: "program-frame",
        modules: MODULE_LIST.filter((module) => module !== "attachments"),
      }),
    });
    expect(() => office.call("attachment-records", {})).toThrow();
  });
});

it("a leave whose type asks for a document lacks it until its file is there", () => {
  const office = createOffice("2026-04-01");
  const type = office.rows("leave.type").find((row) => row["needs_document"]);
  const leave = office.save("leave.leave", {
    staff: office.person("Ayşe Demir").id,
    type: type?.id,
    starts_on: "2026-04-06",
    ends_on: "2026-04-06",
    unit: "day",
  });
  const lacks = (): unknown =>
    office.rows("leave.leave").find(({ id }) => id === leave.id)?.[
      "lacks_document"
    ];
  const { attachments } = office.engine.services;
  expect(lacks()).toBe(true);
  const paper = attachments.createDocument({
    entity: { type: LEAVE_ENTITY, id: leave.id },
    title: "Rapor",
  });
  expect(lacks()).toBe(true);
  const hash = "a".repeat(64);
  attachments.putFile({
    hash,
    storedName: `${hash}.pdf`,
    size: 1,
    mime: "application/pdf",
    extension: "pdf",
    kind: "pdf",
    width: null,
    height: null,
    thumbnail: null,
  });
  attachments.addVersion({
    documentId: paper.id,
    version: paper.version,
    file: { hash, fileName: "rapor.pdf" },
  });
  expect(lacks()).toBe(false);
});
