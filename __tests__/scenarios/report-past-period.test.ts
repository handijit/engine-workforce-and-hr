import { REPORTS } from "@handijitcom/engine-workforce-and-hr";
import { describe, expect, it } from "vitest";

import { createOffice, line } from "../support/office";
import type { Office, Row } from "../support/office";

/** The reports of a period, asked for February; the others say today's state. */
const DATED = [
  "absence",
  "corrections",
  "daily",
  "late",
  "leave-usage",
  "timesheet-summary",
] as const;
const FEBRUARY = { from: "2026-02-01", to: "2026-02-28" };
const WORKED = ["02", "03", "04", "05", "06"].map((day) => `2026-02-${day}`);

const rowsOf = (
  office: Office,
  id: string,
  filters: object
): readonly Record<string, unknown>[] =>
  office
    .call<{ rows: { values: Record<string, unknown> }[] }>(
      "dashboard.report.page",
      { id, request: { filters, limit: 200 } }
    )
    .rows.map(({ values }) => values);

/** What every dated report, and the month's sheet, say of February. */
const february = (office: Office) => ({
  reports: DATED.map((id) => [id, rowsOf(office, id, { day: FEBRUARY })]),
  sheet: office.call<{ rows: object[] }>("timesheet.read", {
    period: "2026-02",
  }).rows,
});

/** Two people through a February, each with late days and overtime, one with a leave. */
const openFebruary = () => {
  const office = createOffice("2026-02-02");
  const [ayse, can] = ["Ayşe Kaya", "Can Ak"].map((name) =>
    office.person(name)
  ) as [ReturnType<Office["person"]>, ReturnType<Office["person"]>];
  const reader = office.terminal();
  office.save("leave.leave", {
    staff: can.id,
    type: office.leaveType("YILLIK"),
    starts_on: "2026-02-09",
    ends_on: "2026-02-10",
  });
  office.at("2026-03-02");
  office.take(
    reader,
    WORKED.flatMap((day) => [
      ...line(ayse["card_code"], day, "08:40", "20:00"),
      ...line(can["card_code"], day, "08:00", "17:00"),
    ])
  );
  office.call("punches.manual.add", {
    staff: ayse.id,
    day: "2026-02-11",
    time: "08:00",
    way: "in",
    reason: "Kartını unuttu",
  });
  office.call("punches.manual.add", {
    staff: ayse.id,
    day: "2026-02-11",
    time: "17:00",
    way: "out",
    reason: "Kartını unuttu",
  });
  return { office, ayse, can, reader };
};

