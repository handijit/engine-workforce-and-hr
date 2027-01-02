// The design standard's acceptance gates (TASARIM section 12) on the built host, with
// @handijitcom/qa: every screen, tab and dialog in both themes and the size set. The report goes
// to host/qa-report. The engine adds its screens, dialogs and tasks (program-docs ux/) here.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  assertQaPassed,
  DEFAULT_TERMS,
  defineQa,
  electronHooks,
  engineOf,
  keepScreenList,
  runQa,
} from "@handijitcom/qa";
import type { QaDefinition, QaPage, TaskSpec } from "@handijitcom/qa";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { shiftDay } from "../../lib/shared/rules/clock";
import { PROGRAM } from "../program";
import { pressedOf } from "./buttons";
import {
  ONE_READING,
  answerDialogs,
  button,
  choose,
  closeDrawer,
  dialog as box,
  field,
  menu,
  openLink,
  openRow,
  settings,
  tab,
} from "./drive";
import { launchHost, launchReadOnlyHost, passFirstStart } from "./launch";

/** The engine's own folder, and the folder of the runs' reports. */
const ROOT = join(import.meta.dirname, "../..");
const REPORTS = join(import.meta.dirname, "../qa-report");
const ENGINE = engineOf(ROOT);

/** qa hands its structural page; the program's page is Playwright's. */
const asPage = (page: QaPage): Page => page as unknown as Page;

const click = (page: Page | Locator, name: string | RegExp): Promise<void> =>
  button(page, name).first().click();
const dialog = (name: string, press: string | RegExp = name) => ({
  name,
  open: (page: QaPage) => click(asPage(page), press),
});
/** A dialog or a drawer a list's row opens. */
const byRow = (name: string, text: RegExp) => ({
  name,
  open: (page: QaPage) => openRow(asPage(page), text),
});
/** A dialog under the record's "Diğer işlemler". */
const more = (name: string) => ({
  name,
  open: async (page: QaPage): Promise<void> => {
    await click(asPage(page), "Diğer işlemler");
    await asPage(page).getByRole("menuitem", { name, exact: true }).click();
  },
});
const opening =
  (item: string, listTab: string, text?: RegExp) =>
  async (page: QaPage): Promise<void> => {
    await menu(asPage(page), item);
    await tab(asPage(page), listTab);
    if (text !== undefined) await openRow(asPage(page), text);
  };

/**
 * Every screen of the engine; the read-only turn opens no dialog, its ways in are greyed. A menu
 * item comes back on the tab it was left on: a page with tabs is opened on one by name.
 */
