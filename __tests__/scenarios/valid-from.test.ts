// What makes a day of its readings (a shift's hours, a pattern, the rules) holds from a day on: a day
// before it stays as it was worked out, approved or not.
import { describe, expect, it } from "vitest";

import { createOffice, line } from "../support/office";
import type { Row } from "../support/office";

const MONDAY = "2026-02-02";
const TUESDAY = "2026-02-03";
/** The day the change is made on, a Wednesday. */
const TODAY = "2026-02-04";

/** One person who came at 10:50 and left at 20:00 on two days, looked at on the third. */
const openWeek = () => {
  const office = createOffice(MONDAY);
  const ayse = office.person("Ayşe Kaya");
  const reader = office.terminal();
  office.at(TODAY, "21:00");
  office.take(
    reader,
    [MONDAY, TUESDAY, TODAY].flatMap((day) =>
      line(ayse["card_code"], day, "10:50", "20:00")
    )
  );
  const shift = (): Row =>
    office
      .rows("shifts.shift-type")
      .find((row) => row["name"] === "Sabah") as Row;
  const day = (on: string) => office.day(ayse.id, on);
  const change = (values: object): Row =>
    office.save("shifts.shift-type", values, shift());
  const set = (key: string, value: unknown, more: object = {}): unknown =>
    office.call("core.settings.save", { key, value, ...more });
  return { office, ayse, reader, shift, day, change, set };
};

describe("a change leaves the days before today alone", () => {
  it.each([
    ["the hours", { starts_at: "10:00", ends_at: "19:00" }, "lateMin"],
    ["the break", { break_min: 0 }, "workedMin"],
    ["the late grace", { late_grace_min: 120, starts_at: "10:00" }, "lateMin"],
    ["the overtime threshold", { overtime_after_min: 600 }, "overtimeMin"],
  ])("%s", (_name, values, field) => {
    const { change, day } = openWeek();
    const before = [day(MONDAY), day(TUESDAY), day(TODAY)];
    change(values);
    expect([day(MONDAY), day(TUESDAY)]).toEqual(before.slice(0, 2));
    expect(day(TODAY)[field]).not.toBe(before[2]?.[field]);
  });

  it("the early grace", () => {
    const { ayse, change, day, office, reader } = openWeek();
    office.at("2026-02-06", "21:00");
    office.take(
      reader,
      ["2026-02-05", "2026-02-06"].flatMap((on) =>
        line(ayse["card_code"], on, "08:00", "15:30")
      )
    );
    const before = day("2026-02-05");
    expect(before["earlyMin"]).toBeGreaterThan(0);
    change({ early_grace_min: 120, ends_at: "17:00" });
    expect(day("2026-02-05")).toEqual(before);
    expect(day("2026-02-06")["earlyMin"]).toBe(0);
  });

  it("the pattern's days", () => {
    const { day, office } = openWeek();
    const before = [day(MONDAY), day(TUESDAY)];
    const [row] = office.rows("shifts.schedule") as [Row];
    const pattern = office.call<Row>("shifts.schedule:get", row.id);
    office.save(
      "shifts.schedule",
      { days: Array.from({ length: 7 }, () => ({ shift: null })) },
      pattern
    );
    expect([day(MONDAY), day(TUESDAY)]).toEqual(before);
    expect(day(TODAY)).toMatchObject({ lateMin: 0 });
  });

  it.each([
    ["attendance.nightStart", "19:00", "nightMin"],
    ["attendance.overtimeNeedsApproval", true, "countedOvertimeMin"],
  ])("%s", (key, value, field) => {
    const { day, set } = openWeek();
    const before = [day(MONDAY), day(TUESDAY), day(TODAY)];
    set(key, value);
    expect([day(MONDAY), day(TUESDAY)]).toEqual(before.slice(0, 2));
    expect(day(TODAY)[field]).not.toBe(before[2]?.[field]);
  });

  it("the readings that count as one", () => {
    const { ayse, day, office, reader, set } = openWeek();
    office.take(
      reader,
      [MONDAY, TODAY].flatMap((on) => line(ayse["card_code"], on, "20:10"))
    );
    const before = [day(MONDAY), day(TODAY)];
    set("punches.dedupMinutes", 30);
    expect(day(MONDAY)).toEqual(before[0]);
    expect(day(TODAY)).not.toEqual(before[1]);
  });
});

