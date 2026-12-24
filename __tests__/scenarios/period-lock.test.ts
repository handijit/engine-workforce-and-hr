import { createStore } from "@handijitcom/data/sqlite";
import { WORKFORCE_TABLES } from "@handijitcom/engine-workforce-and-hr/sqlite";
import { describe, expect, it } from "vitest";

import { createOffice, line } from "../support/office";
import type { Office } from "../support/office";

const REASON = "Yönetici bildirdi";
const WEEKDAYS = Array.from({ length: 31 }, (_, index) => index + 1)
  .filter((day) => new Date(Date.UTC(2026, 2, day)).getUTCDay() % 6 !== 0)
  .map((day) => `2026-03-${String(day).padStart(2, "0")}`);

/** March, read, corrected and approved on 2 April, with a row of every kind that shapes a day. */
const approved = () => {
  const office = createOffice("2026-04-02");
  const person = office.person("Ayşe Demir");
  office.take(
    office.terminal(),
    WEEKDAYS.flatMap((day) => line(person["card_code"], day, "07:55", "17:02"))
  );
  const leave = office.save("leave.leave", {
    staff: person.id,
    type: office.leaveType("UCRETSIZ"),
    starts_on: "2026-03-20",
    ends_on: "2026-03-20",
    unit: "day",
  });
  office.save("shifts.holiday", {
    day: "2026-03-19",
    name: "Kuruluş günü",
    kind: "administrative",
  });
  office.call("shifts.override", {
    staff: [person.id],
    from: "2026-03-14",
    to: "2026-03-14",
    shiftType: office.shift("Sabah"),
  });
  office.call("punches.manual.add", {
    staff: person.id,
    day: "2026-03-21",
    time: "10:00",
    way: "in",
    reason: REASON,
  });
  office.call("attendance.issues.accept", {
    staff: person.id,
    day: "2026-03-21",
    issues: office
      .call<{ rows: { day: string; open: string[] }[] }>(
        "attendance.issues",
        {}
      )
      .rows.find(({ day }) => day === "2026-03-21")?.open,
    reason: REASON,
  });
  office.call("timesheet.approve", { period: "2026-03" });
  return { office, person, leave };
};

const store = (office: Office, name: string) =>
  createStore(
    office.engine.data,
    WORKFORCE_TABLES.find((table) => table.name === name) as never
  );
const refused = (work: () => unknown): string => {
  try {
    work();
  } catch (error) {
    return (error as { code: string }).code;
  }
  return "written";
};