const routes = ({ hasDialogs }: { readonly hasDialogs: boolean }) =>
  [
    { name: "Bugün", open: { menu: "Bugün" } },
    {
      name: "Giriş çıkış",
      open: opening("Giriş çıkış", "Geç kalan"),
      tabs: [
        "Geç kalan",
        "Erken çıkan",
        "Gelmeyen",
        "İçeride",
        "Tümü",
        "Alınan dosyalar",
      ],
      // Everybody is on "Tümü", on a holiday too.
      dialogs: [
        {
          name: "Gün",
          open: async (page: QaPage) => {
            await tab(asPage(page), "Tümü");
            await openRow(asPage(page), /Ayşe Demir/);
          },
        },
      ],
    },
    {
      name: "Alınan dosyalar",
      open: opening("Giriş çıkış", "Alınan dosyalar"),
      dialogs: [dialog("Geri al", /geri al$/)],
    },
    {
      name: "Düzeltmeler",
      open: opening("Düzeltmeler", "Tümü"),
      tabs: ["Tek okuma", "Vardiya dışı", "Tanınmayan kart", "Tümü"],
      dialogs: [
        byRow("Düzeltilecek gün", ONE_READING),
        byRow("Kartı personele bağla", /40777/),
        ...["Çıkış ekle", "Olduğu gibi kabul et"].map((name) => ({
          name,
          open: async (page: QaPage) => {
            await openRow(asPage(page), ONE_READING);
            await click(asPage(page), name);
          },
        })),
      ],
    },
    {
      name: "Personel",
      open: opening("Personel", "Çalışanlar"),
      tabs: ["Çalışanlar", "Ayrılanlar", "Tümü", "Departmanlar", "KVKK"],
      dialogs: [dialog("Yeni personel")],
    },
    {
      name: "Departmanlar",
      open: opening("Personel", "Departmanlar"),
      dialogs: [dialog("Yeni departman")],
    },
    {
      name: "KVKK",
      open: opening("Personel", "KVKK"),
      dialogs: [dialog("Hepsine ver")],
    },
    {
      name: "Personel sayfası",
      open: opening("Personel", "Tümü", /Ayşe Demir/),
      tabs: [
        "Özet",
        "Aylık takvim",
        "Okumalar",
        "İzinler",
        "Kart ve QR",
        "KVKK",
      ],
      dialogs: [
        dialog("İzin yaz"),
        more("Bilgileri düzenle"),
        more("Çalışma koşullarını düzenle"),
        more("Çalışma düzeni ver"),
        more("İşten çıkış"),
        more("Sil"),
      ],
    },
    {
      name: "Personel: Kart ve QR",
      open: async (page: QaPage) => {
        await opening("Personel", "Tümü", /Ayşe Demir/)(page);
        await tab(asPage(page), "Kart ve QR");
      },
      dialogs: [dialog("Yenile")],
    },
    {
      name: "Çalışma düzeni",
      open: opening("Çalışma düzeni", "Düzenler"),
      tabs: [
        "Düzenler",
        "Kim hangi düzende",
        "Tek gün değişiklikleri",
        "Tatiller",
        "Vardiya türleri",
      ],
    },
    {
      name: "Kim hangi düzende",
      open: opening("Çalışma düzeni", "Kim hangi düzende"),
      dialogs: [dialog("Çalışma düzeni ver", "Düzen ver")],
    },
    {
      name: "Tek gün değişiklikleri",
      open: opening("Çalışma düzeni", "Tek gün"),
      dialogs: [dialog("Değişiklik yaz")],
    },
    {
      name: "Tatiller",
      open: opening("Çalışma düzeni", "Tatiller"),
      dialogs: [dialog("Resmî tatilleri ekle"), dialog("Yeni tatil")],
    },
    {
      name: "Vardiya türleri",
      open: opening("Çalışma düzeni", "Vardiya türleri"),
      dialogs: [dialog("Yeni vardiya türü")],
    },
    { name: "Düzen", open: opening("Çalışma düzeni", "Düzenler", /Hafta içi/) },
    {
      name: "İzinler",
      open: opening("İzinler", "Tümü"),
      tabs: ["Bu ay", "Gelecek", "Bakiyeler", "Tümü", "İzin türleri"],
      dialogs: [dialog("İzin yaz"), byRow("İzin", /Canan Kaya/)],
    },
    {
      name: "İzin türleri",
      open: opening("İzinler", "İzin türleri"),
      dialogs: [dialog("Yeni izin türü")],
    },
    {
      name: "Puantaj",
      open: opening("Puantaj", "Aylık cetvel"),
      tabs: ["Aylık cetvel", "Kurallar"],
    },
    { name: "Raporlar", open: { menu: "Raporlar" } },
    ...[
      "Günlük giriş çıkış",
      "Geç kalanlar",
      "Devamsızlık",
      "Fazla çalışma",
      "İzin bakiyesi",
      "İzin kullanımı",
      "Puantaj özeti",
      "Okuyucu durumu",
      "Elle düzeltmeler",
    ].map((name) => ({
      name: `Rapor: ${name}`,
      open: async (page: QaPage) => {
        await menu(asPage(page), "Raporlar");
        await click(asPage(page), new RegExp(`^${name}`));
      },
    })),
    ...(hasDialogs
      ? [
          {
            name: "Okumaları al",
            open: async (page: QaPage) => {
              await menu(asPage(page), "Giriş çıkış");
              await click(asPage(page), "Okumaları al");
            },
          },
          {
            name: "Giriş ekranı",
            open: async (page: QaPage) => {
              await menu(asPage(page), "Bugün");
              await click(asPage(page), "Giriş ekranı (F9)");
            },
          },
        ]
      : []),
    ...[
      ["Firma"],
      ["Belge seçenekleri"],
      ["Görünüm"],
      ["Cihazlar", "Yeni okuyucu"],
      ["İçe ve dışa aktarma"],
      ["Örnek veri"],
      ["Yedekleme"],
      ["Lisans"],
    ].map(([name = "", ...dialogs]) => ({
      name: `Ayarlar: ${name}`,
      open: (page: QaPage) => settings(asPage(page), name),
      dialogs: dialogs.map((each) => dialog(each)),
    })),
  ].map((route) => (hasDialogs ? route : { ...route, dialogs: [] }));

