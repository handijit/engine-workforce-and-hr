// The day drawer and the calendar as somebody who barely knows computers uses them.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { createOffice, line } from "../support/office";
import type { Office, Row } from "../support/office";
import { click, openProgram } from "../support/screen";

const openCalendar = async (
  office: Office,
  { name }: Row,
  day: string
): Promise<void> => {
  await openProgram("Personel", { office });
  fireEvent.click(await screen.findByText(String(name)));
  fireEvent.click(await screen.findByRole("tab", { name: "Aylık takvim" }));
  fireEvent.click(await screen.findByRole("button", { name: day }));
  await screen.findByTestId("day-drawer");
};
const set = async (label: RegExp, value: string): Promise<void> => {
  fireEvent.change(await screen.findByLabelText(label), { target: { value } });
};
const box = (): HTMLElement =>
  screen.getAllByRole("dialog").at(-1) as HTMLElement;

it("keeps the day that was chosen when the way is changed", async () => {
  const office = createOffice("2026-04-03");
  const ada = office.person("Ada Kaya");
  office.take(
    office.terminal(),
    line(ada["card_code"], "2026-04-02", "08:00", "17:00")
  );
  await openCalendar(office, ada, "02.04.2026");
  await click("Çıkış ekle");
  await set(/^Gün/, "2026-04-01");
  await set(/^Saat/, "08:00");
  fireEvent.click(within(box()).getByRole("radio", { name: "Giriş" }));
  await click("Kaydet");
  await waitFor(() => {
    expect(office.day(ada.id, "2026-04-01")["firstIn"]).toContain(
      "2026-04-01T05:00"
    );
  });
});

it("opens an empty day under its own weekday and writes a reading to it", async () => {
  const office = createOffice("2026-04-16");
  const ada = office.person("Ada Kaya");
  // The first of April is a Wednesday.
  await openCalendar(office, ada, "01.04.2026");
  expect(
    screen.getByRole<HTMLButtonElement>("button", {
      name: "01.04.2026",
      hidden: true,
    }).style.gridColumnStart
  ).toBe("3");
  expect(
    screen.getByRole<HTMLButtonElement>("button", {
      name: "30.04.2026",
      hidden: true,
    }).disabled
  ).toBe(true);
  await click("Giriş ekle");
  await set(/^Saat/, "08:00");
  await click("Kaydet");
  await waitFor(() => {
    expect(office.day(ada.id, "2026-04-01")).toMatchObject({
      state: "incomplete",
    });
  });
});

it("offers the shift's hour for a day with one reading, and leaves it out only when asked", async () => {
  const office = createOffice("2026-04-03");
  const ada = office.person("Ada Kaya");
  office.take(office.terminal(), line(ada["card_code"], "2026-04-01", "08:00"));
  await openCalendar(office, ada, "01.04.2026");
  await screen.findByText(/Gece çalıştıysa/);
  await click("Olduğu gibi kabul et");
  await click("Kabul et");
  await screen.findByText("Birini seçin.");
  fireEvent.click(within(box()).getByRole("combobox", { name: /Eksik çıkış/ }));
  fireEvent.click(
    await screen.findByRole("option", { name: "Çıkış 17:00 yazılsın" })
  );
  fireEvent.click(await screen.findByLabelText("Okuyucu bozuktu"));
  await click("Saati yaz");
  await waitFor(() => {
    expect(office.day(ada.id, "2026-04-01")).toMatchObject({
      state: "present",
      workedMin: 480,
    });
  });
});

it("takes a reading left out back at its own place", async () => {
  const office = createOffice("2026-04-03");
  const ada = office.person("Ada Kaya");
  office.take(
    office.terminal(),
    line(ada["card_code"], "2026-04-01", "08:00", "17:00")
  );
  await openCalendar(office, ada, "01.04.2026");
  const [first] = await screen.findAllByRole("button", {
    name: "Geçersiz say",
  });
  fireEvent.click(first as HTMLElement);
  // The usual reasons are in sight, and none has to be picked.
  await screen.findByLabelText("Yanlışlıkla okutuldu");
  fireEvent.click(within(box()).getByRole("button", { name: "Geçersiz say" }));
  await waitFor(() => {
    expect(office.day(ada.id, "2026-04-01")).toMatchObject({
      state: "incomplete",
    });
  });
  await waitFor(() => {
    expect(
      within(screen.getByTestId("day-drawer")).getByRole("button", {
        name: "Geri al",
        hidden: true,
      })
    ).toBeTruthy();
  });
  fireEvent.click(
    within(screen.getByTestId("day-drawer")).getByRole("button", {
      name: "Geri al",
      hidden: true,
    })
  );
  await waitFor(() => {
    expect(office.day(ada.id, "2026-04-01")).toMatchObject({
      state: "present",
    });
  });
});

it("says that a new person's name is another's, and that they start later", async () => {
  const office = createOffice("2026-04-03");
  office.person("Ada Kaya");
  await openProgram("Personel", { office });
  await click("Yeni personel");
  fireEvent.change(within(box()).getByLabelText(/^Ad/), {
    target: { value: "Ada Kaya" },
  });
  fireEvent.change(within(box()).getByLabelText(/^İşe giriş/), {
    target: { value: "2030-01-01" },
  });
  await click("Kaydet");
  await screen.findByText(/işe 01\.01\.2030 günü başlıyor/);
  await screen.findByText(/Ada Kaya adında bir personel daha var/);
});
