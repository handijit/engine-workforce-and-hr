// Every table says how its cells are edited or why they are not (TASARIM section 6), and what is
// typed in a cell is written as the record's form writes it.
import { undeclaredCells } from "@handijitcom/qa";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { createOffice, line } from "../support/office";
import type { Office } from "../support/office";
import { click, openProgram } from "../support/screen";

const TODAY = "2026-04-01";
const settle = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 60));
const go = (item: string): void => {
  fireEvent.click(screen.getByRole("link", { name: item }));
};
const openTab = async (name: RegExp): Promise<void> => {
  fireEvent.click(await screen.findByRole("tab", { name }));
  await settle();
};
const rowOf = async (text: string): Promise<HTMLElement> =>
  (await screen.findByText(text)).closest("tr") as HTMLElement;
/** Opens a row's cell by its column. */
const openCell = async (text: string, column: RegExp): Promise<void> => {
  fireEvent.click(
    within(await rowOf(text)).getByRole("button", { name: column })
  );
};
/** Types in the open cell and takes it with Enter. */
const type = async (label: string, value: string): Promise<void> => {
  const field = await screen.findByLabelText(label, {
    selector: "td input",
  });
  fireEvent.change(field, { target: { value } });
  fireEvent.keyDown(field, { key: "Enter" });
};
const pick = async (name: RegExp): Promise<void> => {
  fireEvent.click(await screen.findByRole("option", { name }));
};
const hasCell = async (text: string, column: RegExp): Promise<boolean> =>
  within(await rowOf(text)).queryByRole("button", { name: column }) !== null;
const row = (office: Office, channel: string, id: string) =>
  office.call(`${channel}:get`, id);

/** The engine's tables on the screen; the backups' is app-kit's. */
const tables = (): HTMLTableElement[] =>
  [...document.querySelectorAll("table")].filter(
    (table) => table.getAttribute("aria-label") !== "Alınan yedekler"
  );
/** The columns that say nothing: qa's, and every other one with a name. */
const silent = (): string[] => [
  ...undeclaredCells(),
  ...tables().flatMap((table) =>
    [...table.querySelectorAll("thead th:not([data-ui-edit])")]
      .map((head) => head.textContent)
      .filter((text) => text !== "" && !/^(?:İşlemler|Seç)/u.test(text))
      .map((text) => `${table.getAttribute("aria-label") ?? ""} › ${text}`)
  ),
];

it("leaves no column of any table unexplained", async () => {
  const office = createOffice(TODAY);
  office.call("sample.load");
  office.call("shifts.override", {
    staff: [office.rows("staff.employee")[0]?.id],
    from: "2026-04-09",
    to: "2026-04-09",
    shiftType: null,
  });
  await openProgram("Bugün", { office });
  const found = new Set<string>();
  const seen = new Set<string>();
  const read = async (): Promise<void> => {
    await settle();
    for (const one of silent()) found.add(one);
    for (const table of tables())
      seen.add(table.getAttribute("aria-label") ?? "");
  };
  const readTabs = async (): Promise<void> => {
    await read();
    const count = screen.queryAllByRole("tab").length;
    for (let at = 0; at < count; at += 1) {
      fireEvent.click(screen.getAllByRole("tab")[at] as HTMLElement);
      await read();
    }
  };
  for (const item of [
    "Giriş çıkış",
    "Düzeltmeler",
    "Personel",
    "Çalışma düzeni",
    "İzinler",
    "Puantaj",
  ]) {
    go(item);
    await readTabs();
  }
  go("Giriş çıkış");
  await openTab(/^Tümü/);
  await click("Ayşe Demir");
  await screen.findByTestId("day-drawer");
  await read();
  go("Personel");
  await openTab(/^Tümü/);
  await click("Ayşe Demir");
  await screen.findByRole("tab", { name: /^Kart ve QR/ });
  await readTabs();
  go("Ayarlar");
  await click("Cihazlar");
  await screen.findByRole("table", { name: "Okuyucular" });
  await read();
  expect([...found]).toEqual([]);
  expect([...seen].sort()).toEqual(
    [
      "Alınan dosyalar",
      "Aydınlatma kayıtları",
      "Departmanlar",
      "Düzeltmeler",
      "Giriş çıkış",
      "Kart ve QR",
      "Kim hangi düzende",
      "Mart 2026 puantajı",
      "Okumalar",
      "Okuyucular",
      "Personel",
      "Tatiller",
      "Tek gün değişiklikleri",
      "Vardiya türleri",
      "Yıllık izin bakiyeleri",
      "Yıllık izin hakları",
      "Çalışma düzenleri",
      "İzin türleri",
      "İzinler",
    ].sort()
  );
}, 120_000);

it("writes a person's number, department and pattern in the list; one who left keeps none", async () => {
  const office = createOffice(TODAY);
  const unit = office.save("staff.department", { name: "Üretim" });
  const other = office.save("shifts.schedule", {
    name: "Hep akşam",
    cycle_days: 1,
    anchor_on: "2026-01-01",
    days: [{ shift: office.shift("Akşam") }],
  });
  const ada = office.person("Ada Kaya", { code: "7" });
  const berk = office.person("Berk Ata", { code: "8" });
  office.call("staff.credential.issue", { staff: ada.id, kind: "qr" });
  office.call("staff.leave", { staff: berk.id, leftOn: "2026-03-31" });
  await openProgram("Personel", { office });
  await openTab(/^Tümü/);
  await openCell("Ada Kaya", /^Sicil no/);
  await type("Sicil no", "70");
  await waitFor(() => {
    expect(row(office, "staff.employee", ada.id)["code"]).toBe("70");
  });
  await openCell("Ada Kaya", /^Departman/);
  await pick(/Üretim/);
  await waitFor(() => {
    expect(row(office, "staff.employee", ada.id)["department"]).toBe(unit.id);
  });
  await openCell("Ada Kaya", /^Çalışma düzeni/);
  await pick(/Hep akşam/);
  await waitFor(() => {
    expect(row(office, "staff.employee", ada.id)["schedule"]).toBe(other.id);
  });
  expect(await hasCell("Berk Ata", /^Çalışma düzeni/)).toBe(false);
  expect(await hasCell("Ada Kaya", /^(?:Kart|Kalan)/)).toBe(false);
  await click("Ada Kaya");
  await screen.findByRole("heading", { name: "Ada Kaya" });
});

