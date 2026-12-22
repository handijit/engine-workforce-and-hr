// A month of a small workplace in the built host, as a user does it (engine document section 9):
// the people from a list, a terminal's file and its preview, the same file again, an unknown card,
// a forgotten exit, the timesheet approved, closed to changes, exported and opened again, a watched
// folder, the entry screen, a notice and the destruction of the old readings.
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { shiftDay, weekdayOf } from "../../lib/shared/rules/clock";
import {
  periodDays,
  periodOf,
  shiftPeriod,
} from "../../lib/shared/rules/timesheet";

import {
  answerDialogs,
  button,
  choose,
  closeDrawer,
  dialog,
  field,
  menu,
  openPunchFile,
  row,
  settings,
  tab,
} from "./drive";
import { launchHost, passFirstStart } from "./launch";

const today = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
/** Two months ago: over, and old enough to be destroyed with the shortest retention. */
const PERIOD = shiftPeriod(periodOf(today), -2);
const { from, to } = periodDays(PERIOD);
const DAYS: string[] = [];
for (let day = from; day <= to; day = shiftDay(day, 1)) DAYS.push(day);
const WORKDAYS = DAYS.filter((day) => weekdayOf(day) <= 5);
const shown = (day: string): string => day.split("-").reverse().join(".");

const PEOPLE = [
  ["Ayşe Yılmaz", "100"],
  ["Berk Kaya", "101"],
  ["Ceren Ak", "102"],
] as const;

/** Everybody in at 08:04 and out at 17:00; Berk forgets the first day's exit. */
const punches = WORKDAYS.flatMap((day, index) =>
  ["100", "101", "777"].flatMap((card) => [
    `${card};${shown(day)};${index === 1 && card === "100" ? "08:06" : "08:04"}`,
    ...(index === 0 && card === "101" ? [] : [`${card};${shown(day)};17:00`]),
  ])
);