describe("a change made to hold from an earlier day", () => {
  const BACK = { starts_at: "10:00", ends_at: "19:00", valid_from: TUESDAY };

  it("works out the days from it on, and no day before", () => {
    const { change, day } = openWeek();
    const monday = day(MONDAY);
    change(BACK);
    expect(day(MONDAY)).toEqual(monday);
    expect([day(TUESDAY)["lateMin"], day(TODAY)["lateMin"]]).toEqual([50, 50]);
    // Taken further back, it takes the place of all that was said since.
    change({ starts_at: "09:00", ends_at: "18:00" });
    expect(day(TUESDAY)["lateMin"]).toBe(50);
    change({ starts_at: "10:30", valid_from: MONDAY });
    expect([MONDAY, TUESDAY, TODAY].map((on) => day(on)["lateMin"])).toEqual([
      20, 20, 20,
    ]);
  });

  it("keeps what was said between two changes", () => {
    const { change, day, office, reader, ayse } = openWeek();
    change({ starts_at: "09:00" });
    office.at("2026-02-05", "21:00");
    office.take(
      reader,
      line(ayse["card_code"], "2026-02-05", "10:50", "20:00")
    );
    change({ starts_at: "10:00" });
    const late = () =>
      [MONDAY, TUESDAY, TODAY, "2026-02-05"].map((on) => day(on)["lateMin"]);
    expect(late()).toEqual([170, 170, 110, 50]);
    // From the day between the two on, the days before it stay as they were.
    change({ starts_at: "10:30", valid_from: TODAY });
    expect(late()).toEqual([170, 170, 20, 20]);
  });

  it("is refused for a day to come and for no day at all", () => {
    const { change, day, office, shift } = openWeek();
    const before = day(TODAY);
    for (const valid_from of ["2026-02-05", null])
      expect(
        office.refusal("shifts.shift-type:save", {
          id: shift().id,
          version: shift().version,
          starts_at: "10:00",
          valid_from,
        })
      ).toBe("INVALID");
    expect(
      office.refusal("core.rules.save", {
        from: "2026-02-05",
        rules: [{ key: "attendance.nightStart", value: "19:00" }],
      })
    ).toBe("INVALID");
    expect(
      office.refusal("core.rules.save", {
        from: TODAY,
        rules: [{ key: "attendance.nightStart", value: "yedi" }],
      })
    ).toBe("INVALID");
    // Another name and the same hours change no day, whatever day came with them.
    change({ name: "Erken", valid_from: MONDAY });
    expect(day(TODAY)).toEqual({ ...before, shift: "Erken" });
  });

  it("leaves an approved month alone, opened again or not", () => {
    const office = createOffice("2026-01-05");
    const ayse = office.person("Ayşe Kaya", { hired_on: "2026-01-29" });
    const reader = office.terminal();
    office.at("2026-02-03", "21:00");
    const days = ["2026-01-29", "2026-01-30", MONDAY, TUESDAY];
    office.take(
      reader,
      days.flatMap((on) => line(ayse["card_code"], on, "08:50", "20:00"))
    );
    office.call("timesheet.approve", { period: "2026-01" });
    const late = () => days.map((on) => office.day(ayse.id, on)["lateMin"]);
    expect(late()).toEqual([50, 50, 50, 50]);
    expect(office.call("timesheet.closed", { from: "2026-01-30" })).toEqual([
      "2026-01",
    ]);
    expect(office.call("timesheet.closed", { from: MONDAY })).toEqual([]);
    const sheet = office.call("timesheet.read", { period: "2026-01" });
    const [row] = office
      .rows("shifts.shift-type")
      .filter((each) => each["name"] === "Sabah") as [Row];
    office.save(
      "shifts.shift-type",
      { starts_at: "08:30", valid_from: "2026-01-30" },
      row
    );
    office.call("core.rules.save", {
      from: "2026-01-30",
      rules: [
        { key: "attendance.overtimeNeedsApproval", value: true },
        { key: "attendance.nightStart", value: "19:00" },
      ],
    });
    expect(late()).toEqual([50, 50, 20, 20]);
    expect(office.call("timesheet.read", { period: "2026-01" })).toEqual(sheet);
    // Opened again on purpose, it is worked out by the rules of each of its days.
    office.call("timesheet.unlock", { period: "2026-01", reason: "Yanlış" });
    expect(late()).toEqual([50, 20, 20, 20]);
    expect(office.day(ayse.id, "2026-01-29")).toMatchObject({ nightMin: 0 });
    expect(office.day(ayse.id, "2026-01-30")).toMatchObject({
      nightMin: 60,
      countedOvertimeMin: 0,
    });
  });

  it("counts the leaves from it on again", () => {
    const { ayse, office } = openWeek();
    const leave = (from: string, to: string) =>
      office.save("leave.leave", {
        staff: ayse.id,
        type: office.leaveType("YILLIK"),
        starts_on: from,
        ends_on: to,
        unit: "day",
      }).id;
    const past = leave("2026-01-12", "2026-01-16");
    const ahead = leave("2026-02-09", "2026-02-13");
    const daysOf = (id: string) =>
      office.rows("leave.leave").find((row) => row["id"] === id)?.["work_days"];
    expect([daysOf(past), daysOf(ahead)]).toEqual([5, 5]);
    const [row] = office.rows("shifts.schedule") as [Row];
    const pattern = office.call<Row>("shifts.schedule:get", row.id);
    office.save(
      "shifts.schedule",
      {
        days: (pattern["days"] as object[]).map((each, index) =>
          index < 3 ? each : { shift: null }
        ),
      },
      pattern
    );
    expect([daysOf(past), daysOf(ahead)]).toEqual([5, 3]);
  });
});

