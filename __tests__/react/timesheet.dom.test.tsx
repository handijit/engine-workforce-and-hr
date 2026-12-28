// Puantaj has one step: the days are worked out by themselves, "Onayla" closes the month.
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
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
  fireEvent.click(await screen.findByLabelText("Başka bir neden"));
  fireEvent.change(await screen.findByLabelText(/^Nedeni yazın/), {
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

// Guard: "Aralık" chosen and Onayla pressed at once approved the month that was still drawn.
it("offers nothing of the month before while the chosen one is read", async () => {
  const office = createOffice("2026-04-01");
  const { card_code: code } = office.person("Ada Kaya");
  const reader = office.terminal();
  for (const day of ["2026-02-03", "2026-03-03"])
    office.take(reader, line(code, day, "08:00", "17:00"), `${day}.csv`);
  let arrive: () => void = () => undefined;
  await openProgram("Puantaj", {
    office,
    answers: (channel, input) =>
      channel === "timesheet.read" &&
      (input as { period: string }).period === "2026-02"
        ? new Promise((resolve) => {
            arrive = () => resolve(office.answer(channel, input));
          })
        : undefined,
  });
  // Last month waits for its approval, so it is the one that opens.
  await screen.findByRole("table", { name: "Mart 2026 puantajı" });
  expect(screen.getByRole("button", { name: /^Onayla/ })).toBeTruthy();
  await click("Önceki ay");
  await waitFor(() => {
    expect(screen.queryByRole("button", { name: /^Onayla/ })).toBeNull();
  });
  expect(
    screen.queryByRole("table", { name: "Mart 2026 puantajı" })
  ).toBeNull();
  await act(async () => {
    arrive();
    await Promise.resolve();
  });
  await screen.findByRole("table", { name: "Şubat 2026 puantajı" });
  expect(screen.getByRole("button", { name: /^Onayla/ })).toBeTruthy();
});
