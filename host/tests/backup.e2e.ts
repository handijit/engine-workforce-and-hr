// The papers kept beside a leave and a notice, and the backup, in the built host: closing the
// program takes a backup, and that backup brings every kind of paper back in a program of its own.
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { answerDialogs, button, menu, row, settings, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

/** Every backup below a data folder. */
const backupsIn = (folder: string): string[] =>
  existsSync(folder)
    ? readdirSync(folder, { recursive: true, encoding: "utf8" })
        .filter((name) => name.endsWith("_otomatik.zip"))
        .map((name) => join(folder, name))
    : [];

const openLeave = async (page: Page): Promise<void> => {
  await menu(page, "İzinler");
  await tab(page, "Tümü");
  await row(page, /Canan Kaya/).click();
};
const openNotice = async (page: Page): Promise<void> => {
  await menu(page, "Personel");
  await row(page, /Ayşe Demir/).click();
  await tab(page, "KVKK");
  await page.locator("tbody tr").first().click();
};
/** Each kind of record that keeps papers, with the papers given to it. */
const KEPT: readonly {
  readonly open: (page: Page) => Promise<void>;
  readonly papers: Readonly<Record<string, Buffer | string>>;
}[] = [
  {
    open: openLeave,
    papers: { "izin-formu.pdf": "%PDF-1.4\n%%EOF\n", "rapor.png": PNG },
  },
  { open: openNotice, papers: { "imzali-metin.pdf": "%PDF-1.4\n%%EOF\n" } },
];
const card = (page: Page, name: string) =>
  button(page, `“${name.replace(/\.[a-z]+$/, "")}” için işlemler`);

test("closing takes a backup, and it brings every paper back", async () => {
  test.setTimeout(180_000);
  const chosen = mkdtempSync(join(tmpdir(), "files-"));
  const { app, page, folder } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, { company: "Demir Metal", isSample: true });
  for (const { open, papers } of KEPT) {
    await open(page);
    for (const [name, content] of Object.entries(papers)) {
      const path = join(chosen, name);
      writeFileSync(path, content);
      await answerDialogs(app, { open: path, save: path });
      await button(page, "Dosya ekle").first().click();
      await expect(card(page, name)).toBeVisible();
    }
    await page.keyboard.press("Escape");
  }
  const before = backupsIn(folder);
  await app.close();
  const taken = backupsIn(folder).filter((name) => !before.includes(name));
  expect(taken).toHaveLength(1);

  const other = await launchHost();
  other.page.setDefaultTimeout(10_000);
  await passFirstStart(other.page, { company: "Başka", isSample: false });
  await answerDialogs(other.app, { open: taken[0] as string, save: chosen });
  await settings(other.page, "Yedekleme");
  await button(other.page, /Dosyadan geri yükle/).click();
  await button(other.page, "Yedeği seç").click();
  await expect(other.page.getByText("Yedek geri yüklendi.")).toBeVisible({
    timeout: 30_000,
  });
  for (const { open, papers } of KEPT) {
    await open(other.page);
    for (const name of Object.keys(papers))
      await expect(card(other.page, name)).toBeVisible();
    await expect(other.page.getByText("Dosyası yok")).toHaveCount(0);
    await other.page.keyboard.press("Escape");
  }
  await other.app.close();
});