describe("the edges of a change", () => {
  /** A person on nights of 22:00 to 06:00, and the shift type of them. */
  const openNights = () => {
    const office = createOffice(MONDAY);
    const night = office.save("shifts.shift-type", {
      code: "N",
      name: "Gece uzun",
      starts_at: "22:00",
      ends_at: "06:00",
      break_min: 0,
    });
    const schedule = office.save("shifts.schedule", {
      name: "Hep gece",
      cycle_days: 1,
      anchor_on: MONDAY,
      days: [{ shift: night.id }],
    });
    const ayse = office.person("Ayşe Kaya", { schedule: schedule.id });
    const reader = office.terminal();
    office.at(TODAY, "12:00");
    office.take(reader, [
      ...line(ayse["card_code"], MONDAY, "22:30"),
      ...line(ayse["card_code"], TUESDAY, "06:00", "22:30"),
      ...line(ayse["card_code"], TODAY, "06:00", "06:10"),
    ]);
    return {
      office,
      night: () => office.call<Row>("shifts.shift-type:get", night.id),
      schedule: () => office.call<Row>("shifts.schedule:get", schedule.id),
      day: (on: string) => office.day(ayse.id, on),
    };
  };

  it("leaves the night that ended this morning to the day it began", () => {
    const { day, night, office } = openNights();
    const before = [day(MONDAY), day(TUESDAY)];
    expect(before[1]).toMatchObject({ lateMin: 30, workedMin: 460 });
    office.save(
      "shifts.shift-type",
      { starts_at: "23:00", ends_at: "05:00" },
      night()
    );
    expect([day(MONDAY), day(TUESDAY)]).toEqual(before);
    // The rules of today judge neither its hours of the night nor its last reading.
    office.call("core.rules.save", {
      from: TODAY,
      rules: [
        { key: "attendance.nightEnd", value: "05:00" },
        { key: "punches.dedupMinutes", value: 30 },
      ],
    });
    expect([day(MONDAY), day(TUESDAY)]).toEqual(before);
    office.call("core.rules.save", {
      from: TUESDAY,
      rules: [{ key: "punches.dedupMinutes", value: 31, version: 1 }],
    });
    expect(day(MONDAY)).toEqual(before[0]);
    expect(day(TUESDAY)).toMatchObject({ workedMin: 450 });
  });

  it.each([
    ["a morning that would take the night's last reading", "06:30", "15:00"],
    ["a night that would take yesterday's evening", "00:00", "08:00"],
  ])(
    "does not let today's new pattern take a reading, %s",
    (_name, from, to) => {
      const { day, office, schedule } = openNights();
      const before = [day(MONDAY), day(TUESDAY)];
      const other = office.save("shifts.shift-type", {
        code: "Y",
        name: "Yeni",
        starts_at: from,
        ends_at: to,
        break_min: 0,
      });
      office.save(
        "shifts.schedule",
        { days: [{ shift: other.id }] },
        schedule()
      );
      expect([day(MONDAY), day(TUESDAY)]).toEqual(before);
      expect(day(TODAY)).toMatchObject({ shift: "Yeni" });
    }
  );

  it("does not give yesterday's night the reading of a shift taken off today", () => {
    const { office } = openNights();
    const night = office
      .rows("shifts.shift-type")
      .find((row) => row["code"] === "N")?.id;
    const schedule = office.save("shifts.schedule", {
      name: "Gece ve sabah",
      cycle_days: 2,
      anchor_on: TUESDAY,
      days: [{ shift: night }, { shift: office.shift("Sabah") }],
    });
    const can = office.person("Can Ak", { schedule: schedule.id });
    office.take(office.terminal("Arka kapı"), [
      ...line(can["card_code"], TUESDAY, "22:00"),
      ...line(can["card_code"], TODAY, "06:00", "07:30"),
    ]);
    const day = (on: string) => office.day(can.id, on);
    const before = day(TUESDAY);
    expect(before).toMatchObject({ workedMin: 480 });
    office.save(
      "shifts.schedule",
      { days: [{ shift: night }, { shift: null }] },
      office.call<Row>("shifts.schedule:get", schedule.id)
    );
    expect(day(TUESDAY)).toEqual(before);
    expect(day(TODAY)).toMatchObject({ shift: null });
    expect(day(TODAY)["firstIn"]).not.toBeNull();
  });

  it("keeps a cycle's order before its first day moves, and turns it from then on", () => {
    const office = createOffice("2026-02-01");
    const [morning, evening] = ["Sabah", "Akşam"].map((name) =>
      office.shift(name)
    );
    const schedule = office.save("shifts.schedule", {
      name: "Üç günde bir",
      cycle_days: 3,
      anchor_on: "2026-02-01",
      days: [{ shift: morning }, { shift: evening }, { shift: null }],
    });
    const ayse = office.person("Ayşe Kaya", { schedule: schedule.id });
    office.at("2026-02-06");
    const codes = () =>
      office
        .call<{ staff: { id: string; days: { shiftCode: string }[] }[] }>(
          "shifts.plan",
          { period: "2026-02" }
        )
        .staff.find(({ id }) => id === ayse.id)
        ?.days.slice(0, 9)
        .map(({ shiftCode }) => shiftCode || "-")
        .join("");
    expect(codes()).toBe("SA-SA-SA-");
    const get = () => office.call<Row>("shifts.schedule:get", schedule.id);
    office.save("shifts.schedule", { anchor_on: "2026-02-06" }, get());
    expect(codes()).toBe("SA-SASA-S");
    // Another length of the cycle, from the fourth on.
    office.save(
      "shifts.schedule",
      {
        cycle_days: 2,
        anchor_on: "2026-02-04",
        days: [{ shift: evening }, { shift: null }],
        valid_from: "2026-02-04",
      },
      get()
    );
    expect(codes()).toBe("SA-A-A-A-");
  });
});