const today = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);

/** The main tasks (program-docs ux/workforce-and-hr.md section 3) with their clicks. */
const TASKS: readonly TaskSpec[] = [
  {
    name: "G1 Terminalin dosyasını al",
    start: "Bugün",
    budget: { clicks: 5 },
    run: async (page) => {
      await click(asPage(page), "Okumaları al");
      await click(asPage(page), "Dosya seç");
      await button(asPage(page), "Başka dosya seç").waitFor();
      await click(asPage(page), "İleri");
      await click(asPage(page), "Okumaları kaydet");
      await asPage(page)
        .getByText(/2 okuma alındı/)
        .waitFor();
    },
  },
  {
    name: "G2 Kim gelmedi, kim geç kaldı",
    start: "Bugün",
    budget: { clicks: 2 },
    run: async (page) => {
      await asPage(page).getByText("Listeyi gör").nth(1).click();
      await tab(asPage(page), "Geç kalan");
    },
    end: { text: /Giriş çıkış/ },
  },
  {
    name: "G3 Unutulan çıkışı ekle",
    // Taking a file with an unknown card (G1) leaves the page on that card's tab.
    start: async (page) => {
      await menu(asPage(page), "Düzeltmeler");
      await tab(asPage(page), "Tümü");
      await menu(asPage(page), "Bugün");
    },
    budget: { clicks: 4, keys: 60 },
    run: async (page) => {
      const own = asPage(page);
      await menu(own, "Düzeltmeler");
      await openRow(own, ONE_READING);
      await click(own, "Çıkış ekle");
      await field(box(own), "Saat").fill("17:00");
      await click(box(own), "Kaydet");
      await own.getByText("Okuma eklendi.").waitFor();
    },
  },
  {
    name: "G4 Yeni personel, kartı ve düzeni",
    start: "Bugün",
    budget: { clicks: 8, keys: 60 },
    run: async (page) => {
      const own = asPage(page);
      await menu(own, "Personel");
      await click(own, "Yeni personel");
      await field(box(own), "Ad soyad").fill("Selin Uçar");
      await choose(box(own), "Departman", /Üretim/);
      await field(box(own), "Kart no").fill("90210");
      await choose(box(own), "Çalışma düzeni", /Hafta içi/);
      await click(box(own), "Kaydet");
      await own.getByRole("heading", { name: "Selin Uçar" }).first().waitFor();
    },
  },
  {
    name: "G5 Yıllık izin yaz, bakiyeyi gör",
    start: "Bugün",
    budget: { clicks: 5, keys: 40 },
    run: async (page) => {
      const own = asPage(page);
      await menu(own, "İzinler");
      await click(own, "İzin yaz");
      await box(own)
        .getByRole("combobox", { name: /Personel/ })
        .click();
      await own.getByRole("option", { name: /Berk Yılmaz/ }).click();
      await field(box(own), "Bitiş").fill(shiftDay(today, 6));
      await own.getByText(/Kalan yıllık izin/).waitFor();
      await click(box(own), "Kaydet");
      await own.getByText("İzin kaydedildi.").waitFor();
    },
  },
  {
    name: "G6 Ay sonu puantajı",
    // Every waiting day is accepted first: a month with one of them is not approved.
    start: async (page) => {
      const own = asPage(page);
      await menu(own, "Düzeltmeler");
      await tab(own, "Tek okuma");
      const waiting = own.getByRole("row", { name: /Tek okuma/ });
      await waiting.first().waitFor();
      for (let left = await waiting.count(); left > 0; left -= 1) {
        await openLink(waiting.first());
        await click(own, "Olduğu gibi kabul et");
        await box(own).getByRole("combobox", { name: "Eksik çıkış" }).click();
        await own.getByRole("option", { name: /^Saatsiz kalsın/ }).click();
        await box(own).getByLabel("Saati bilinmiyor").check();
        await click(box(own), "Kabul et");
        await own
          .getByText("Gün olduğu gibi kabul edildi.")
          .filter({ visible: true })
          .first()
          .waitFor();
        await closeDrawer(own);
        await expect(waiting).toHaveCount(left - 1);
      }
      await menu(own, "Bugün");
    },
    budget: { clicks: 5 },
    run: async (page) => {
      const own = asPage(page);
      await menu(own, "Puantaj");
      await click(own, "Onayla");
      await click(own, "Excel'e aktar");
      await own
        .getByText(/kaydedildi/i)
        .filter({ visible: true })
        .first()
        .waitFor();
    },
  },
  {
    name: "G7 QR kartı bas, giriş ekranını aç",
    start: "Bugün",
    budget: { clicks: 4, keys: 1 },
    run: async (page) => {
      const own = asPage(page);
      await menu(own, "Personel");
      await openRow(own, /Zehra Bulut/);
      await click(own, "QR kartı yazdır");
      await button(box(own), "Kapat").first().click();
      await own.keyboard.press("F9");
      await own.getByTestId("entry-screen").filter({ visible: true }).waitFor();
    },
  },
  {
    name: "G8 Aydınlatma metnini bas ve kaydet",
    start: "Bugün",
    budget: { clicks: 4 },
    run: async (page) => {
      const own = asPage(page);
      await menu(own, "Personel");
      await openRow(own, /Çağla Taş/);
      await click(own, "Aydınlatma ver");
      await click(box(own), "Yazdır ve kaydet");
      await own.getByText("Aydınlatma kaydı yazıldı.").waitFor();
    },
  },
];

