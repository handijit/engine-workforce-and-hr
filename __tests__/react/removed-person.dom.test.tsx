// An approved month still names a person an earlier version removed with an import taken back: their page
// opens to be read.
import { screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { createOffice, line } from "../support/office";
import { click, openProgram } from "../support/screen";

it("opens a removed person's page under their name, and writes nothing there", async () => {
  const office = createOffice("2026-01-05");
  const ayse = office.person("Ayşe Kaya");
  office.at("2026-01-31", "21:00");
  office.take(
    office.terminal(),
    line(ayse["card_code"], "2026-01-12", "08:00", "18:00")
  );
  office.at("2026-02-04");
  office.call("timesheet.approve", { period: "2026-01" });
  office.engine.db.raw.exec(
    "UPDATE employee_staff SET deleted_at = '2026-02-04T18:00:00.000Z', version = version + 1"
  );
  await openProgram("Puantaj", { office });
  await click("Önceki ay");
  await click("Ayşe Kaya");
  expect(await screen.findByText("Silindi")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Ayşe Kaya" })).toBeTruthy();
  const next = screen.getByRole("button", {
    name: "Yeniden işe al",
  });
  expect(next.getAttribute("aria-disabled")).toBe("true");
  expect(next.dataset["reason"]).toContain("silinmiş");
});
