// The parts every program shares, driven in the built host as a user does.
import { readdirSync } from "node:fs";

import { expect, test } from "@playwright/test";

import {
  button,
  cameRow,
  closeDrawer,
  dialog,
  field,
  menu,
  row,
  openLink,
  openRow,
  settings,
  tab,
} from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";

test("the shared parts work in the built host", async () => {
  const { app, page } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: false });

  await test.step("the company typed at the first start is in Ayarlar and is changed there", async () => {
    await settings(page, "Firma");
    await expect(page.getByRole("textbox", { name: /Firma adı/ })).toHaveValue(
      "Demir Ticaret"
    );
    await page
      .getByRole("textbox", { name: "İl", exact: true })
      .fill("Kocaeli");
    await page.getByRole("button", { name: "Kaydet" }).first().click();
    await expect(page.getByText("Firma bilgileri kaydedildi.")).toBeVisible();
  });

  await test.step("every menu item opens", async () => {
    await menu(page, "Raporlar");
    await expect(
      page.getByRole("heading", { name: "Raporlar" }).first()
    ).toBeVisible();
    await menu(page, "Bugün");
    await expect(
      page.getByRole("heading", { name: "Bugün" }).first()
    ).toBeVisible();
  });
  await app.close();
});

// TASARIM section 2: the small lists and the rules are tabs of the page they are about.
test("the lists and the rules are changed on their own pages", async () => {
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });

  await test.step("a rule not saved is asked about before its tab is left", async () => {
    await menu(page, "Puantaj");
    await tab(page, "Kurallar");
    const minutes = field(page, "Peş peşe okutma");
    await minutes.fill("5");
    await tab(page, "Aylık cetvel");
    await button(dialog(page), /kal|vazgeç/i)
      .first()
      .click();
    await expect(minutes).toHaveValue("5");
    await minutes.press("Enter");
    await expect(page.getByText("Kaydedildi.")).toBeVisible();
    await tab(page, "Aylık cetvel");
    await tab(page, "Kurallar");
    await expect(minutes).toHaveValue("5");
  });

  await test.step("a pattern half changed waits in its tab, which asks before it closes", async () => {
    await menu(page, "Çalışma düzeni");
    await openRow(page, /Hafta içi sabah/);
    const name = field(page, "Ad");
    await name.fill("Yaz düzeni");
    await menu(page, "Personel");
    await expect(row(page, /Ayşe Demir/)).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const open = page.getByRole("navigation", { name: "Açık sekmeler" });
    await button(open, "Hafta içi sabah").click();
    await expect(name).toHaveValue("Yaz düzeni");
    const close = button(open, "Hafta içi sabah sekmesini kapat");
    await close.click();
    await button(dialog(page), /kal|vazgeç/i)
      .first()
      .click();
    await expect(name).toHaveValue("Yaz düzeni");
    await close.click();
    await button(dialog(page), "Sil ve kapat").click();
    await expect(close).toHaveCount(0);
  });

  await test.step("a leave in a year without its holidays adds them at once", async () => {
    await menu(page, "İzinler");
    await button(page, "İzin yaz").click();
    const box = dialog(page);
    await box.getByRole("combobox", { name: /Personel/ }).click();
    await page.keyboard.type("Nalan Kara");
    await page.keyboard.press("Enter");
    // 1 January is a holiday: a Monday in 2029.
    await field(box, "Başlangıç").fill("2029-01-01");
    await field(box, "Bitiş").fill("2029-01-05");
    await expect(box.getByText(/2029 resmî tatilleri eklenmedi/)).toBeVisible();
    await expect(box.getByText(/^5 iş günü/)).toBeVisible();
    await button(box, "Tatilleri ekle").click();
    await expect(box.getByText(/^4 iş günü/)).toBeVisible();
    await expect(box.getByText(/resmî tatilleri eklenmedi/)).toHaveCount(0);
    await button(box, "Vazgeç").click();
    await button(dialog(page), /^Sil ve (?:çık|kapat)$/u)
      .first()
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  await test.step("a department goes only when nobody is in it", async () => {
    await menu(page, "Personel");
    await tab(page, "Departmanlar");
    await button(page, "Üretim: sil").click();
    await button(dialog(page), "Sil").click();
    await expect(
      page.getByText("Üretim biriminde 12 personel var", { exact: false })
    ).toBeVisible();
    await expect(row(page, /Üretim/)).toBeVisible();
    await page.keyboard.press("Escape");
    await button(page, "Yeni departman").click();
    await field(dialog(page), "Ad").fill("Güvenlik");
    await button(dialog(page), "Kaydet").click();
    await button(page, "Güvenlik: sil").click();
    await button(dialog(page), "Sil").click();
    await expect(page.getByText("Departman silindi.")).toBeVisible();
    await expect(row(page, /Güvenlik/)).toHaveCount(0);
  });
  await app.close();
});