test("a month from the terminal's file to the destruction of its readings", async () => {
  test.setTimeout(300_000);
  const desk = mkdtempSync(join(tmpdir(), "desk-"));
  const write = (name: string, lines: readonly string[]): string => {
    const path = join(desk, name);
    writeFileSync(path, `\uFEFF${lines.join("\r\n")}\r\n`);
    return path;
  };
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Demir Metal", isSample: false });

  await test.step("the people come from a list, with their cards", async () => {
    const list = write("personel.csv", [
      "Ad soyad;Kart no;İşe giriş",
      ...PEOPLE.map(([name, card]) => `${name};${card};02.01.2020`),
    ]);
    await answerDialogs(app, { open: list, save: list });
    await settings(page, "İçe ve dışa aktarma");
    await button(page, "İçe aktarmayı başlat").click();
    await button(page, "Dosya seç").click();
    await expect(page.getByText(/· 3 satır/)).toBeVisible();
    await button(page, "İleri").click();
    await button(page, "İleri").click();
    await expect(page.getByText(/3 yeni kayıt eklenecek/)).toBeVisible();
    await button(page, "İçe aktar").click();
    await menu(page, "Personel");
    await expect(row(page, /Ayşe Yılmaz/)).toContainText("Kart");
  });

  await test.step("all of them get the pattern at once", async () => {
    await menu(page, "Çalışma düzeni");
    await tab(page, "Kim hangi düzende");
    await page.getByRole("checkbox", { name: "Hepsini seç" }).check();
    await button(page, "3 personele düzen ver").click();
    const box = dialog(page);
    await choose(box, "Çalışma düzeni", /Hafta içi sabah/);
    await field(box, "Başlangıç").fill(from);
    await button(box, "Düzeni ver").click();
    await expect(row(page, /Berk Kaya/)).toContainText("Hafta içi sabah");
  });

  await test.step("the terminal is told of", async () => {
    await settings(page, "Cihazlar");
    await button(page, "Yeni okuyucu").click();
    await field(dialog(page), "Ad").fill("Fabrika kapısı");
    await button(dialog(page), "Kaydet").click();
    await expect(row(page, /Fabrika kapısı/)).toContainText("Kayıt bekleniyor");
  });

  await test.step("its file is previewed, then taken", async () => {
    const file = write("terminal.csv", ["Kart no;Tarih;Saat", ...punches]);
    await answerDialogs(app, { open: file, save: file });
    await openPunchFile(page);
    await expect(
      page.getByText(`terminal.csv · ${String(punches.length)} satır`)
    ).toBeVisible();
    await button(page, "İleri").click();
    const preview = page.getByTestId("punch-import");
    await expect(
      preview.getByText("Henüz hiçbir şey yazılmadı.")
    ).toBeVisible();
    await expect(row(page, /777/)).toContainText(String(WORKDAYS.length * 2));
    await button(page, "Okumaları kaydet").click();
    await expect(
      page.getByText(`${String(punches.length)} okuma alındı.`, {
        exact: false,
      })
    ).toBeVisible();
  });

  await test.step("the unknown card is given to its holder", async () => {
    await row(page, /777/).click();
    const box = dialog(page);
    await box.getByRole("combobox", { name: /Personel/ }).click();
    await page.getByRole("option", { name: /Ceren Ak/ }).click();
    await button(box, "Bağla").click();
    await expect(page.getByText("Kart Ceren Ak adına bağlandı.")).toBeVisible();
    await expect(row(page, /777/)).toHaveCount(0);
  });

  await test.step("the same file is not taken twice", async () => {
    await openPunchFile(page);
    await expect(page.getByText(/Bu dosya daha önce alınmış/)).toBeVisible();
    // A file is open: leaving asks first.
    await button(page, "Vazgeç").click();
    await button(dialog(page), /kaydetmeden|çık/i).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Giriş çıkış" }).first()
    ).toBeVisible();
  });

  await test.step("a month with an open day is not approved", async () => {
    await menu(page, "Puantaj");
    await page.getByLabel("Ay", { exact: true }).fill(PERIOD);
    await expect(
      page.getByText(/1 gün düzeltme bekliyor/).first()
    ).toBeVisible();
    await button(page, "Hesapla").click();
    await expect(button(page, /Onayla$/)).toBeDisabled();
    await button(page, "Düzeltmelere git").click();
  });

  await test.step("the forgotten exit is written with its reason", async () => {
    await tab(page, "Tek okuma");
    await row(page, /Berk Kaya/).click();
    await button(page, "Çıkış ekle").click();
    const box = dialog(page);
    await field(box, "Saat").fill("17:00");
    await button(box, "Kaydet").click();
    await expect(box.getByText(/Nedenini yazın/)).toBeVisible();
    await field(box, "Neden").fill("Çıkış okutmayı unuttu");
    await button(box, "Kaydet").click();
    await expect(page.getByTestId("day-drawer")).toContainText("Elle");
    await closeDrawer(page);
    await page.keyboard.press("Escape");
    await expect(row(page, /Berk Kaya/)).toHaveCount(0);
  });

  await test.step("a reading four minutes late is on time, six is late", async () => {
    await menu(page, "Giriş çıkış");
    await page.getByLabel("Gün", { exact: true }).fill(WORKDAYS[1] as string);
    await expect(row(page, /Ayşe Yılmaz/)).toContainText("0:06");
    await expect(row(page, /Ayşe Yılmaz/)).toContainText("Geç");
    await expect(row(page, /Berk Kaya/)).toContainText("Geldi");
  });

  const openMonth = async (): Promise<void> => {
    await menu(page, "Puantaj");
    await page.getByLabel("Ay", { exact: true }).fill(PERIOD);
  };
  await test.step("the month is approved and exported", async () => {
    await openMonth();
    await button(page, "Onayla").click();
    await expect(page.getByText("Onaylı", { exact: true })).toBeVisible();
    const file = join(desk, "puantaj.xlsx");
    await answerDialogs(app, { open: file, save: file });
    await button(page, "Excel'e aktar").click();
    await expect.poll(() => existsSync(file)).toBe(true);
  });

  await test.step("its days do not change until it is opened with a reason", async () => {
    await menu(page, "Giriş çıkış");
    await page.getByLabel("Gün", { exact: true }).fill(WORKDAYS[0] as string);
    await row(page, /Berk Kaya/).click();
    const drawer = page.getByTestId("day-drawer");
    await expect(drawer.getByText(/puantajı onaylı/)).toBeVisible();
    await expect(button(drawer, "Çıkış ekle")).toHaveCount(0);
    await closeDrawer(page);
    await openMonth();
    await button(page, "Kilidi aç").click();
    await field(dialog(page), "Neden").fill("Fazla çalışma eklenecek");
    await button(dialog(page), "Kilidi aç").click();
    await expect(page.getByText("Açık", { exact: true })).toBeVisible();
    await button(page, "Hesapla").click();
    await button(page, "Onayla").click();
    await button(page, "Kilitle").click();
    await expect(page.getByText("Kilitli", { exact: true })).toBeVisible();
  });

  await test.step("a watched folder's file is taken by itself", async () => {
    const folder = mkdtempSync(join(tmpdir(), "watched-"));
    await answerDialogs(app, { open: folder, save: folder });
    await settings(page, "Cihazlar");
    await button(page, "Fabrika kapısı: klasör izle").click();
    await expect(row(page, /Fabrika kapısı/)).toContainText("watched-");
    const daily = join(folder, "gunluk.csv");
    writeFileSync(
      daily,
      `Kart no;Tarih;Saat\r\n100;${shown(shiftDay(today, -1))};08:00\r\n100;${shown(shiftDay(today, -1))};17:00\r\n`
    );
    // A file still being written is left alone: this one was finished a minute ago.
    const minuteAgo = new Date(Date.now() - 60_000);
    utimesSync(daily, minuteAgo, minuteAgo);
    await button(page, "Klasörlere şimdi bak").click();
    await expect(page.getByText("1 dosya alındı.")).toBeVisible();
    await menu(page, "Giriş çıkış");
    await tab(page, "Alınan dosyalar");
    await expect(row(page, /gunluk\.csv/)).toContainText("2");
    expect(readdirSync(folder, { recursive: true }).join()).toContain(
      "islenenler"
    );
  });

  await test.step("the entry screen reads a card and refuses another", async () => {
    await page.keyboard.press("F9");
    const screen = page.getByTestId("entry-screen");
    await page.keyboard.type("101");
    await page.keyboard.press("Enter");
    await expect(screen).toContainText("Berk Kaya");
    await expect(screen).toContainText("Giriş ·");
    await page.keyboard.type("555");
    await page.keyboard.press("Enter");
    await expect(screen).toContainText("Kart tanınmadı");
    await page.keyboard.press("Escape");
    await expect(screen).toHaveCount(0);
  });

  await test.step("a notice is recorded for everybody", async () => {
    await menu(page, "Personel");
    await tab(page, "KVKK");
    await button(page, "Hepsine ver").click();
    const box = dialog(page);
    await box.getByRole("checkbox", { name: /Metni de yazdır/ }).uncheck();
    await button(box, "Kaydet").click();
    await expect(row(page, /Ceren Ak/)).toContainText("Verildi");
  });

  await test.step("the readings past their time are destroyed, the timesheet stays", async () => {
    await field(page, "Saklama süresi").fill("1");
    await page.keyboard.press("Tab");
    const section = page.getByRole("button", { name: "Kaydet" });
    for (const each of await section.all())
      if (await each.isEnabled()) await each.click();
    await page.getByRole("checkbox", { name: /20\d\d seç/ }).check();
    await button(page, "Seçilenleri imha et").click();
    await button(dialog(page), "İmha et").click();
    await expect(button(page, "Tutanağı yazdır")).toBeVisible();
    await openMonth();
    await expect(row(page, /Ayşe Yılmaz/)).toContainText(
      String(WORKDAYS.length)
    );
  });
  await app.close();
});

