// What every host test does: go to a menu item or a settings section, answer the file dialogs.
import type { ElectronApplication, Locator, Page } from "@playwright/test";

/** Answers the system's file dialogs, which no test can click. */
export const answerDialogs = (
  app: ElectronApplication,
  paths: { open: string; save: string }
) =>
  app.evaluate(({ dialog }, { open, save }) => {
    dialog.showOpenDialog = () =>
      Promise.resolve({ canceled: false, filePaths: [open] });
    dialog.showSaveDialog = () =>
      Promise.resolve({ canceled: false, filePath: save });
  }, paths);

export const menu = (page: Page, name: string) =>
  page.getByRole("link", { name, exact: true }).first().click();

export const settings = async (page: Page, section: string): Promise<void> => {
  await menu(page, "Ayarlar");
  await page
    .getByRole("navigation", { name: "Ayar bölümleri" })
    .getByRole("button", { name: section, exact: true })
    .click();
};

export const button = (scope: Page | Locator, name: string | RegExp): Locator =>
  scope.getByRole("button", { name, exact: typeof name === "string" });

/** The dialog on top. */
export const dialog = (page: Page): Locator => page.getByRole("dialog").last();

export const tab = (page: Page, name: string): Promise<void> =>
  page
    .getByRole("tab", { name: new RegExp(`^${name}`) })
    .first()
    .click();

export const row = (page: Page, text: string | RegExp): Locator =>
  page.getByRole("row", { name: text }).first();

/** Opens the record a row is of: its name is the row's first link, the other cells are edited. */
export const openLink = (row: Locator): Promise<void> =>
  row
    .locator("[data-ui-record-link]")
    .filter({ visible: true })
    .first()
    .click();
export const openRow = (page: Page, text: string | RegExp): Promise<void> =>
  openLink(row(page, text));

const escaped = (text: string): string => text.replace(/[()?.]/g, "\\$&");

/** A field by its label, required or not. */
export const field = (scope: Page | Locator, name: string): Locator =>
  scope
    .getByLabel(name, { exact: true })
    .or(
      scope.getByLabel(
        new RegExp(`^${escaped(name)}\\s*\\*?\\s*(\\(zorunlu\\))?$`)
      )
    )
    .first();

/** Picks an option of a choice or a searched list. */
export const choose = async (
  scope: Locator,
  label: string,
  option: RegExp
): Promise<void> => {
  await field(scope, label).click();
  await scope.page().getByRole("option", { name: option }).first().click();
};

/** Takes a terminal's file through the wizard's steps, up to its preview. */
export const openPunchFile = async (page: Page): Promise<void> => {
  await menu(page, "Giriş çıkış");
  await button(page, "Okumaları al").click();
  // A message of the step before may stand over the wizard's buttons.
  for (const message of await page
    .getByRole("region", { name: "Bildirimler" })
    .getByRole("button", { name: /kapat/i })
    .all())
    await message.click({ timeout: 2_000 }).catch(() => undefined);
  await button(page, "Dosya seç").click();
  await button(page, "Başka dosya seç").waitFor();
};

/** Escape closes a message first; the drawer's own button closes the drawer. */
export const closeDrawer = (page: Page): Promise<void> =>
  dialog(page).getByRole("button", { name: "Kapat" }).first().click();

/**
 * Ayşe Demir's row in Giriş çıkış on the last day she came: before a shift begins today has no
 * reading, a Sunday neither.
 */
export const cameRow = async (page: Page): Promise<Locator> => {
  const came = row(page, /Ayşe Demir/);
  for (let back = 0; back < 7; back += 1) {
    await came.waitFor();
    if (/\d\d:\d\d/.test(await came.innerText())) break;
    await button(page, "Önceki gün").click();
    await page.waitForTimeout(300);
  }
  return came;
};

/** A day of Düzeltmeler with a reading missing: whose it is changes with the day the sample is loaded. */
export const ONE_READING = /Tek okuma/;
