// The sample goes in one step after the company built on it, and what the company entered stays.
import { expect, test } from "@playwright/test";

import { button, dialog, field, menu, row, settings } from "./drive";
import { launchHost, passFirstStart } from "./launch";

test("the sample goes and an own person in its department stays", async () => {
  const { app, page } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });

  await menu(page, "Personel");
  await button(page, "Yeni personel").first().click();
  await field(dialog(page), "Ad soyad").fill("Selin Uçar");
  await field(dialog(page), "Departman").click();
  await page.getByRole("option", { name: "Üretim" }).first().click();
  await button(dialog(page), "Kaydet").click();
  await expect(
    page.getByRole("heading", { name: "Selin Uçar" }).first()
  ).toBeVisible();

  await settings(page, "Örnek veri");
  await button(page, "Örnek veriyi sil").click();
  await expect(dialog(page)).toContainText("Sizin girdikleriniz kalır");
  if (process.env["SHOTS"] !== undefined)
    await page.screenshot({ path: `${process.env["SHOTS"]}/ornek-soru.png` });
  await button(dialog(page), "Örnek veriyi sil").click();
  await expect(page.getByText(/örnek kayıt silindi/)).toBeVisible();
  await expect(
    page.getByText("Örnek kayıt yok.", { exact: true })
  ).toBeVisible();

  await menu(page, "Personel");
  await expect(
    row(page, /Selin Uçar.*Üretim|Üretim.*Selin Uçar/)
  ).toBeVisible();
  await expect(row(page, /Ayşe Demir/)).toHaveCount(0);
  await app.close();
});