/** What 40,000 lines may take in the packaged data process, the other agents' load allowed for. */
const LIMIT_MS = 20_000;

test("a month of five hundred people is taken in seconds", async () => {
  test.setTimeout(300_000);
  const desk = mkdtempSync(join(tmpdir(), "desk-"));
  const { app, page } = await launchHost();
  page.setDefaultTimeout(60_000);
  await passFirstStart(page, { company: "Demir Metal", isSample: false });
  const cards = Array.from({ length: 500 }, (_, index) =>
    String(10_000 + index)
  );
  const list = join(desk, "personel.csv");
  writeFileSync(
    list,
    `\uFEFFAd soyad;Kart no;İşe giriş\r\n${cards.map((card) => `Personel ${card};${card};02.01.2020`).join("\r\n")}\r\n`
  );
  await answerDialogs(app, { open: list, save: list });
  await settings(page, "İçe ve dışa aktarma");
  await button(page, "İçe aktarmayı başlat").click();
  await button(page, "Dosya seç").click();
  await button(page, "İleri").click();
  await button(page, "İleri").click();
  await button(page, "İçe aktar").click();
  await expect(page.getByText(/500/).first()).toBeVisible();
  await settings(page, "Cihazlar");
  await button(page, "Yeni okuyucu").click();
  await field(dialog(page), "Ad").fill("Fabrika kapısı");
  await button(dialog(page), "Kaydet").click();
  await expect(row(page, /Fabrika kapısı/)).toBeVisible();

  const lines = WORKDAYS.slice(0, 20).flatMap((day) =>
    cards.flatMap((card) =>
      ["08:00", "12:00", "13:00", "17:00"].map(
        (time) => `${card};${shown(day)};${time}`
      )
    )
  );
  const file = join(desk, "terminal.csv");
  writeFileSync(file, `Kart no;Tarih;Saat\r\n${lines.join("\r\n")}\r\n`);
  await answerDialogs(app, { open: file, save: file });
  await openPunchFile(page);
  const asked = performance.now();
  await button(page, "İleri").click();
  await expect(page.getByText("Henüz hiçbir şey yazılmadı.")).toBeVisible({
    timeout: LIMIT_MS,
  });
  const previewed = performance.now() - asked;
  const start = performance.now();
  await button(page, "Okumaları kaydet").click();
  await expect(
    page.getByText(/40000 okuma alındı|40\.000 okuma alındı/)
  ).toBeVisible({ timeout: 60_000 });
  const took = performance.now() - start;
  console.log(
    `40.000 satır: önizleme ${(previewed / 1000).toFixed(1)} sn, alım ${(took / 1000).toFixed(1)} sn`
  );
  expect(took).toBeLessThan(LIMIT_MS);
  await app.close();
});