/**
 * The standard's forbidden words without "kart": there it is a catalogue record's inner name, here
 * it is the plastic card a person carries (program-docs ux/workforce-and-hr.md section 4).
 */
const TERMS = DEFAULT_TERMS.filter(
  ({ pattern }) => !new RegExp(pattern).test("kart")
);

/** Where a figure of the bar lands: on its list, whatever it reads that day. */
const FIGURES: readonly (readonly [RegExp, string])[] = [
  [/^Gelen [\d•−-]/u, "Giriş çıkış"],
  [/^Gelmeyen [\d•−-]/u, "Giriş çıkış"],
  [/^Geç kalan [\d•−-]/u, "Giriş çıkış"],
  [/^İzinli [\d•−-]/u, "Giriş çıkış"],
];
/**
 * Where the home page's boxes lead: a box is a count and its list is a filter of "Giriş çıkış", so
 * the label does not name the screen. The counts follow the weekday the sample is made on.
 */
const NAMED = Object.fromEntries([
  // What may wait on Bugün, by the hour and the season the test runs at.
  ["Ana kapı: kayıt gelmiyor", "Ayarlar"],
  ["Giriş ekranı: kayıt gelmiyor", "Ayarlar"],
  [
    `${String(new Date().getFullYear() + 1)} resmî tatilleri eklenmedi`,
    "Çalışma düzeni",
  ],
  ...Array.from({ length: 40 }, (_, count) => String(count)).flatMap(
    (count) => [
      [`Gelen ${count} Listeyi gör →`, "Giriş çıkış"],
      [`İzinli ${count} Listeyi gör →`, "Giriş çıkış"],
      [`${count} gün düzeltme bekliyor`, "Düzeltmeler"],
    ]
  ),
]);

