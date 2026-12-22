import { describe, expect, it } from "vitest";

import { createOffice } from "../support/office";
import type { Office, Row } from "../support/office";

const TODAY = "2026-12-22";
const REASON = "Okutmayı unuttu";
const LONG = 60_000;

/** The ready lists of a new file, then the sample, as the first start does. */
const openSample = (): Office => {
  const office = createOffice(TODAY);
  office.at(TODAY, "18:00");
  office.call("sample.load");
  return office;
};
const people = (office: Office): unknown[] =>
  office.rows("staff.employee").map(({ name }) => name);
const named = (office: Office, name: string): Row =>
  office.rows("staff.employee", {}, name)[0] as Row;
const count = (office: Office, table: string, where = "1"): number =>
  office.read<{ n: number }>(
    `SELECT count(*) AS n FROM ${table} WHERE ${where}`
  )[0]?.n as number;

/** Nothing of the sample is left, no row points at one that went, and the screens open. */
const isWhole = (office: Office): void => {
  expect(office.call("sample.status")).toEqual({ rows: 0 });
  expect(office.read("PRAGMA foreign_key_check")).toEqual([]);
  expect(
    count(
      office,
      "entrycontrol_pass",
      "subject_id IS NOT NULL AND subject_id NOT IN (SELECT id FROM employee_staff)"
    )
  ).toBe(0);
  expect(
    count(
      office,
      "workforce_schedule s, json_each(s.days_json) j",
      "json_extract(j.value, '$.shift_type_id') NOT IN (SELECT id FROM workforce_shift_type)"
    )
  ).toBe(0);
  expect(
    count(
      office,
      "entrycontrol_point",
      "kind <> 'manual' AND id NOT IN (SELECT point_id FROM workforce_reader)"
    )
  ).toBe(0);
  const { counts } = office.call<{ counts: Record<string, number> }>(
    "dashboard.today"
  );
  expect(counts["all"]).toBe(people(office).length);
};

type Case = {
  readonly name: string;
  readonly act: (office: Office) => void;
  /** The people that stay. */
  readonly stay: readonly string[];
  /** What the company entered is there as it was. */
  readonly kept?: (office: Office) => void;
};

