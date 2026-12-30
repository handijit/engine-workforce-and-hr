// A way out of a drawer closes it first: its list stays in its tab, and is not come back to with
// the drawer over it.
import { fireEvent, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { createOffice } from "../support/office";
import { click, openProgram } from "../support/screen";

it("does not leave a day's drawer over the attendance", async () => {
  const office = createOffice();
  office.person("Ayşe Kaya");
  await openProgram("Giriş çıkış", { office });
  fireEvent.click(await screen.findByRole("tab", { name: /^Tümü/ }));
  await click("Ayşe Kaya");
  const drawer = await screen.findByTestId("day-drawer");
  fireEvent.click(
    await within(drawer).findByRole("button", { name: "Personeli aç" })
  );
  await screen.findByRole("heading", { name: "Ayşe Kaya" });
  fireEvent.click(screen.getByRole("link", { name: "Giriş çıkış" }));
  await screen.findByRole("heading", { name: "Giriş çıkış" });
  expect(screen.queryByTestId("day-drawer")).toBeNull();
}, 60_000);