// A name typed and Enter at once, as a barcode reader does it too, picks the one that was typed and
// never the first of the list that stood there before the answer.
test("a person typed or clicked at once is the one picked", async () => {
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });

  const typed = async (): Promise<void> => {
    const picker = dialog(page).getByRole("combobox", { name: /Personel/ });
    for (const name of ["Yasin Güneş", "Nalan Kara"]) {
      await picker.click();
      await page.keyboard.type(name);
      await page.keyboard.press("Enter");
      await expect(picker).toHaveValue(name);
    }
    // A row that is seen is taken by the click, though the answer to the typing is on its way and
    // the next field is entered at once.
    await picker.click();
    await page.getByRole("option", { name: /Berk Yılmaz/ }).waitFor();
    await page.keyboard.type("Berk");
    await page
      .getByRole("option", { name: /Berk Yılmaz/ })
      .first()
      .click();
    await page.keyboard.press("Tab");
    await expect(picker).toHaveValue(/Berk Yılmaz/);
    await button(dialog(page), "Vazgeç").click();
    await button(dialog(page), /^Sil ve (?:çık|kapat)$/u)
      .first()
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  };
  await test.step("on a leave", async () => {
    await menu(page, "İzinler");
    await button(page, "İzin yaz").click();
    await typed();
  });
  await test.step("on a single day's shift", async () => {
    await menu(page, "Çalışma düzeni");
    await tab(page, "Tek gün");
    await button(page.getByRole("banner"), "Değişiklik yaz").click();
    await typed();
  });
  await test.step("on an unknown card", async () => {
    await menu(page, "Düzeltmeler");
    await tab(page, "Tanınmayan kart");
    await openRow(page, /40777/);
    await typed();
  });
  await app.close();
});

// A day's work is in a backup however the program is closed.
test("closing the program takes a backup", async () => {
  const { app, page, folder } = await launchHost();
  await passFirstStart(page, { company: "Demir Ticaret", isSample: false });
  const backups = (): string[] =>
    readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((name) =>
      /backups[\\/][^\\/]+\.zip$/.test(name)
    );
  const before = backups().length;
  await app.close();
  expect(backups().length).toBeGreaterThan(before);
});

// ORTAK section 11: without a valid license every write is greyed and says why; reading, printing,
// exports and backups stay open. The engine adds its own writes here: a write without `isWrite`
// on a page's action, or a dialog that is not `WriteFormDialog`, stays open and fails.
test("the program is read-only while its license is not valid", async () => {
  const { app, page } = await launchReadOnlyHost("Demir Ticaret");
  await settings(page, "Firma");
  const save = page.getByRole("button", { name: "Kaydet" }).first();
  await expect(save).toBeDisabled();
  await save.locator('xpath=ancestor::*[@tabindex="0"][1]').focus();
  await expect(page.getByRole("tooltip")).toBeVisible();
  await settings(page, "Yedekleme");
  await expect(
    page.getByRole("button", { name: "Şimdi yedek al" })
  ).toBeEnabled();
  // The engine's own writes. By its words: a greyed button may draw its reason beside them.
  const greyed = (name: string | RegExp) =>
    expect(
      page.getByRole("button").filter({ hasText: name }).first()
    ).toBeDisabled();
  const greyedItems = async (names: readonly string[]): Promise<void> => {
    await button(page, "Diğer işlemler").click();
    for (const name of names)
      await expect(
        page.getByRole("menuitem").filter({ hasText: name }).first()
      ).toBeDisabled();
    await page.keyboard.press("Escape");
  };
  await menu(page, "Giriş çıkış");
  await greyed("Okumaları al");
  await openLink(await cameRow(page));
  await greyed(/^(Giriş|Çıkış) ekle/);
  await greyed("Günün vardiyasını değiştir");
  await greyed("Geçersiz say");
  await closeDrawer(page);
  await menu(page, "Düzeltmeler");
  await tab(page, "Tanınmayan kart");
  await openRow(page, /40777/);
  await greyed("Bağla");
  await page.keyboard.press("Escape");
  await menu(page, "Personel");
  await greyed("Yeni personel");
  // Ctrl+N opens nothing that could not be saved.
  await page.keyboard.press("ControlOrMeta+n");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await openRow(page, /Ayşe Demir/);
  await greyed("İzin yaz");
  await expect(button(page, "Giriş çıkış dökümünü yazdır")).toBeEnabled();
  await greyedItems([
    "Bilgileri düzenle",
    "Çalışma koşullarını düzenle",
    "Çalışma düzeni ver",
    "İşten çıkış",
    "Sil",
  ]);
  await tab(page, "Kart ve QR");
  await greyed("Yenile");
  await menu(page, "Çalışma düzeni");
  await greyed("Yeni düzen");
  await tab(page, "Tek gün");
  await greyed("Değişiklik yaz");
  await tab(page, "Tatiller");
  await greyed("Resmî tatilleri ekle");
  await greyed("Yeni tatil");
  await tab(page, "Vardiya türleri");
  await greyed("Yeni vardiya türü");
  await menu(page, "İzinler");
  await greyed("İzin yaz");
  await tab(page, "Tümü");
  await openRow(page, /Canan Kaya/);
  await greyed("Değiştir");
  await greyed("Dosya ekle");
  await closeDrawer(page);
  await menu(page, "Puantaj");
  await greyed("Onayla");
  await expect(button(page, "Yazdır")).toBeEnabled();
  await menu(page, "Giriş çıkış");
  await tab(page, "Alınan dosyalar");
  await greyed("Geri al");
  await settings(page, "Cihazlar");
  await greyed("Yeni okuyucu");
  await greyed("Klasör izle");
  await menu(page, "Personel");
  await tab(page, "KVKK");
  await greyed("Hepsine ver");
  await tab(page, "Departmanlar");
  await greyed("Yeni departman");
  await app.close();
});
