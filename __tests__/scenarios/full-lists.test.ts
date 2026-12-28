import { BAR_VIEWS } from "@handijitcom/engine-workforce-and-hr";
import { expect, it } from "vitest";

import { createOffice } from "../support/office";

/** Ayşe is late, Can on leave and Ece is not there, on a Wednesday of April. */
const createDay = () => {
  const office = createOffice("2026-03-31");
  const department = office.save("staff.department", { name: "Üretim" });
  const ayse = office.person("Ayşe Kaya", {
    department: department.id,
    phone: "0532 111 22 33",
    title: "Kaynakçı",
  });
  const can = office.person("Can Demir");
  const ece = office.person("Ece Ak");
  const reader = office.terminal();
  office.at("2026-04-01", "19:00");
  office.save("leave.leave", {
    staff: can.id,
    type: office.leaveType("YILLIK"),
    starts_on: "2026-04-01",
    ends_on: "2026-04-02",
    note: "Köy",
  });
  office.take(reader, [
    `${String(ayse["card_code"])};01.04.2026;08:40`,
    `${String(ayse["card_code"])};01.04.2026;18:00`,
  ]);
  return { ...office, ayse, can, ece };
};
type Rows = { readonly rows: readonly Record<string, unknown>[] };

it("says on the bottom bar as many as the list it opens has", () => {
  const { call } = createDay();
  const bar = call<Record<string, number>>("dashboard.bar");
  expect(bar).toEqual({ came: 1, absent: 1, late: 1, leave: 1 });
  for (const view of BAR_VIEWS)
    expect(
      call<Rows>("attendance.day", { day: "2026-04-01", view }).rows
    ).toHaveLength(bar[view] as number);
});

it("tells who it is and how to reach them beside a day, a leave and a balance", () => {
  const { call, rows } = createDay();
  expect(
    call<Rows>("attendance.day", { day: "2026-04-01", view: "late" }).rows
  ).toMatchObject([
    { name: "Ayşe Kaya", department: "Üretim", phone: "+905321112233" },
  ]);
  expect(rows("leave.leave")).toMatchObject([
    { staff_name: "Can Demir", department_name: null, note: "Köy" },
  ]);
  expect(call<Rows>("leave.balances", {}).rows[0]).toMatchObject({
    name: "Ayşe Kaya",
    seniorityFrom: "2026-01-05",
  });
  expect(rows("staff.credential")[0]).toMatchObject({
    given_on: "2026-03-31",
  });
});

it("prints a person's days between any two days, and names the file after them", () => {
  const { ayse, call } = createDay();
  const paper = (params: object) =>
    call<{ html: string; title: string; fileName: object }>("outputs.render", {
      output: "staff-month",
      record: ayse.id,
      params,
    });
  const month = paper({ from: "2026-04-01", to: "2026-04-30" });
  expect(month.title).toBe("Nisan 2026 · Ayşe Kaya");
  expect(month.fileName).toMatchObject({ of: "Ayşe Kaya", detail: "2026-04" });
  const some = paper({ from: "2026-03-31", to: "2026-04-01" });
  expect(some.html).toContain("31.03.2026 – 01.04.2026");
  expect(some.html).toContain("Çalıştığı gün 1");
  expect(some.fileName).toMatchObject({ detail: "2026-03-31-2026-04-01" });
  // Every day there is, by its open ends.
  const every = paper({});
  expect(every.html).toContain("Tüm tarihler");
  expect(every.html).toContain("08:40");
  expect(every.fileName).toMatchObject({ detail: "2026-04-01" });
  expect(paper({ from: "2026-04-01" }).html).toContain("01.04.2026 – ");
  // Nobody wrote a department for the others: their paper has no empty box.
  expect(every.html).toContain("DEPARTMAN");
});

it("names the other papers' files after whose they are, or their day", () => {
  const { can, call, ece, rows } = createDay();
  const nameOf = (output: string, record: string) =>
    call<{ fileName: object }>("outputs.render", { output, record }).fileName;
  expect(nameOf("timesheet", "2026-04")).toMatchObject({
    document: "Puantaj",
    detail: "2026-04",
  });
  expect(nameOf("day-list", "2026-04-01")).toMatchObject({
    detail: "2026-04-01",
  });
  expect(nameOf("leave-form", rows("leave.leave")[0]?.id as string)).toEqual({
    of: "Can Demir",
    document: "İzin istek formu",
    detail: "01.04.2026",
  });
  for (const { id } of [can, ece])
    call("staff.credential.issue", { staff: id, kind: "qr" });
  expect(nameOf("qr-card", can.id)).toMatchObject({ of: "Can Demir" });
  expect(nameOf("qr-card", `${can.id},${ece.id}`)).toMatchObject({
    of: null,
    detail: "2026-04-01",
  });
});
