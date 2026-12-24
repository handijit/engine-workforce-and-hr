import { READY_LEAVE_TYPES } from "@handijitcom/engine-workforce-and-hr";
import { describe, expect, it } from "vitest";

import { createOffice, line } from "../support/office";
import type { Row } from "../support/office";

const versionOf = ({ id, version }: Row) => ({ id, version });

describe("the people", () => {
  it("numbers a person, keeps their card and takes a mistake back whole", () => {
    const office = createOffice("2026-04-01");
    const [first, second] = [office.person("Ayşe Kaya"), office.person("Berk")];
    expect([first["code"], second["code"]]).toEqual(["1", "2"]);
    const card = office.save(
      "staff.employee",
      {
        name: "Ayşe Demir",
        tckn: "10000000146",
        birth_date: "1990-05-06",
        code: "50",
        leave_seniority_from: "2020-01-01",
        night_consent: true,
        weekly_hours: 40,
      },
      first
    );
    expect(card).toMatchObject({
      name: "Ayşe Demir",
      tckn: "10000000146",
      birth_date: "1990-05-06",
      code: "50",
      weekly_hours: 40,
      night_consent: true,
      method: "Kart",
      schedule_name: "Hafta içi sabah",
    });
    // Six years by the day the seniority began.
    expect(
      office.rows("staff.employee", {}, "demir")[0]?.["leave_balance"]
    ).toBe(20);
    expect(office.person("Can")["code"]).toBe("51");
    // The form of a person who has a card does not give a second one.
    expect(
      office.refusal("staff.employee:save", {
        ...versionOf(card),
        card_code: "9999",
      })
    ).toBe("INVALID");
    expect(
      office.refusal("staff.employee:save", {
        name: "Derya",
        hired_on: "2026-04-01",
        card_code: first["card_code"],
      })
    ).toBe("CONFLICT");
    expect(office.rows("staff.employee")).toHaveLength(3);
    // Written by mistake: goes with the card and the pattern.
    office.call("staff.employee:remove", versionOf(second));
    expect(office.rows("staff.credential")).toHaveLength(2);
    expect(office.rows("shifts.assignment")).toHaveLength(2);
    office.call("punches.screen.scan", { code: card["card_code"] });
    expect(office.refusal("staff.employee:remove", versionOf(card))).toBe(
      "BLOCKED"
    );
    office.person("Berk Ata", { schedule: null, card_code: null });
    expect(
      office.rows("staff.employee", {}, "berk").map((row) => row["method"])
    ).toEqual([null]);
    office.undo();
    expect(office.rows("staff.employee", {}, "berk")).toEqual([]);
    // The next one back is the removal above it.
    expect(office.call("core.undo.peek")).toMatchObject({
      label: "Berk silindi",
    });
  });

  it("changes a person's pattern from today on", () => {
    const office = createOffice("2026-04-01");
    const other = office.save("shifts.schedule", {
      name: "Hep akşam",
      cycle_days: 1,
      anchor_on: "2026-01-01",
      days: [{ shift: office.shift("Akşam") }],
    });
    const person = office.person("Ayşe Kaya");
    office.save("staff.employee", { schedule: other.id }, person);
    expect(
      office
        .rows("shifts.assignment")
        .map((row) => [row["schedule_name"], row["starts_on"], row["ends_on"]])
    ).toEqual([
      ["Hep akşam", "2026-04-01", null],
      ["Hafta içi sabah", "2026-01-05", "2026-03-31"],
    ]);
    // Picked by mistake: another one the same day takes its place.
    const kept = office.rows("staff.employee")[0] as Row;
    office.save(
      "staff.employee",
      { schedule: office.rows("shifts.schedule", {}, "sabah")[0]?.id },
      kept
    );
    expect(
      office
        .rows("shifts.assignment")
        .map((row) => [row["schedule_name"], row["starts_on"], row["ends_on"]])
    ).toEqual([
      ["Hafta içi sabah", "2026-04-01", null],
      ["Hafta içi sabah", "2026-01-05", "2026-03-31"],
    ]);
  });

  it("changes a person who has both a card and a QR code", () => {
    const office = createOffice("2026-04-01");
    const person = office.person("Ayşe Kaya");
    for (const code of [null, "9001"])
      office.call("staff.credential.issue", {
        staff: person.id,
        kind: code === null ? "qr" : "card",
        code,
      });
    // As a form or a cell sends it: every value the row showed, one of them changed.
    const shown = office.call<Row>("staff.employee:get", person.id);
    office.save(
      "staff.employee",
      { card_code: shown["card_code"], title: "Usta" },
      shown
    );
    for (const { code } of office.rows("staff.credential") as (Row & {
      code: string;
    })[]) {
      const now = office.call<Row>("staff.employee:get", person.id);
      expect(
        office.refusal("staff.employee:save", {
          id: now.id,
          version: now.version,
          card_code: code,
        })
      ).toBeUndefined();
    }
  });

  it("gives, renews and stops a card", () => {
    const office = createOffice("2026-04-01");
    const person = office.person("Ayşe Kaya");
    const [card] = office.rows("staff.credential") as [Row];
    const { id } = office.call<{ id: string }>("staff.credential.replace", {
      id: card.id,
      reason: "lost",
      code: "2001",
    });
    office.save(
      "staff.credential",
      { label: "Yeni kart" },
      office.rows("staff.credential", { state: ["active"] })[0]
    );
    expect(
      office
        .rows("staff.credential")
        .map((row) => [row["code"], row["state"], row["label"]])
        .sort()
    ).toEqual([
      ["1001", "lost", null],
      ["2001", "active", "Yeni kart"],
    ]);
    office.call("staff.credential.stop", { id });
    expect(office.refusal("staff.credential.stop", { id })).toBe(
      "WRONG_STATUS"
    );
    expect(office.refusal("staff.credential.stop", { id: "yok" })).toBe(
      "NOT_FOUND"
    );
    const saved = office.save("staff.credential", {
      staff: person.id,
      kind: "card",
      code: "3001",
    });
    expect(
      office.refusal("staff.credential:save", {
        staff: person.id,
        kind: "card",
      })
    ).toBe("INVALID");
    // A card nobody was read by goes (an import is taken back so); one with a reading stays.
    office.call("staff.credential:remove", versionOf(saved));
    expect(office.rows("staff.credential", {}, "3001")).toEqual([]);
    const read = office.save("staff.credential", {
      staff: person.id,
      kind: "card",
      code: "3002",
    });
    office.call("punches.screen.scan", { code: "3002" });
    expect(office.refusal("staff.credential:remove", versionOf(read))).toBe(
      "BLOCKED"
    );
    const qr = office.call<{ id: string }>("staff.credential.issue", {
      staff: person.id,
      kind: "qr",
    });
    office.call("staff.credential.replace", { id: qr.id, reason: "damaged" });
    expect(
      office.rows("staff.employee")[0]?.["method"]?.toString().split(",").sort()
    ).toEqual(["Kart", "QR"]);
  });

  it("keeps a department's name its own", () => {
    const office = createOffice("2026-04-01");
    const kitchen = office.save("staff.department", { name: "İmalat" });
    expect(office.refusal("staff.department:save", { name: "imalat" })).toBe(
      "CONFLICT"
    );
    const renamed = office.save("staff.department", { name: "Depo" }, kitchen);
    expect(renamed).toMatchObject({ name: "Depo", staff_count: 0 });
    office.call("staff.department:remove", versionOf(renamed));
    expect(office.rows("staff.department")).toEqual([]);
  });
});

