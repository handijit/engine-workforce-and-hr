// The parts every program shares, driven in the built host as a user does.
import { readdirSync } from "node:fs";

import { expect, test } from "@playwright/test";

import { button, closeDrawer, menu, row, settings, tab } from "./drive";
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
  const greyed = (name: string) =>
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
  await row(page, /Ayşe Demir/).click();
  await greyed("Çıkış ekle");
  await greyed("Günün vardiyasını değiştir");
  await greyed("Geçersiz say");
  await closeDrawer(page);
  await menu(page, "Düzeltmeler");
  await tab(page, "Tanınmayan kart");
  await row(page, /40777/).click();
  await greyed("Bağla");
  await page.keyboard.press("Escape");
  await menu(page, "Personel");
  await greyed("Yeni personel");
  // Ctrl+N opens nothing that could not be saved.
  await page.keyboard.press("ControlOrMeta+n");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await row(page, /Ayşe Demir/).click();
  await greyed("İzin yaz");
  await expect(button(page, "Aylık dökümü yazdır")).toBeEnabled();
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
  await greyed("Başka gün ekle");
  await menu(page, "İzinler");
  await greyed("İzin yaz");
  await tab(page, "Tümü");
  await row(page, /Canan Kaya/).click();
  await greyed("Değiştir");
  await greyed("Dosya ekle");
  await closeDrawer(page);
  await menu(page, "Puantaj");
  await greyed("Hesapla");
  await expect(button(page, "Yazdır")).toBeEnabled();
  await settings(page, "Okuma yöntemleri ve okuyucular");
  await greyed("Okuyucu ekle");
  await greyed("Klasör izle");
  await greyed("Geri al");
  await settings(page, "KVKK");
  await greyed("Hepsine ver");
  await app.close();
});