describe("a closed month", () => {
  it("is not reached by Geri al", () => {
    const { leave, office } = approved();
    const days = office.read(
      "SELECT * FROM workforce_day ORDER BY staff_id, day"
    );
    // Every step from before the approval is off the stack.
    expect(office.call("core.undo.peek")).toBeNull();
    expect(office.refusal("core.undo", { step: 1 })).toBe("WRONG_STATUS");
    expect(
      office.read("SELECT id FROM workforce_leave WHERE deleted_at IS NULL")
    ).toEqual([{ id: leave.id }]);
    expect(
      office.read("SELECT * FROM workforce_day ORDER BY staff_id, day")
    ).toEqual(days);
  });

  it.each(["approved", "locked"])(
    "of an older file is read as it was closed there: %s",
    (status) => {
      const { office } = approved();
      const read = () =>
        office.call<{ status: string; rows: unknown[] }>("timesheet.read", {
          period: "2026-03",
        });
      const sheet = read();
      const periods = store(office, "workforce_period");
      const [row] = periods.list() as { id: string; version: number }[];
      periods.update(row?.id as never, row?.version as never, { status });
      expect(read()).toEqual(sheet);
      expect(sheet.status).toBe("approved");
      expect(office.refusal("timesheet.approve", { period: "2026-03" })).toBe(
        "WRONG_STATUS"
      );
      office.call("timesheet.unlock", { period: "2026-03", reason: REASON });
      expect(read().status).toBe("open");
      office.call("timesheet.approve", { period: "2026-03" });
      expect(read()).toMatchObject({ status: "approved", approvalNo: 2 });
    }
  );

  it("an older file only worked out is open, and is approved as it is", () => {
    const { office } = approved();
    office.call("timesheet.unlock", { period: "2026-03", reason: REASON });
    const periods = store(office, "workforce_period");
    const [row] = periods.list() as { id: string; version: number }[];
    periods.update(row?.id as never, row?.version as never, {
      status: "calculated",
    });
    expect(office.call("timesheet.read", { period: "2026-03" })).toMatchObject({
      status: "open",
      approvedAt: null,
    });
    office.call("timesheet.approve", { period: "2026-03" });
  });

  it("stops a step taken back that would change it, by whatever way it was closed", () => {
    const { office, person } = approved();
    office.call("timesheet.unlock", { period: "2026-03", reason: REASON });
    office.save("leave.leave", {
      staff: person.id,
      type: office.leaveType("UCRETSIZ"),
      starts_on: "2026-03-24",
      ends_on: "2026-03-24",
      unit: "day",
    });
    // Closed without the approval, which clears the stack: the file's own lock stands alone.
    const periods = store(office, "workforce_period");
    const [period] = periods.list() as { id: string; version: number }[];
    periods.update(period?.id as never, period?.version as never, {
      status: "approved",
    });
    const step = office.call<{ step: number }>("core.undo.peek");
    expect(office.refusal("core.undo", { step: step.step })).toBe(
      "PERIOD_LOCKED"
    );
    expect(
      office.read("SELECT id FROM workforce_leave WHERE deleted_at IS NULL")
    ).toHaveLength(2);
  });

  it.each([
    "workforce_leave",
    "workforce_holiday",
    "workforce_day_override",
    "workforce_day_approval",
    "workforce_schedule_assignment",
  ])("holds its rows of %s", (name) => {
    const { office } = approved();
    const rows = store(office, name);
    const [row] = rows.list() as { id: string; version: number }[];
    expect(
      refused(() => rows.remove(row?.id as never, row?.version as never))
    ).toBe("PERIOD_LOCKED");
  });

  it("keeps the days of a leave across it when a holiday comes", () => {
    const office = createOffice("2026-02-20");
    const person = office.person("Ayşe Demir");
    const leave = office.save("leave.leave", {
      staff: person.id,
      type: office.leaveType("UCRETSIZ"),
      starts_on: "2026-02-23",
      ends_on: "2026-04-10",
      unit: "day",
    });
    office.at("2026-04-02");
    office.call("timesheet.approve", { period: "2026-03" });
    office.save("shifts.holiday", {
      day: "2026-04-06",
      name: "Kuruluş günü",
      kind: "official",
    });
    expect(office.rows("leave.leave")[0]?.["work_days"]).toBe(
      leave["work_days"]
    );
  });

  it("leaves the months around it open", () => {
    const { office, person } = approved();
    // The pattern began in January: only its days from today on change.
    office.call("shifts.assign", {
      staff: [person.id],
      schedule: office.rows("shifts.schedule")[0]?.id,
      startsOn: "2026-04-02",
    });
    office.undo();
    const assignments = store(office, "workforce_schedule_assignment");
    const [row] = assignments.list() as { id: string; version: number }[];
    const end = (ends_on: string) =>
      assignments.update(row?.id as never, row?.version as never, { ends_on });
    expect(refused(() => end("2026-03-15"))).toBe("PERIOD_LOCKED");
    expect(refused(() => end("2026-04-10"))).toBe("written");
    const [ended] = assignments.list() as { id: string; version: number }[];
    const again = (values: Readonly<Record<string, unknown>>) =>
      assignments.update(
        ended?.id as never,
        assignments.get(ended?.id as never)?.["version"] as never,
        values
      );
    expect(refused(() => again({ ends_on: "2026-04-20" }))).toBe("written");
    expect(refused(() => again({ ends_on: "2026-04-20" }))).toBe("written");
    expect(refused(() => again({ ends_on: null }))).toBe("written");
    office.save("leave.leave", {
      staff: person.id,
      type: office.leaveType("UCRETSIZ"),
      starts_on: "2026-04-03",
      ends_on: "2026-04-03",
      unit: "day",
    });
    office.undo();
  });
});

it("a month nobody worked in is not approved; one approved before is opened again", () => {
  const office = createOffice("2026-04-02");
  const period = "2026-02";
  const approve = (): string | undefined =>
    office.refusal("timesheet.approve", { period });
  const read = (department: string | null = null) =>
    office.call<{ hasStaff: boolean; status: string }>("timesheet.read", {
      period,
      department,
    });
  expect(approve()).toBe("BLOCKED");
  expect(read()).toMatchObject({ hasStaff: false, status: "open" });

  store(office, "workforce_period").insert({
    period,
    status: "approved",
    approved_at: "2026-03-01T08:00:00.000Z",
    approval_no: 1,
  });
  expect(read().status).toBe("approved");
  office.call("timesheet.unlock", { period, reason: REASON });
  expect(read().status).toBe("open");
  expect(approve()).toBe("BLOCKED");

  // A department without people says nothing of the month.
  const empty = office.save("staff.department", { name: "Depo" });
  const person = office.person("Ayşe Demir");
  office.take(
    office.terminal(),
    line(person["card_code"], "2026-02-03", "08:00", "17:00")
  );
  expect(read(empty.id)).toMatchObject({ hasStaff: true, rows: [] });
});