describe("the patterns", () => {
  it("makes the ready lists once and keeps what is used", () => {
    const office = createOffice("2026-04-01");
    for (const channel of ["shifts.setup", "leave.setup", "devices.setup"])
      expect(office.call(channel)).toEqual({ added: 0 });
    expect(office.rows("leave.type")).toHaveLength(READY_LEAVE_TYPES.length);
    const [morning] = office.rows("shifts.shift-type", {}, "sabah") as [Row];
    expect(office.refusal("shifts.shift-type:remove", versionOf(morning))).toBe(
      "BLOCKED"
    );
    const copy = {
      code: "s",
      name: "Kopya",
      starts_at: "08:00",
      ends_at: "12:00",
      break_min: 0,
    };
    expect(office.refusal("shifts.shift-type:save", copy)).toBe("CONFLICT");
    const half = office.save("shifts.shift-type", { ...copy, code: "Y" });
    office.save("shifts.shift-type", { active: false }, half);
    expect(office.rows("shifts.shift-type", { active: false })).toHaveLength(1);
    office.call("shifts.shift-type:remove", {
      id: half.id,
      version: half.version + 1,
    });

    const [schedule] = office.rows("shifts.schedule") as [Row];
    office.person("Ayşe Kaya");
    expect(office.refusal("shifts.schedule:remove", versionOf(schedule))).toBe(
      "BLOCKED"
    );
    expect(
      office.refusal("shifts.schedule:save", {
        name: "Yanlış",
        cycle_days: 1,
        anchor_on: "2026-01-01",
        days: [{ shift: "yok" }],
      })
    ).toBe("INVALID");
    const spare = office.save("shifts.schedule", {
      name: "Yedek",
      cycle_days: 2,
      anchor_on: "2026-01-01",
      days: [{ shift: morning.id }, { shift: null }],
    });
    office.call("shifts.schedule:remove", versionOf(spare));
  });

  it("assigns many at once, sets single days apart and shows the month", () => {
    const office = createOffice("2026-04-01");
    const people = [office.person("Ayşe"), office.person("Berk")];
    const staff = people.map(({ id }) => id);
    const evening = office.save("shifts.schedule", {
      name: "Akşam",
      cycle_days: 1,
      anchor_on: "2026-01-01",
      days: [{ shift: office.shift("Akşam") }],
    });
    expect(
      office.refusal("shifts.assign", {
        staff,
        schedule: evening.id,
        startsOn: "2026-04-10",
        endsOn: "2026-04-01",
      })
    ).toBe("INVALID");
    expect(
      office.call("shifts.assign", {
        staff,
        schedule: evening.id,
        startsOn: "2026-04-10",
        endsOn: "2026-04-20",
      })
    ).toEqual({ count: 2 });
    expect(
      office.refusal("shifts.assign", {
        staff,
        schedule: evening.id,
        startsOn: "2026-04-15",
      })
    ).toBe("CONFLICT");
    expect(
      office.call("shifts.override", {
        staff,
        from: "2026-04-11",
        to: "2026-04-12",
        shiftType: null,
        reason: "Boya",
      })
    ).toEqual({ count: 4 });
    // The same day again is the same row.
    office.call("shifts.override", {
      staff: [staff[0]],
      from: "2026-04-11",
      to: "2026-04-11",
      shiftType: office.shift("Gece"),
    });
    office.call("shifts.holidays.accept", {
      year: 2026,
      days: ["2026-04-23"],
    });
    office.save("leave.leave", {
      staff: staff[0],
      type: office.leaveType("RAPOR"),
      starts_on: "2026-04-14",
      ends_on: "2026-04-14",
      unit: "day",
    });
    const plan = office.call<{
      days: { day: string; holiday: string | null }[];
      staff: {
        name: string;
        days: {
          kind: string;
          shiftCode: string;
          isOverridden: boolean;
          leave: string | null;
        }[];
      }[];
    }>("shifts.plan", { period: "2026-04" });
    expect(plan.days[22]?.holiday).toContain("Ulusal Egemenlik");
    const [ayse, berk] = plan.staff;
    expect(ayse?.days[8]).toMatchObject({ shiftCode: "S", leave: null });
    expect(ayse?.days[10]).toMatchObject({
      shiftCode: "G",
      isOverridden: true,
    });
    expect(berk?.days[10]).toMatchObject({ kind: "off", isOverridden: true });
    expect(ayse?.days[13]).toMatchObject({ shiftCode: "A", leave: "R" });
    // After the last pattern nothing is planned.
    expect(ayse?.days[25]).toMatchObject({ kind: "none", shiftCode: "" });
    expect(
      office.call<{ staff: object[] }>("shifts.plan", {
        period: "2026-04",
        staff: staff[1],
      }).staff
    ).toHaveLength(1);

    const [row] = office.rows("shifts.day-override", { staff: [staff[1]] });
    expect(
      office.refusal("shifts.day-override:save", {
        staff: staff[1],
        day: row?.["day"],
        shift_type: null,
      })
    ).toBe("CONFLICT");
    const moved = office.save(
      "shifts.day-override",
      { day: "2026-04-13" },
      row
    );
    office.call("shifts.day-override:remove", versionOf(moved));
    expect(office.rows("shifts.day-override")).toHaveLength(3);
  });

  it("changes and removes who follows what, and counts their leaves again", () => {
    const office = createOffice("2026-04-01");
    const person = office.person("Ayşe Kaya", { hired_on: "2024-01-10" });
    const everyday = office.save("shifts.schedule", {
      name: "Her gün",
      cycle_days: 1,
      anchor_on: "2026-01-01",
      days: [{ shift: office.shift("Sabah") }],
    });
    office.save("leave.leave", {
      staff: person.id,
      type: office.leaveType("YILLIK"),
      starts_on: "2026-04-06",
      ends_on: "2026-04-12",
      unit: "day",
    });
    const days = () => office.rows("leave.leave")[0]?.["work_days"];
    expect(days()).toBe(5);
    const [kept] = office.rows("shifts.assignment") as [Row];
    const changed = office.save(
      "shifts.assignment",
      { schedule: everyday.id },
      kept
    );
    expect(days()).toBe(7);
    const ended = office.save(
      "shifts.assignment",
      { ends_on: "2026-04-30" },
      changed
    );
    office.call("shifts.assignment:remove", versionOf(ended));
    expect(days()).toBe(6);
    office.save("shifts.assignment", {
      staff: person.id,
      schedule: everyday.id,
      starts_on: "2026-04-01",
    });
    expect(days()).toBe(7);
    const holiday = office.save("shifts.holiday", {
      day: "2026-04-07",
      name: "Kuruluş günü",
      kind: "administrative",
    });
    expect(days()).toBe(6);
    const again = { day: "2026-04-07", name: "Başka", kind: "official" };
    expect(office.refusal("shifts.holiday:save", again)).toBe("CONFLICT");
    const half = office.save(
      "shifts.holiday",
      { day: "2026-04-08", kind: "half_day", half_from: "13:00" },
      holiday
    );
    expect(days()).toBe(7);
    office.call("shifts.holiday:remove", versionOf(half));
    office.undo();
    expect(
      office.rows("shifts.holiday", { day: { from: "2026-04-01", to: null } })
    ).toHaveLength(1);
    expect(office.refusal("shifts.holidays.suggest", { year: 1900 })).toBe(
      "INVALID"
    );
  });

  it("keeps each leave type's letter its own", () => {
    const office = createOffice("2026-04-01");
    const [yearly] = office.rows("leave.type", {}, "yıllık") as [Row];
    const type = { code: "DOGUM", name: "Doğum izni", day_code: "y" };
    expect(office.refusal("leave.type:save", type)).toBe("CONFLICT");
    expect(office.refusal("leave.type:save", { ...type, day_code: "D" })).toBe(
      "INVALID"
    );
    const saved = office.save("leave.type", { ...type, day_code: "dğ" });
    expect(saved["day_code"]).toBe("DĞ");
    const person = office.person("Ayşe Kaya");
    office.save("leave.leave", {
      staff: person.id,
      type: yearly.id,
      starts_on: "2026-04-06",
      ends_on: "2026-04-06",
      unit: "day",
    });
    expect(office.refusal("leave.type:remove", versionOf(yearly))).toBe(
      "BLOCKED"
    );
    office.call("leave.type:remove", versionOf(saved));
  });
});