const BERK = "Berk Yılmaz";
const CASES: readonly Case[] = [
  { name: "nothing", act: () => undefined, stay: [] },
  {
    name: "a leave of a sample person",
    act: (office) =>
      void office.save("leave.leave", {
        staff: named(office, BERK).id,
        type: office.leaveType("UCRETSIZ"),
        starts_on: "2026-12-28",
        ends_on: "2026-12-29",
      }),
    stay: [BERK],
    kept: (office) =>
      expect(office.rows("leave.leave")).toMatchObject([
        { starts_on: "2026-12-28", ends_on: "2026-12-29" },
      ]),
  },
  {
    name: "an own person in a sample department",
    act: (office) =>
      void office.person("Kendi Kişim", {
        department: office.rows("staff.department")[0]?.id,
      }),
    stay: ["Kendi Kişim"],
    kept: (office) => {
      const [department, ...others] = office.rows("staff.department");
      expect(others).toEqual([]);
      expect(named(office, "Kendi Kişim")["department"]).toBe(department?.id);
    },
  },
  {
    name: "own people on the sample's patterns",
    act: (office) => {
      for (const [index, { id }] of office.rows("shifts.schedule").entries())
        office.person(`Kendi ${String(index + 1)}`, { schedule: id });
    },
    stay: ["Kendi 1", "Kendi 2"],
    kept: (office) =>
      expect(count(office, "workforce_schedule_assignment")).toBe(2),
  },
  {
    name: "a reading by hand",
    act: (office) =>
      void office.call("punches.manual.add", {
        staff: named(office, BERK).id,
        day: "2026-12-21",
        time: "12:00",
        way: "in",
        reason: REASON,
      }),
    stay: [BERK],
    kept: (office) => expect(count(office, "entrycontrol_pass")).toBe(1),
  },
  {
    name: "a card read at the entry screen",
    act: (office) =>
      void office.call("punches.screen.scan", {
        code: named(office, BERK)["card_code"],
      }),
    stay: [BERK],
    kept: (office) => {
      expect(count(office, "entrycontrol_pass")).toBe(1);
      expect(named(office, BERK)["card_code"]).toBeTruthy();
    },
  },
  {
    name: "a code given to a sample person",
    act: (office) =>
      void office.call("staff.credential.issue", {
        staff: named(office, BERK).id,
        kind: "qr",
      }),
    stay: [BERK],
    kept: (office) =>
      expect(count(office, "entrycontrol_credential", "kind = 'qr'")).toBe(1),
  },
  {
    name: "a notice given to a sample person",
    act: (office) =>
      void office.call("consent.notice.record", {
        staff: [named(office, "Zehra Bulut").id],
        givenOn: TODAY,
      }),
    stay: ["Zehra Bulut"],
    kept: (office) =>
      expect(office.rows("consent.notice")).toMatchObject([
        { given_on: TODAY },
      ]),
  },
  {
    name: "the sample's unknown card given to an own person",
    act: (office) =>
      void office.call("punches.unknown.assign", {
        code: "40777",
        staff: office.person("Kendi Kartlı").id,
      }),
    stay: ["Kendi Kartlı"],
    kept: (office) =>
      expect(
        count(
          office,
          "entrycontrol_pass",
          "subject_id IS NOT NULL AND decision = 'allow'"
        )
      ).toBeGreaterThan(0),
  },
  {
    name: "an own file from a sample reader",
    act: (office) => {
      const reader = office
        .rows("devices.point")
        .find(({ name }) => name === "Ana kapı") as Row;
      office.take(reader.id, ["9999;21.12.2026;08:00"]);
    },
    stay: [],
    kept: (office) => {
      expect(count(office, "workforce_punch_import")).toBe(1);
      expect(
        office.rows("devices.point").some(({ name }) => name === "Ana kapı")
      ).toBe(true);
    },
  },
  {
    name: "a month's sheet and an accepted day of the sample's people",
    act: (office) => {
      const { rows } = office.call<{
        rows: { staff: string; day: string; issues: string[] }[];
      }>("attendance.issues", {});
      for (const { day, issues, staff } of rows)
        office.call("attendance.issues.accept", {
          staff,
          day,
          issues,
          reason: REASON,
        });
      expect(count(office, "workforce_day_approval")).toBeGreaterThan(0);
      office.call("timesheet.calculate", { period: "2026-11" });
      office.call("timesheet.approve", { period: "2026-11" });
      expect(count(office, "workforce_period_line")).toBe(25);
    },
    stay: [],
    kept: (office) => {
      expect(count(office, "workforce_day_approval")).toBe(0);
      expect(count(office, "workforce_period_line")).toBe(0);
      expect(count(office, "workforce_period")).toBe(0);
    },
  },
  {
    name: "what was entered and taken back",
    act: (office) => {
      const staff = named(office, BERK).id;
      const leave = office.save("leave.leave", {
        staff,
        type: office.leaveType("UCRETSIZ"),
        starts_on: "2026-12-28",
        ends_on: "2026-12-29",
      });
      office.call("leave.leave:remove", {
        id: leave.id,
        version: leave.version,
      });
      office.call("punches.manual.add", {
        staff,
        day: "2026-12-21",
        time: "12:00",
        way: "in",
        reason: REASON,
      });
      const [manual] = office.read<{ id: string }>(
        "SELECT p.id FROM entrycontrol_pass p JOIN entrycontrol_point o ON o.id = p.point_id WHERE o.kind = 'manual'"
      );
      office.call("punches.void", { id: manual?.id, reason: REASON });
      office.person("Vazgeçilen", {
        department: office.rows("staff.department")[0]?.id,
      });
      office.call("core.undo");
    },
    stay: [],
  },
  {
    name: "a sample reading marked void",
    act: (office) => {
      const { id } = office.read<{ id: string }>(
        "SELECT id FROM entrycontrol_pass WHERE subject_id IS NOT NULL LIMIT 1"
      )[0] as { id: string };
      office.call("punches.void", { id, reason: REASON });
    },
    stay: [],
  },
  {
    name: "a sample person who left",
    act: (office) =>
      void office.call("staff.leave", {
        staff: named(office, BERK).id,
        leftOn: "2026-12-21",
      }),
    stay: [],
  },
];

describe("the sample goes and what the company entered stays", () => {
  it.each(CASES)(
    "$name",
    ({ act, kept, stay }) => {
      const office = openSample();
      act(office);
      office.call("sample.clear");
      expect([...people(office)].sort()).toEqual([...stay].sort());
      isWhole(office);
      kept?.(office);
    },
    LONG
  );
});
