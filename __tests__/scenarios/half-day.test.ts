// A half holiday's break was too short before 1.0.8: a file opened again works out its open months'.
import { WORKFORCE_MODULE } from "@handijitcom/engine-workforce-and-hr/sqlite";
import { expect, it } from "vitest";

import { createOffice, line } from "../support/office";

const EVE = "2026-03-19";
const REASON = "Bir gün izinliymiş";

const createWorkedEve = () => {
  const office = createOffice("2026-04-01");
  const person = office.person("Ada Kaya");
  office.save("shifts.holiday", {
    day: EVE,
    name: "Arife",
    kind: "half_day",
    half_from: "13:00",
  });
  office.take(
    office.terminal(),
    line(person["card_code"], EVE, "08:00", "17:00")
  );
  const day = () =>
    office.read<{ worked: number; overtime: number }>(
      "SELECT worked_min AS worked, overtime_min AS overtime FROM workforce_day WHERE day = ?",
      EVE
    )[0];
  const { db } = office.engine.data;
  /** The day as 1.0.7 kept it, then the file opened by this version. */
  const reopen = (): void => {
    db.prepare(
      "UPDATE workforce_day SET worked_min = 525, overtime_min = 255 WHERE day = ?"
    ).run(EVE);
    const step = WORKFORCE_MODULE.steps[1];
    if (typeof step !== "string") throw new TypeError("not the step");
    db.exec(step);
    office.call("timesheet.read", { period: "2026-03" });
  };
  return { day, office, reopen };
};

it("works the open month's eve out again", () => {
  const { day, office, reopen } = createWorkedEve();
  const right = day();
  expect(right).toEqual({ worked: 480, overtime: 210 });
  reopen();
  expect(day()).toEqual(right);
  expect(
    office.refusal("timesheet.unlock", { period: "2026-03", reason: REASON })
  ).toBe("WRONG_STATUS");
});

it("leaves an approved month as it was approved, until it is opened", () => {
  const { day, office, reopen } = createWorkedEve();
  office.call("timesheet.approve", { period: "2026-03" });
  reopen();
  expect(day()).toEqual({ worked: 525, overtime: 255 });
  office.call("timesheet.unlock", { period: "2026-03", reason: REASON });
  office.call("timesheet.read", { period: "2026-03" });
  expect(day()).toEqual({ worked: 480, overtime: 210 });
});
