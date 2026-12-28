// An import of people taken back after they were used: who has readings, leaves or a month stays, as
// "Sil" keeps them; the file an earlier version left with such a person removed still opens them.
import { expect, it } from "vitest";

import { createOffice, line } from "../support/office";
import type { Office } from "../support/office";

type Undone = {
  readonly done: number;
  readonly skipped: readonly { readonly reason: string }[];
};

const MONDAY = "2026-02-02";
const TUESDAY = "2026-02-03";

/** Two people imported, the first one used; what the undo answers of them. */
const undone = (use: (office: Office, id: string, card: string) => void) => {
  const office = createOffice(MONDAY);
  const { batchId, report } = office.call<{
    batchId: number;
    report: { rows: readonly { id: string }[] };
  }>("staff.employee:import-commit", {
    fileName: "personel.xlsx",
    mapping: { name: 0, hired_on: 1, card_code: 2 },
    rows: [
      ["Ayşe Kaya", "05.01.2026", "2001"],
      ["Can Ak", "05.01.2026", "2002"],
    ],
  });
  const id = report.rows[0]?.id as string;
  office.at("2026-02-04", "21:00");
  use(office, id, "2001");
  const answer = office.call<Undone>("staff.employee:import-undo", batchId);
  return { answer, id, office };
};

const read = (office: Office, _id: string, card: string): void => {
  office.take(office.terminal(), line(card, MONDAY, "08:00", "18:00"));
};
const leave = (office: Office, id: string): string =>
  office.save("leave.leave", {
    staff: id,
    type: office.leaveType("YILLIK"),
    starts_on: "2026-02-05",
    ends_on: "2026-02-06",
    unit: "day",
  }).id;

it.each<[string, (office: Office, id: string, card: string) => void]>([
  ["a reading", read],
  ["a leave", leave],
  [
    "a right to leave",
    (office, id) => {
      office.save("leave.entitlement", {
        staff: id,
        accrued_on: MONDAY,
        days: 5,
        source: "opening",
      });
    },
  ],
  [
    "a notice given",
    (office, id) => {
      office.save("consent.notice", { staff: id, given_on: MONDAY });
    },
  ],
])("keeps an imported person with %s and says why", (_name, use) => {
  const { answer, id, office } = undone(use);
  expect(answer).toMatchObject({
    done: 1,
    skipped: [{ reason: expect.stringContaining("silinmez") as string }],
  });
  expect(office.rows("staff.employee")).toMatchObject([
    { id, name: "Ayşe Kaya", card_code: "2001", active: true },
  ]);
});

it("takes back the people nothing was written of, with what the import gave them", () => {
  const { answer, office } = undone(() => undefined);
  expect(answer).toMatchObject({ done: 2, skipped: [] });
  expect(office.rows("staff.employee")).toEqual([]);
  expect(office.rows("staff.credential")).toEqual([]);
});

it("opens what a file of before names a removed person by", () => {
  const office = createOffice("2026-01-05");
  const ayse = office.person("Ayşe Kaya");
  const reader = office.terminal();
  office.at("2026-01-31", "21:00");
  office.take(reader, line(ayse["card_code"], "2026-01-12", "08:00", "18:00"));
  office.at(MONDAY);
  office.call("timesheet.approve", { period: "2026-01" });
  const spare = office.person("Can Ak", { hired_on: MONDAY });
  office.at("2026-02-04", "21:00");
  office.take(reader, line(ayse["card_code"], TUESDAY, "08:00", "18:00"));
  const holiday = leave(office, ayse.id);
  // What taking an import back did up to 2.1.2.
  office.engine.db.raw.exec(
    `UPDATE employee_staff SET deleted_at = '2026-02-04T18:00:00.000Z', version = version + 1`
  );

  expect(office.call("staff.employee:get", ayse.id)).toMatchObject({
    name: "Ayşe Kaya",
    active: false,
    deleted_at: expect.any(String) as string,
  });
  expect(office.call("leave.leave:get", holiday)).toMatchObject({
    staff_name: "Ayşe Kaya",
  });
  expect(
    office.call<{ days: unknown[] }>("attendance.month", {
      staff: ayse.id,
      period: "2026-01",
    }).days.length
  ).toBeGreaterThan(20);
  expect(office.day(ayse.id, "2026-01-12")).toMatchObject({
    name: "Ayşe Kaya",
    lastOut: expect.any(String) as string,
  });
  expect(
    office.call("punches.list", { staff: ayse.id, from: TUESDAY, to: TUESDAY })
  ).toHaveLength(2);
  for (const [output, record, params] of [
    ["leave-form", holiday, {}],
    ["staff-month", ayse.id, { from: "2026-01-01", to: "2026-01-31" }],
  ] as const)
    expect(
      office.call<{ html: string }>("outputs.render", {
        output,
        record,
        params,
      }).html
    ).toContain("Ayşe Kaya");

  // They are in no list, nothing is written of them, and one without a history is gone.
  expect(office.rows("staff.employee")).toEqual([]);
  expect(
    office.refusal("staff.employee:save", {
      id: ayse.id,
      version: Number(ayse.version) + 1,
      note: "x",
    })
  ).toBeDefined();
  expect(office.refusal("staff.employee:get", spare.id)).toBe("NOT_FOUND");
  expect(
    office.refusal("attendance.month", { staff: spare.id, period: "2026-01" })
  ).toBe("NOT_FOUND");
});