it("is taken back whole", () => {
  const { day, office, set } = openWeek();
  const before = [MONDAY, TUESDAY, TODAY].map(day);
  office.call("core.rules.save", {
    from: TUESDAY,
    rules: [{ key: "attendance.nightStart", value: "19:00" }],
  });
  expect(day(TUESDAY)["nightMin"]).toBe(60);
  office.undo();
  expect([MONDAY, TUESDAY, TODAY].map(day)).toEqual(before);
  // Said again from today and back again on the same day, nothing is left of it.
  set("attendance.nightStart", "19:00");
  set("attendance.nightStart", "20:00", { version: 1 });
  expect([MONDAY, TUESDAY, TODAY].map(day)).toEqual(before);
  expect(
    office.read("SELECT 1 FROM workforce_rule_past WHERE deleted_at IS NULL")
  ).toEqual([]);
});

it("reads a leave type's letter as a name: the days of an open month show the new one, and nothing else of them moves", () => {
  const { office } = openWeek();
  const can = office.person("Can Ak");
  const day = () => office.day(can.id, TUESDAY);
  const type = office.leaveType("MAZERET");
  office.save("leave.leave", {
    staff: can.id,
    type,
    starts_on: TUESDAY,
    ends_on: TUESDAY,
    unit: "day",
  });
  const before = day();
  office.save(
    "leave.type",
    { day_code: "Q" },
    office.call<Row>("leave.type:get", type)
  );
  expect(day()).toEqual({ ...before, dayCode: "Q" });
  expect(before["dayCode"]).not.toBe("Q");
});
