// Every screen stays open in its tab, over a bar whose figures are the lists they open.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { createOffice } from "../support/office";
import { click, openProgram } from "../support/screen";

const strip = (): HTMLElement =>
  screen.getByRole("navigation", { name: "Açık sekmeler" });
const openTab = (name: string | RegExp): void => {
  fireEvent.click(within(strip()).getByRole("button", { name }));
};
const bar = (): HTMLElement =>
  screen.getByRole("contentinfo", { name: "Durum çubuğu" });
/** The screen of the tab on view; the others stay in the document as they were left. */
const pane = (): HTMLElement =>
  [...document.querySelectorAll<HTMLElement>(".hd-app-shell__content")].find(
    ({ style }) => style.display !== "none"
  ) as HTMLElement;

it("opens today's list a figure of the bar is of", async () => {
  const office = createOffice();
  office.person("Ayşe Kaya");
  await openProgram("Raporlar", { office });
  for (const [label, tab] of [
    ["Gelen", /^Tümü/],
    ["Gelmeyen", /^Gelmeyen/],
    ["Geç kalan", /^Geç/],
    ["İzinli", /^Tümü/],
  ] as const) {
    const figure = await within(bar()).findByRole("button", {
      name: new RegExp(`^${label}`),
    });
    fireEvent.click(figure);
    await screen.findByRole("heading", { name: "Giriş çıkış" });
    const chosen = await screen.findByRole("tab", {
      name: tab,
      selected: true,
    });
    await waitFor(() => {
      const said = figure.querySelector("strong")?.textContent;
      expect(said).toMatch(/^\d+$/);
      expect(chosen.textContent).toContain(said);
    });
  }
  expect(
    within(strip()).getAllByRole("button", { name: "Giriş çıkış" })
  ).toHaveLength(1);
});

it("keeps what was searched while another tab is looked at", async () => {
  await openProgram("Personel");
  const search = (): HTMLInputElement =>
    within(pane()).getByRole<HTMLInputElement>("searchbox");
  fireEvent.change(search(), { target: { value: "ayşe" } });
  fireEvent.click(screen.getByRole("link", { name: "İzinler" }));
  await screen.findByRole("heading", { name: "İzinler" });
  openTab("Personel");
  await screen.findByRole("heading", { name: "Personel" });
  expect(search().value).toBe("ayşe");
});

it("closes the window of a new person, and goes back to the list from one deleted", async () => {
  const office = createOffice();
  await openProgram("Personel", { office });
  fireEvent.click(
    (await screen.findAllByRole("button", { name: "Yeni personel" }))[0]!
  );
  const form = within(await screen.findByRole("dialog"));
  fireEvent.change(form.getByLabelText(/^Ad/), {
    target: { value: "Can Demir" },
  });
  fireEvent.click(form.getByRole("button", { name: /kaydet|ekle|aç/i }));
  await screen.findByRole("heading", { name: "Can Demir" });
  openTab("Personel");
  await screen.findByRole("heading", { name: "Personel" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(office.rows("staff.employee")).toHaveLength(1);
  openTab("Can Demir");
  await screen.findByRole("heading", { name: "Can Demir" });
  await click("Diğer işlemler");
  fireEvent.click(await screen.findByRole("menuitem", { name: /sil$/i }));
  fireEvent.click(
    within(await screen.findByRole("dialog")).getByRole("button", {
      name: /sil$/i,
    })
  );
  await screen.findByRole("heading", { name: "Personel" });
  expect(
    within(strip()).queryByRole("button", { name: "Can Demir" })
  ).toBeNull();
});

it("opens the entry screen every time F9 is pressed", async () => {
  // jsdom draws no full screen.
  Object.assign(Element.prototype, {
    requestFullscreen: vi.fn(() => Promise.resolve()),
  });
  Object.assign(document, { exitFullscreen: () => Promise.resolve() });
  await openProgram("Bugün");
  for (let time = 0; time < 2; time += 1) {
    fireEvent.keyDown(window, { key: "F9", code: "F9" });
    fireEvent.keyDown(await screen.findByTestId("entry-screen"), {
      key: "Escape",
    });
    await waitFor(() => {
      expect(screen.queryByTestId("entry-screen")).toBeNull();
    });
  }
});