describe("the readers and their files", () => {
  it("tells a silent reader after a whole shift, never over a weekend", () => {
    const office = createOffice("2026-04-02");
    const person = office.person("Ayşe Kaya");
    const reader = office.terminal();
    const state = () =>
      office
        .call<{ id: string; state: string }[]>("devices.status")
        .find(({ id }) => id === reader)?.state;
    expect(state()).toBe("waiting");
    office.at("2026-04-03", "18:00");
    office.take(
      reader,
      line(person["card_code"], "2026-04-03", "08:00", "17:00")
    );
    office.at("2026-04-05", "18:00");
    expect(state()).toBe("current");
    office.at("2026-04-06", "18:00");
    expect(state()).toBe("silent");
    expect(
      office.call<{ items: object[] }>("dashboard.today").items
    ).toContainEqual(
      expect.objectContaining({ group: "reader", record: reader })
    );
    const [row] = office.rows("devices.point", { kind: ["card_terminal"] });
    const off = office.save("devices.point", { active: false }, row);
    expect(state()).toBe("unused");
    expect(office.refusal("devices.point:remove", versionOf(off))).toBe(
      "BLOCKED"
    );
    const qr = office.save("devices.point", {
      name: "Bahçe",
      kind: "qr_terminal",
      direction: "in",
    });
    expect(qr["kind"]).toBe("qr_terminal");
    office.call("devices.point:remove", versionOf(qr));
    expect(
      office.refusal("devices.point:save", {
        name: "elle",
        kind: "screen",
        direction: "both",
      })
    ).toBe("INVALID");
  });

  it("knows a terminal's file without headers and remembers its columns", () => {
    const office = createOffice("2026-04-02");
    const person = office.person("Ayşe Kaya", { card_code: "17" });
    const reader = office.terminal();
    office.at("2026-04-04");
    // A terminal's own log: the number, the moment and codes of its own, no header.
    const log = [
      "       17\t2026-04-02 07:58:11\t1\t0\t1\t0",
      "       17\t2026-04-02 17:02:40\t1\t1\t1\t0",
      "",
    ].join("\r\n");
    const file = office.open(reader, log, "1_attlog.dat");
    expect(file).toMatchObject({
      rows: 2,
      mapping: { code: 0, date: 1, time: null },
    });
    expect(office.take(reader, log, "1_attlog.dat").added).toBe(2);
    expect(office.day(person.id, "2026-04-02")).toMatchObject({
      state: "present",
      workedMin: 484,
    });
    // The day and the clock apart, the number last.
    expect(
      office.open(reader, "03.04.2026;08:00;17\r\n03.04.2026;17:00;17").mapping
    ).toMatchObject({ code: 2, date: 0, time: 1 });
    expect(
      office.open(reader, "03.04.2026;08:00\r\n03.04.2026;17:00").mapping
    ).toMatchObject({ code: null });
    expect(
      office.refusal("punches.import.read", {
        reader,
        fileName: "boş.csv",
        bytes: new Uint8Array(),
      })
    ).toBe("INVALID");
    expect(
      office.refusal("punches.import.read", {
        reader,
        fileName: "eski.xls",
        bytes: new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
      })
    ).toBe("INVALID");
    expect(
      office.refusal("punches.import.read", {
        reader: "yok",
        fileName: "a.csv",
        bytes: new Uint8Array([49]),
      })
    ).toBe("NOT_FOUND");
  });

  it("keeps the chosen columns for the reader's next file", () => {
    const office = createOffice("2026-04-02");
    const person = office.person("Ayşe Kaya", { card_code: "17" });
    const reader = office.terminal();
    office.at("2026-04-05");
    const text = (day: string) =>
      `Bilmem;Ne zaman;Kaçta;Yön\r\n17;${day};08:00;C/In\r\n17;${day};17:00;Çıkış\r\n;${day};17:00;\r\n17;yarın;08:00;`;
    const first = office.open(reader, text("02.04.2026"));
    const mapping = { code: 0, date: 1, time: 2, direction: 3, result: null };
    expect(
      office.refusal("punches.import.preview", {
        reader,
        token: first.token,
        mapping: { ...mapping, code: null },
      })
    ).toBe("INVALID");
    const taken = office.call<{ errors: object[]; added: number }>(
      "punches.import.commit",
      { reader, token: first.token, mapping }
    );
    expect(taken).toMatchObject({
      added: 2,
      errors: [{ row: 4 }, { row: 5 }],
    });
    expect(
      office.refusal("punches.import.preview", {
        reader,
        token: first.token,
        mapping,
      })
    ).toBe("NOT_FOUND");
    expect(office.open(reader, text("03.04.2026")).mapping).toMatchObject(
      mapping
    );
    // Another program's export: the kept columns are not in it.
    expect(
      office.open(reader, "Kart No;Tarih Saat\r\n17;03.04.2026 08:00").mapping
    ).toMatchObject({ code: 0, date: 1 });
    // The reader's columns change with the next file.
    const swapped = office.open(
      reader,
      "Ne zaman;Kaçta;Kart No\r\n03.04.2026;08:00;17"
    );
    office.call("punches.import.commit", {
      reader,
      token: swapped.token,
      mapping: { code: 2, date: 0, time: 1 },
    });
    expect(
      office.call<{ rows: unknown[] }>("punches.import.list", {}).rows
    ).toMatchObject([{ errors: 0 }, { errors: 2, reader: "Kapı" }]);
    expect(
      office.refusal("punches.import.commit", {
        reader,
        ...(() => {
          const { token } = office.open(reader, "Kart No;Tarih\r\n;yarın");
          return { token, mapping: { code: 0, date: 1 } };
        })(),
      })
    ).toBe("INVALID");
    expect(office.day(person.id, "2026-04-02")["state"]).toBe("present");
  });

  it("takes a file back and gives it again", () => {
    const office = createOffice("2026-04-02");
    const person = office.person("Ayşe Kaya");
    const reader = office.terminal("Kapı", "in");
    office.at("2026-04-04");
    const lines = [
      ...line(person["card_code"], "2026-04-02", "08:00"),
      ...line("999", "2026-04-02", "08:01"),
    ];
    const { id } = office.take(reader, lines);
    expect(office.day(person.id, "2026-04-02")["state"]).toBe("incomplete");
    // Given its person meanwhile: the file's reading goes all the same.
    office.call("punches.unknown.assign", { code: "999", staff: person.id });
    expect(office.call("punches.import.undo", { id })).toEqual({ undone: 2 });
    expect(office.refusal("punches.import.undo", { id })).toBe("NOT_FOUND");
    expect(office.day(person.id, "2026-04-02")["state"]).toBe("absent");
    expect(office.take(reader, lines)).toMatchObject({ added: 2 });
  });

  it("takes the files of a watched folder and tells the ones it cannot", () => {
    const office = createOffice("2026-04-02");
    const person = office.person("Ayşe Kaya");
    const reader = office.terminal();
    const [screen] = office.rows("devices.point", { kind: ["screen"] });
    office.at("2026-04-04");
    expect(
      office.refusal("punches.folder.watch", {
        reader: screen?.id,
        folder: "C:\\okuma",
      })
    ).toBe("INVALID");
    office.call("punches.folder.watch", { reader, folder: "C:\\okuma" });
    expect(office.call("punches.folder.list")).toEqual([
      { reader, folder: "C:\\okuma" },
    ]);
    const drop = (fileName: string, text: string) =>
      office.call("punches.folder.take", {
        reader,
        fileName,
        bytes: new TextEncoder().encode(text),
      });
    const broken = () =>
      office
        .call<{ items: { group: string; text: string }[] }>("dashboard.today")
        .items.filter(({ group }) => group === "folder")
        .map(({ text }) => text);
    expect(drop("bozuk.csv", "a;b\r\nc;d")).toEqual({
      isDone: false,
      added: 0,
    });
    expect(drop("bozuk.csv", "a;b\r\nc;d")).toEqual({
      isDone: false,
      added: 0,
    });
    expect(broken()).toEqual([expect.stringContaining("bozuk.csv: ")]);
    const good = `Kart No;Tarih;Saat\r\n${line(person["card_code"], "2026-04-02", "08:00")[0] as string}`;
    expect(drop("iyi.csv", good)).toEqual({ isDone: true, added: 1 });
    expect(broken()).toEqual([]);
    expect(drop("iyi.csv", good)).toEqual({ isDone: true, added: 0 });
    office.call("punches.folder.watch", { reader, folder: null });
    expect(office.call("punches.folder.list")).toEqual([]);
  });

  it("tells what a terminal refused, and a day out of any shift", () => {
    const office = createOffice("2026-04-02");
    const person = office.person("Ayşe Kaya");
    const reader = office.terminal();
    office.at("2026-04-04");
    const text = `Kart No;Tarih;Saat;Sonuç\r\n${String(person["card_code"])};02.04.2026;08:00;ret`;
    const { mapping, token } = office.open(reader, text);
    office.call("punches.import.commit", { reader, token, mapping });
    expect(
      office.call("punches.list", {
        staff: person.id,
        from: "2026-04-01",
        to: "2026-04-03",
      })
    ).toMatchObject([{ state: "denied", source: "file", day: "2026-04-02" }]);
    expect(
      office.call<{ counts: Record<string, number>; rows: object[] }>(
        "attendance.issues",
        { department: "yok", issue: "off_shift" }
      )
    ).toMatchObject({ counts: { all: 0 }, rows: [] });
    expect(
      office.call("attendance.rebuild", {
        from: "2026-04-01",
        to: "2026-04-03",
      })
    ).toEqual({ days: 3 });
  });
});
