// "Süzgeci temizle" stands over a list that leaves people out, and brings all of them back.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";

import { createOffice } from "../support/office";
import { openProgram } from "../support/screen";

const clear = (): HTMLElement | null =>
  screen.queryByRole("button", { name: "Süzgeci temizle" });
const choose = async (box: string, option: string): Promise<void> => {
  fireEvent.click(screen.getByRole("combobox", { name: box }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};

it("clears the department where it narrows, and is not offered where it does not", async () => {
  const office = createOffice();
  const { id } = office.save("staff.department", { name: "Depo" });
  office.person("Ayşe Kaya", { department: id });
  office.person("Burak Aydın");
  await openProgram("Çalışma düzeni", { office });
  fireEvent.click(
    await screen.findByRole("tab", { name: /^Kim hangi düzende/ })
  );
  await screen.findByText("Burak Aydın");
  expect(clear()).toBeNull();
  await choose("Departman", "Depo");
  await waitFor(() => expect(screen.queryByText("Burak Aydın")).toBeNull());
  // The holidays have no department: nothing is left out of them.
  fireEvent.click(screen.getByRole("tab", { name: /^Tatiller/ }));
  await waitFor(() => expect(clear()).toBeNull());
  fireEvent.click(screen.getByRole("tab", { name: /^Kim hangi düzende/ }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Süzgeci temizle" })
  );
  await screen.findByText("Burak Aydın");
  expect(clear()).toBeNull();
}, 60_000);

it("brings everybody back from Gelenler", async () => {
  const office = createOffice();
  const reader = office.terminal();
  const { card_code: card } = office.person("Ayşe Kaya");
  office.person("Burak Aydın");
  office.take(reader, [`${String(card)};01.04.2026;05:30`]);
  await openProgram("Giriş çıkış", { office });
  await screen.findByText("Burak Aydın");
  expect(clear()).toBeNull();
  await choose("Kimler", "Gelenler");
  await waitFor(() => expect(screen.queryByText("Burak Aydın")).toBeNull());
  fireEvent.click(
    await screen.findByRole("button", { name: "Süzgeci temizle" })
  );
  await screen.findByText("Burak Aydın");
  expect(clear()).toBeNull();
}, 60_000);