describe("a report of a period gone by", () => {
  it("is known here with the reports that say today's state", () => {
    expect(
      REPORTS.filter(({ filters = [] }) =>
        filters.some(({ type }) => type === "dateRange")
      )
        .map(({ id }) => id)
        .toSorted()
    ).toEqual(DATED);
  });

  it.each([
    ["open", 0],
    ["approved", 2],
  ])("is what it was, whatever was written after it, %s", (state, lines) => {
    const { ayse, can, office, reader } = openFebruary();
    if (state === "approved")
      office.call("timesheet.approve", { period: "2026-02" });
    const said = february(office);
    expect(said.reports.map(([, rows]) => rows?.length)).toEqual([
      27,
      2,
      56,
      1,
      1,
      lines,
    ]);
    const shift = () =>
      office
        .rows("shifts.shift-type")
        .find((row) => row["name"] === "Sabah") as Row;
    const pattern = () =>
      office.call<Row>(
        "shifts.schedule:get",
        office.rows("shifts.schedule")[0]?.id
      );
    const card = (id: string) => office.call<Row>("staff.employee:get", id);
    const WEEK = pattern()["days"] as readonly object[];
    const steps: readonly (() => void)[] = [
      () =>
        office.take(
          reader,
          line(ayse["card_code"], "2026-03-02", "09:00", "21:00")
        ),
      () =>
        office.save("leave.leave", {
          staff: can.id,
          type: office.leaveType("YILLIK"),
          starts_on: "2026-03-05",
          ends_on: "2026-03-06",
        }),
      () => office.person("Berk Ata", { hired_on: "2026-03-03" }),
      () =>
        office.call("staff.leave", { staff: ayse.id, leftOn: "2026-03-03" }),
      () =>
        office.call("staff.return", { staff: ayse.id, hiredOn: "2026-03-06" }),
      () =>
        office.call("staff.leave", { staff: ayse.id, leftOn: "2026-03-07" }),
      () =>
        office.call("staff.return", { staff: ayse.id, hiredOn: "2026-03-09" }),
      () => office.undo(),
      // What a day is worked out by, changed from the day on.
      () =>
        office.save(
          "shifts.shift-type",
          {
            starts_at: "09:00",
            break_min: 0,
            late_grace_min: 0,
            early_grace_min: 0,
            overtime_after_min: 600,
          },
          shift()
        ),
      () => office.save("shifts.shift-type", { ends_at: "18:00" }, shift()),
      () =>
        office.save(
          "shifts.schedule",
          { anchor_on: "2026-03-09", days: [...WEEK].reverse() },
          pattern()
        ),
      () =>
        office.call("core.rules.save", {
          rules: [
            { key: "attendance.nightStart", value: "19:00" },
            { key: "attendance.nightEnd", value: "07:00" },
            { key: "punches.dedupMinutes", value: 60 },
            { key: "attendance.overtimeNeedsApproval", value: true },
          ],
        }),
      () =>
        office.save("shifts.holiday", {
          day: "2026-03-20",
          name: "Bayram",
          kind: "official",
        }),
      () =>
        office.call("shifts.override", {
          staff: [can.id],
          from: "2026-03-10",
          to: "2026-03-12",
          shiftType: null,
        }),
      () =>
        office.call("shifts.assign", {
          staff: [can.id],
          schedule: pattern().id,
          startsOn: "2026-03-18",
        }),
      () =>
        office.call("staff.credential.issue", { staff: can.id, kind: "qr" }),
      () => office.save("staff.employee", { name: "Can Ak" }, card(can.id)),
    ];
    steps.forEach((step, index) => {
      office.at(`2026-03-${String(index + 3).padStart(2, "0")}`);
      step();
      expect(february(office), String(index)).toEqual(said);
    });
    // Every day of the month worked out again says the same.
    if (state === "open") {
      office.call("attendance.rebuild", {
        from: "2026-02-01",
        to: "2026-02-28",
      });
      expect(february(office), "worked out again").toEqual(said);
    }
    office.pack();
    expect(february(office), "the journal packed").toEqual(said);
  });

  it("keeps the days worked before somebody left and came back", () => {
    const { ayse, office, reader } = openFebruary();
    office.call("staff.leave", { staff: ayse.id, leftOn: "2026-02-27" });
    office.at("2026-03-10");
    office.call("staff.return", { staff: ayse.id, hiredOn: "2026-03-10" });
    expect(office.day(ayse.id, "2026-02-02")).toMatchObject({ lateMin: 40 });
    // Between the two nobody works here.
    expect(office.day(ayse.id, "2026-03-04")).toMatchObject({
      status: "not_employed",
    });
    const write = (day: string) => ({
      staff: ayse.id,
      day,
      time: "08:00",
      way: "in",
      reason: "Kartını unuttu",
    });
    expect(office.refusal("punches.manual.add", write("2026-03-04"))).toBe(
      "INVALID"
    );
    expect(
      office.refusal("punches.manual.add", write("2026-02-12"))
    ).toBeUndefined();
    // A late file of the days before is still theirs, and the plan of that month has them.
    expect(
      office.take(reader, [
        ...line(ayse["card_code"], "2026-02-13", "08:00", "17:00"),
        ...line(ayse["card_code"], "2026-03-04", "08:00"),
      ])
    ).toMatchObject({ added: 3, unknown: 1 });
    expect(
      office.call<{ staff: { id: string }[] }>("shifts.plan", {
        period: "2026-02",
      }).staff
    ).toHaveLength(2);
  });

  it("keeps the overtime an approved month was approved with", () => {
    const { ayse, office } = openFebruary();
    const overtime = () => rowsOf(office, "overtime", {});
    const month = () =>
      office.call<{ countedOvertimeMin: number }[]>("attendance.overtime", {
        period: "2026-02",
      });
    office.call("timesheet.approve", { period: "2026-02" });
    const said = { year: overtime(), month: month() };
    expect(said.year).toMatchObject([{ name: "Ayşe Kaya" }]);
    office.call("core.settings.save", {
      key: "attendance.overtimeNeedsApproval",
      value: true,
    });
    expect({ year: overtime(), month: month() }).toEqual(said);
    // Opened again its days still have the rule they were worked under, until it is taken back.
    office.call("timesheet.unlock", { period: "2026-02", reason: "Yanlış" });
    expect({ year: overtime(), month: month() }).toEqual(said);
    office.call("core.rules.save", {
      from: "2026-02-01",
      rules: [
        { key: "attendance.overtimeNeedsApproval", value: false, version: 1 },
      ],
    });
    office.call("core.rules.save", {
      from: "2026-02-01",
      rules: [
        { key: "attendance.overtimeNeedsApproval", value: true, version: 2 },
      ],
    });
    expect(overtime()).toEqual([]);
    expect(office.day(ayse.id, "2026-02-02")).toMatchObject({
      countedOvertimeMin: 0,
    });
  });
});
