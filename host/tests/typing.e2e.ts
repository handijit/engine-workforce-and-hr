// What is typed the moment a dialog opens is kept, its first letter too: every field of every dialog is the
// first one typed in, without waiting for the dialog's lists. A busy computer draws late: an answer that arrived
// but is not drawn yet, while the first key comes, once dropped that key.
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import {
  ONE_READING,
  button,
  cameRow,
  dialog,
  menu,
  openLink,
  openRow,
  settings,
  tab,
} from "./drive";
import { launchHost, passFirstStart } from "./launch";

type Computer = {
  readonly name: string;
  /** The processor's slowdown (CDP): 1 is this computer's own speed. */
  readonly slowdown: number;
  /** How long a drawing the page scheduled waits (ms), as behind other work. */
  readonly drawsLate: number;
};
const COMPUTERS: readonly Computer[] = [
  { name: "this computer", slowdown: 1, drawsLate: 0 },
  { name: "a slow processor", slowdown: 6, drawsLate: 0 },
  { name: "a busy computer that draws late", slowdown: 1, drawsLate: 150 },
];

/** React schedules its drawings through a MessageChannel: holds every message of one back. */
const LATE_DRAWING = (wait: number): string => `{
  const post = MessagePort.prototype.postMessage;
  MessagePort.prototype.postMessage = function (...message) {
    setTimeout(() => post.apply(this, message), ${String(wait)});
  };
}`;
const TYPED_IN =
  "input:not([type=checkbox], [type=radio], [type=file], [readonly], [disabled], [role=combobox]), textarea";

/** After the last key, until every drawing held back is done (ms). */
const SETTLED = 400;

type Case = {
  readonly name: string;
  /** Goes to the page, or opens the drawer, the dialog is on. */
  readonly go: (page: Page) => Promise<void>;
  readonly open: (page: Page) => Promise<void>;
  /** The dialog has the searched list of people. */
  readonly hasPeople?: boolean;
};

const press =
  (name: string | RegExp) =>
  (page: Page): Promise<void> =>
    button(page, name).first().click();
const at =
  (item: string, listTab?: string, text?: RegExp, own?: string) =>
  async (page: Page): Promise<void> => {
    await menu(page, item);
    if (listTab !== undefined) await tab(page, listTab);
    if (text !== undefined) await openRow(page, text);
    if (own !== undefined) await tab(page, own);
  };
const person = (own?: string) => at("Personel", "Tümü", /Ayşe Demir/, own);
const more = (name: string) => async (page: Page) => {
  await press("Diğer işlemler")(page);
  await page.getByRole("menuitem", { name, exact: true }).click();
};
const oneReading = at("Düzeltmeler", "Tümü", ONE_READING);

const CASES: readonly Case[] = [
  { name: "Yeni personel", go: at("Personel"), open: press("Yeni personel") },
  {
    name: "Yeni departman",
    go: at("Personel", "Departmanlar"),
    open: press("Yeni departman"),
  },
  { name: "Bilgileri düzenle", go: person(), open: more("Bilgileri düzenle") },
  {
    name: "Çalışma koşulları",
    go: person(),
    open: more("Çalışma koşullarını düzenle"),
  },
  {
    name: "Çalışma düzeni ver",
    go: person(),
    open: more("Çalışma düzeni ver"),
  },
  { name: "İşten çıkış", go: person(), open: more("İşten çıkış") },
  { name: "Kart ver", go: person("Kart ve QR"), open: press("Kart ver") },
  { name: "Kartı yenile", go: person("Kart ve QR"), open: press("Yenile") },
  { name: "İzin hakkı ekle", go: person("İzinler"), open: press("Hak ekle") },
  { name: "Çıkış ekle", go: oneReading, open: press("Çıkış ekle") },
  {
    name: "Olduğu gibi kabul et",
    go: oneReading,
    open: press("Olduğu gibi kabul et"),
  },
  {
    name: "Okumayı geçersiz say",
    go: async (page) => {
      await at("Giriş çıkış", "Tümü")(page);
      await openLink(await cameRow(page));
    },
    open: press("Geçersiz say"),
  },
  {
    name: "Kartı personele bağla",
    go: at("Düzeltmeler", "Tümü"),
    open: (page) => openRow(page, /40777/),
    hasPeople: true,
  },
  {
    name: "Tek gün değişikliği",
    go: at("Çalışma düzeni", "Tek gün"),
    open: press("Değişiklik yaz"),
    hasPeople: true,
  },
  {
    name: "Yeni tatil",
    go: at("Çalışma düzeni", "Tatiller"),
    open: press("Yeni tatil"),
  },
  {
    name: "Yeni vardiya türü",
    go: at("Çalışma düzeni", "Vardiya türleri"),
    open: press("Yeni vardiya türü"),
  },
  {
    name: "İzin yaz",
    go: at("İzinler", "Tümü"),
    open: press("İzin yaz"),
    hasPeople: true,
  },
  {
    name: "Yeni izin türü",
    go: at("İzinler", "İzin türleri"),
    open: press("Yeni izin türü"),
  },
  {
    name: "Yeni okuyucu",
    go: (page) => settings(page, "Cihazlar"),
    open: press("Yeni okuyucu"),
  },
];

/** What is typed in a field of each kind, and what then stands in it. */
const answerOf = (
  type: string
): { readonly keys: string; readonly value: string } => {
  if (type === "date") return { keys: "15102026", value: "2026-10-15" };
  if (type === "time") return { keys: "0915", value: "09:15" };
  return { keys: "23", value: "23" };
};