it("moves a leave by its day, refuses an end before it, and reads an hourly one", async () => {
  const office = createOffice(TODAY);
  const ada = office.person("Ada Kaya");
  const berk = office.person("Berk Ata");
  const type_ = office.leaveType("yillik") ?? office.rows("leave.type")[0]?.id;
  const leave = office.save("leave.leave", {
    staff: ada.id,
    type: type_,
    starts_on: "2026-04-06",
    ends_on: "2026-04-07",
    unit: "day",
  });
  office.save("leave.leave", {
    staff: berk.id,
    type: type_,
    starts_on: "2026-04-08",
    ends_on: "2026-04-08",
    unit: "hour",
    from_time: "09:00",
    to_time: "11:00",
  });
  await openProgram("İzinler", { office });
  await openTab(/^Tümü/);
  await openCell("Ada Kaya", /^Bitiş/);
  await type("Bitiş", "2026-04-03");
  await screen.findByText("Bitiş başlangıçtan önce olamaz.");
  await settle();
  await type("Bitiş", "2026-04-10");
  await waitFor(() => {
    expect(row(office, "leave.leave", leave.id)).toMatchObject({
      ends_on: "2026-04-10",
      work_days: 5,
    });
  });
  expect(await hasCell("Berk Ata", /^(?:Başlangıç|Bitiş)/)).toBe(false);
  expect(await hasCell("Berk Ata", /^İzin türü/)).toBe(true);
  await click("Ada Kaya");
  await screen.findByTestId("leave-drawer");
});

it("offers no leave type out of use, and keeps the name of one a leave has", async () => {
  const office = createOffice(TODAY);
  const [first, second, third] = office.rows("leave.type");
  const person = office.person("Ada Kaya");
  office.save("leave.leave", {
    staff: person.id,
    type: first?.id,
    starts_on: "2026-04-06",
    ends_on: "2026-04-07",
    unit: "day",
  });
  for (const type_ of [first, second])
    office.save("leave.type", { active: false }, type_);
  await openProgram("İzinler", { office });
  await openTab(/^Tümü/);
  expect((await rowOf("Ada Kaya")).textContent).toContain(first?.["name"]);
  await openCell("Ada Kaya", /^İzin türü/);
  await screen.findByRole("option", { name: String(third?.["name"]) });
  expect(
    screen.queryByRole("option", { name: String(second?.["name"]) })
  ).toBeNull();
});

it("changes a holiday and a single day in their lists", async () => {
  const office = createOffice(TODAY);
  const ada = office.person("Ada Kaya");
  const holiday = office.save("shifts.holiday", {
    day: "2026-04-10",
    name: "Kuruluş günü",
    kind: "half_day",
    half_from: "13:00",
  });
  office.save("shifts.holiday", {
    day: "2026-04-13",
    name: "Köprü günü",
    kind: "administrative",
  });
  office.call("shifts.override", {
    staff: [ada.id],
    from: "2026-04-09",
    to: "2026-04-09",
    shiftType: null,
    reason: "Eğitim",
  });
  await openProgram("Çalışma düzeni", { office });
  await openTab(/^Tatiller/);
  await openCell("Kuruluş günü", /^Tatil başlangıcı/);
  await type("Tatil başlangıcı", "12:00");
  await waitFor(() => {
    expect(row(office, "shifts.holiday", holiday.id)["half_from"]).toBe(
      "12:00"
    );
  });
  expect(await hasCell("Köprü günü", /^Tatil başlangıcı/)).toBe(false);
  // A half day needs its hour: the reason stands beside the cell.
  await openCell("Köprü günü", /^Tür/);
  await pick(/Yarım gün/);
  await screen.findByText("Yarım günde tatilin başladığı saati yazın.");
  await openTab(/^Tek gün/);
  await openCell("Ada Kaya", /^Neden/);
  await type("Neden", "Eğitim günü");
  await waitFor(() => {
    expect(office.rows("shifts.day-override")[0]?.["reason"]).toBe(
      "Eğitim günü"
    );
  });
});

it("corrects a right written by hand, never the legal one, and reads the readings", async () => {
  const office = createOffice(TODAY);
  const ada = office.person("Ada Kaya", { hired_on: "2024-01-05" });
  office.call("leave.accrue.scan");
  const right = office.save("leave.entitlement", {
    staff: ada.id,
    accrued_on: "2026-01-01",
    days: 3,
    source: "manual",
    note: "Eksik yazılmış",
  });
  const reader = office.terminal();
  office.take(reader, line(ada["card_code"], "2026-03-31", "08:00", "17:00"));
  await openProgram("Personel", { office });
  await click("Ada Kaya");
  await openTab(/^İzinler/);
  await openCell("Eksik yazılmış", /^Gün/);
  await type("Gün", "4");
  await waitFor(() => {
    expect(row(office, "leave.entitlement", right.id)["days"]).toBe(4);
  });
  const rights = await screen.findByRole("table", {
    name: "Yıllık izin hakları",
  });
  const legal = within(rights).getAllByText("Yasal hak")[0]?.closest("tr");
  expect(within(legal as HTMLElement).queryAllByRole("button")).toEqual([]);
});
