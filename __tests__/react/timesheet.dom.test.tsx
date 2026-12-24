// Puantaj has one step: the days are worked out by themselves, "Onayla" closes the month.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";

import { createOffice, line } from "../support/office";
import { click, openProgram } from "../support/screen";

it("approves last month in one step, and opens it again with a reason", async () => {
  const office = createOffice("2026-04-01");
  const person = office.person("Ada Kaya");
  office.take(
    office.terminal(),
    line(person["card_code"], "2026-03-02", "08:00", "17:00")
  );
  const status = (): string =>
    office.call<{ status: string }>("timesheet.read", { period: "2026-03" })
      .status;
  await openProgram("Puantaj", { office });
  await screen.findByRole("table", { name: "Mart 2026 puantajı" });
  expect(screen.queryByRole("button", { name: "Hesapla" })).toBeNull();
  await click("Onayla");
  await waitFor(() => {
    expect(status()).toBe("approved");
  });
  await screen.findByRole("button", { name: "Excel'e aktar" });
  expect(screen.queryByRole("button", { name: "Kilitle" })).toBeNull();

  await click("Kilidi aç");
  fireEvent.change(await screen.findByLabelText(/^Neden/), {
    target: { value: "Bir gün izinliymiş" },
  });
  const [, submit] = screen.getAllByRole("button", { name: "Kilidi aç" });
  fireEvent.click(submit as HTMLElement);
  await screen.findByRole("button", { name: "Onayla" });
  expect(status()).toBe("open");
});

it("keeps Onayla closed in a month nobody worked in, and says why", async () => {
  await openProgram("Puantaj", { office: createOffice("2026-04-01") });
  await screen.findByText("Nisan 2026 için personel yok.");
  await click("Önceki ay");
  await screen.findByText("Mart 2026 için personel yok.");
  const approve = screen.getByRole("button", { name: /^Onayla/ });
  expect(
    approve.getAttribute("aria-disabled") ??
      String(approve.hasAttribute("disabled"))
  ).toBe("true");
  expect(document.body.textContent).toContain("Bu ay çalışan personel yok.");
});
