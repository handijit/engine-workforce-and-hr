// A person's readings and their printed list are of whatever days are asked for, not of one month.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";

import { createOffice, line } from "../support/office";
import { click, openProgram } from "../support/screen";

it("reads and prints a person's days between any two days, and all of them", async () => {
  const office = createOffice("2026-01-05");
  const ayse = office.person("Ayşe Kaya");
  office.at("2026-01-12", "21:00");
  office.take(
    office.terminal(),
    line(ayse["card_code"], "2026-01-12", "08:00", "18:00")
  );
  office.at("2026-04-01");
  const printed: unknown[] = [];
  await openProgram("Personel", {
    office,
    answers: (channel, input) => {
      if (channel === "outputs:render")
        printed.push(...(input as { items: unknown[] }).items);
      return undefined;
    },
  });
  await click("Ayşe Kaya");
  fireEvent.click(await screen.findByRole("tab", { name: /^Okumalar/ }));
  await screen.findByText("Bu günlerde okuma yok.");
  fireEvent.click(await screen.findByRole("combobox", { name: "Dönem" }));
  fireEvent.click(await screen.findByRole("option", { name: "Tarih seç" }));
  fireEvent.change(await screen.findByLabelText(/Başlangıç/), {
    target: { value: "2026-01-01" },
  });
  await waitFor(() => {
    expect(screen.getByRole("table", { name: "Okumalar" }).textContent).toMatch(
      /12\.01\.2026/
    );
  });
  await click("Diğer işlemler");
  fireEvent.click(await screen.findByText("Giriş çıkış dökümünü yazdır"));
  fireEvent.click(await screen.findByRole("button", { name: "Yazdır" }));
  await waitFor(() => {
    expect(printed).toMatchObject([
      {
        output: "staff-month",
        record: ayse.id,
        params: { from: "2026-04-01", to: "2026-04-01" },
      },
    ]);
  });
});