const HELP = {
  open: (page: QaPage): Promise<void> =>
    asPage(page)
      .getByText("Yardım", { exact: true })
      .filter({ visible: true })
      .first()
      .click(),
};
const TARGETS = new Proxy<Record<string, string>>(NAMED, {
  get: (named, label) =>
    named[String(label)] ??
    FIGURES.find(([begins]) => begins.test(String(label)))?.[1],
});

const run = async (
  name: string,
  {
    checks,
    isReadOnly = false,
    ...definition
  }: Omit<QaDefinition, "app"> & {
    readonly checks: readonly ("tour" | "buttons" | "tasks" | "tours")[];
    readonly isReadOnly?: boolean;
  }
): Promise<void> => {
  test.setTimeout(60 * 60_000);
  const company = "Demir Ticaret";
  const { app, page } = await (isReadOnly
    ? launchReadOnlyHost(company)
    : launchHost());
  if (!isReadOnly) await passFirstStart(page, { company, isSample: true });
  const desk = mkdtempSync(join(tmpdir(), "qa-desk-"));
  const file = join(desk, "terminal.csv");
  writeFileSync(
    file,
    `Kart no;Tarih;Saat\r\n90001;${today};07:00\r\n90001;${today};07:30\r\n`
  );
  await answerDialogs(app, { open: file, save: join(desk, "kayit.xlsx") });
  const report = await runQa(
    page,
    defineQa({
      app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
      // What the read-only program shows is not all a screen has: its report counts for no list.
      ...(isReadOnly ? {} : { engine: ENGINE }),
      terms: TERMS,
      targets: TARGETS,
      ...definition,
    }),
    {
      out: join(REPORTS, name),
      checks: [...checks],
    }
  );
  await app.close();
  assertQaPassed(report);
};

test("QA gates", () =>
  run("screens", { routes: routes({ hasDialogs: true }), checks: ["tour"] }));

test("QA tasks and guided tours", () =>
  run("tasks", {
    routes: [{ name: "Bugün", open: { menu: "Bugün" } }],
    viewports: [{ width: 1280, height: 800 }],
    themes: ["light"],
    tasks: [...TASKS],
    tours: HELP,
    checks: ["tours", "tasks"],
  }));

test("QA gates of the read-only program", () =>
  run("read-only", {
    isReadOnly: true,
    routes: routes({ hasDialogs: false }),
    // Its buttons are the shell test's: which are greyed, which stay open.
    checks: ["tour"],
  }));

// Every button of every screen, a few screens at a time: pressing them changes the data, so each
// group starts on a sample of its own. What a button does depends on neither theme nor size.
const ALL = routes({ hasDialogs: true });
for (const { buttons, id, routes: group } of pressedOf(ALL)) {
  test(`QA buttons: ${group.map(({ name }) => name).join(", ")}`, () =>
    run(`buttons-${id}`, {
      routes: group,
      buttons,
      viewports: [{ width: 1280, height: 800 }],
      themes: ["light"],
      checks: ["buttons"],
    }));
}

// Last: what passed above, for the programs of this engine to leave out of their own runs.
test("QA screen list", () => {
  keepScreenList({
    reports: REPORTS,
    engine: ENGINE,
    program: PROGRAM,
    file: join(ROOT, "qa-screens.json"),
  });
});
