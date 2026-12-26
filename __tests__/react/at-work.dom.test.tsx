// A button that works by the press alone says it is at work until its answer.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { createOffice } from "../support/office";
import { click, openProgram } from "../support/screen";

it("prints the timesheet once, and says so while it is laid out", async () => {
  const office = createOffice("2026-04-01");
  office.person("Ada Kaya");
  const answer = vi.spyOn(office, "answer");
  await openProgram("Puantaj", { office });
  const print = await screen.findByRole("button", { name: "Yazdır" });
  fireEvent.click(print);
  expect(print.getAttribute("aria-busy")).toBe("true");
  fireEvent.click(print);
  await waitFor(() => {
    expect(print.getAttribute("aria-busy")).not.toBe("true");
  });
  expect(
    answer.mock.calls.filter(([channel]) => channel === "outputs.render")
  ).toHaveLength(1);
});

it("says on the menu's button that a file of the menu is being written", async () => {
  const office = createOffice("2026-04-01");
  office.person("Ada Kaya");
  await openProgram("Puantaj", { office });
  await screen.findByRole("button", { name: "Yazdır" });
  for (const file of ["Excel'e aktar", "CSV dosyası"]) {
    await click("Diğer işlemler");
    fireEvent.click(await screen.findByRole("menuitem", { name: file }));
    const more = screen.getByRole("button", { name: "Diğer işlemler" });
    expect(more.getAttribute("aria-busy")).toBe("true");
    await waitFor(() => {
      expect(more.getAttribute("aria-busy")).not.toBe("true");
    });
  }
});