/** Types in one field with no wait before or between the keys; answers what was lost, if anything. */
const typeIn = async (page: Page, field: Locator): Promise<string | null> => {
  const type = (await field.getAttribute("type")) ?? "text";
  const { keys, value } = answerOf(type);
  await field.focus();
  if (type !== "date" && type !== "time")
    await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(keys);
  await page.waitForTimeout(SETTLED);
  const stands = await field.inputValue();
  return stands === value ? null : `${keys} -> "${stands}"`;
};

const findPerson = async (page: Page): Promise<string | null> => {
  await dialog(page)
    .getByRole("combobox", { name: /Personel/ })
    .first()
    .click();
  await page.keyboard.type("fatma");
  await page.waitForTimeout(SETTLED);
  const stands = await page.locator("input:focus").inputValue();
  await page.keyboard.press("Escape");
  return stands === "fatma" ? null : `fatma -> "${stands}"`;
};

/** Vazgeç, and the question that follows it when something was typed. */
const giveUp = async (page: Page, title: Locator): Promise<void> => {
  await button(dialog(page), "Vazgeç").first().click();
  await page
    .getByTestId("ui-form-discard-confirm")
    .click({ timeout: 3_000 })
    .catch(() => undefined);
  await title.waitFor({ state: "hidden" });
};

/** The program on its sample, as slow as the computer. */
const launchOn = async ({
  drawsLate,
  slowdown,
}: Computer): ReturnType<typeof launchHost> => {
  const host = await launchHost();
  const { app, page } = host;
  page.setDefaultTimeout(15_000);
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  const devtools = await app.context().newCDPSession(page);
  await devtools.send("Emulation.setCPUThrottlingRate", { rate: slowdown });
  if (drawsLate > 0) {
    await page.addInitScript(LATE_DRAWING(drawsLate));
    await page.reload();
    await page
      .getByRole("link", { name: "Personel", exact: true })
      .first()
      .waitFor();
  }
  return host;
};

for (const computer of COMPUTERS)
  test(`what is typed as a dialog opens is kept: ${computer.name}`, async () => {
    test.setTimeout(900_000);
    const { app, page } = await launchOn(computer);

    const lost: string[] = [];
    for (const { name, go, open, hasPeople } of CASES)
      await test.step(name, async () => {
        await go(page);
        let count = 1;
        for (let index = 0; index < count; index += 1) {
          await open(page);
          const fields = dialog(page)
            .locator(TYPED_IN)
            .filter({ visible: true });
          const form = dialog(page)
            .locator("form")
            .filter({ visible: true })
            .first();
          await form.waitFor();
          count = await fields.count();
          if (index < count) {
            const wrong = await typeIn(page, fields.nth(index));
            if (wrong !== null)
              lost.push(`${name}, field ${String(index + 1)}: ${wrong}`);
          }
          await giveUp(page, form);
        }
        if (hasPeople === true) {
          await open(page);
          const form = dialog(page)
            .locator("form")
            .filter({ visible: true })
            .first();
          await form.waitFor();
          const wrong = await findPerson(page);
          if (wrong !== null) lost.push(`${name}, people: ${wrong}`);
          await giveUp(page, form);
        }
        // A drawer the dialog stood on goes with the page.
        await page.reload();
        await page
          .getByRole("link", { name: "Personel", exact: true })
          .first()
          .waitFor();
      });
    expect(lost).toEqual([]);
    await app.close();
  });

/** The two windows that ask a first and a last day. */
const SPANS = [
  {
    name: "Tek gün değişikliği",
    go: at("Çalışma düzeni", "Tek gün"),
    open: press("Değişiklik yaz"),
  },
  { name: "İzin yaz", go: at("İzinler", "Tümü"), open: press("İzin yaz") },
];

for (const computer of COMPUTERS)
  test(`the last day follows the first one typed: ${computer.name}`, async () => {
    test.setTimeout(300_000);
    const { app, page } = await launchOn(computer);
    for (const { go, name, open } of SPANS)
      await test.step(name, async () => {
        await go(page);
        await open(page);
        const fields = dialog(page)
          .locator("input[type=date]")
          .filter({ visible: true });
        const first = fields.nth(0);
        const last = fields.nth(1);
        /** Types a day with real keys and goes on to another field. */
        const type = async (field: Locator, keys: string): Promise<void> => {
          await field.focus();
          await page.keyboard.type(keys);
          await (field === first ? last : first).focus();
        };
        const are = async (from: string, to: string): Promise<void> => {
          await expect(first).toHaveValue(from);
          await expect(last).toHaveValue(to);
        };
        // From one day, whatever today is.
        await type(first, "02012027");
        await are("2027-01-02", "2027-01-02");
        await type(first, "15102026");
        await are("2026-10-15", "2026-10-15");
        await type(first, "02012027");
        await type(first, "28122026");
        await are("2026-12-28", "2026-12-28");
        await type(first, "20032027");
        await are("2027-03-20", "2027-03-20");
        // Several days are somebody's choice: only a first day past the last moves it.
        await type(first, "01012027");
        await type(last, "05012027");
        await type(first, "03012027");
        await are("2027-01-03", "2027-01-05");
        await type(first, "08012027");
        await are("2027-01-08", "2027-01-08");
        await giveUp(page, dialog(page).locator("form").first());
      });
    await app.close();
  });
