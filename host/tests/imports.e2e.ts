// Every file the program takes, as a CSV and as an Excel file, through the built host to its end:
// the row stands in its list, and "Geri al" takes it out again.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { writeXlsx } from "@handijitcom/data/sheet";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import {
  answerDialogs,
  button,
  menu,
  openPunchFile,
  row,
  openRow,
  settings,
  tab,
} from "./drive";
import { launchHost, passFirstStart } from "./launch";

/** A cell; a day as `[year, month, day]`, typed as text in the CSV and as a date in Excel. */
type Cell = string | number | readonly [number, number, number];

const desk = mkdtempSync(join(tmpdir(), "desk-"));
const pad = (value: number): string => String(value).padStart(2, "0");

const csv = (name: string, rows: readonly (readonly Cell[])[]): string => {
  const path = join(desk, `${name}.csv`);
  const lines = rows.map((cells) =>
    cells
      .map((cell) =>
        Array.isArray(cell)
          ? `${pad(cell[2] as number)}.${pad(cell[1] as number)}.${String(cell[0])}`
          : String(cell)
      )
      .join(";")
  );
  writeFileSync(path, `\uFEFF${lines.join("\r\n")}\r\n`);
  return path;
};

const xlsx = (
  name: string,
  [headers = [], ...rows]: readonly (readonly Cell[])[]
): string => {
  const path = join(desk, `${name}.xlsx`);
  writeFileSync(
    path,
    writeXlsx([
      {
        name: "Sayfa1",
        columns: headers.map((header, index) => ({
          header: String(header),
          ...(Array.isArray(rows[0]?.[index]) ? { kind: "date" as const } : {}),
        })),
        rows: rows.map((cells) =>
          cells.map((cell) =>
            typeof cell === "object"
              ? new Date(Date.UTC(cell[0], cell[1] - 1, cell[2]))
              : cell
          )
        ),
      },
    ])
  );
  return path;
};

type Kind = {
  /** The record as the import page names it. */
  readonly label: string;
  readonly rows: readonly (readonly Cell[])[];
  /** Opens where it is seen. */
  readonly open: (page: Page) => Promise<void>;
  /** The row that is there after the import and is not after "Geri al". */
  readonly seen: RegExp;
};

const KINDS: readonly Kind[] = [
  {
    label: "Personel",
    rows: [
      ["Ad soyad", "Sicil no", "İşe giriş", "Kart no"],
      ["Ömer Çağlar", "901", [2024, 3, 4], "55001"],
    ],
    open: (page) => menu(page, "Personel"),
    seen: /901.*Ömer Çağlar.*Kart/,
  },
  {
    label: "Kart ve QR",
    rows: [
      ["Personel", "Kart no"],
      ["Çağla Taş", "55002"],
    ],
    open: async (page) => {
      await menu(page, "Personel");
      await openRow(page, /Çağla Taş/);
      await tab(page, "Kart ve QR");
    },
    seen: /55002/,
  },
  {
    label: "İzinler",
    rows: [
      ["Personel", "İzin türü", "Başlangıç", "Bitiş"],
      ["Nalan Kara", "Yıllık izin", [2027, 2, 1], [2027, 2, 3]],
    ],
    open: async (page) => {
      await menu(page, "İzinler");
      await tab(page, "Tümü");
    },
    seen: /Nalan Kara.*01\.02\.2027/,
  },
  {
    label: "İzin hakları",
    rows: [
      ["Personel", "Hak günü", "Gün"],
      ["Nalan Kara", [2026, 1, 5], 11],
    ],
    open: async (page) => {
      await menu(page, "Personel");
      await openRow(page, /Nalan Kara/);
      await tab(page, "İzinler");
    },
    seen: /05\.01\.2026.*11/,
  },
];

test("every kind of list comes from a CSV and an Excel file", async () => {
  test.setTimeout(240_000);
  const { app, page } = await launchHost();
  page.setDefaultTimeout(10_000);
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });

  for (const { label, open, rows, seen } of KINDS)
    for (const write of [csv, xlsx])
      await test.step(`${label}, ${write === csv ? "CSV" : "Excel"}`, async () => {
        const path = write("liste", rows);
        await answerDialogs(app, { open: path, save: path });
        await settings(page, "İçe ve dışa aktarma");
        await button(page, "İçe aktarmayı başlat").click();
        await page
          .getByRole("main")
          .getByText(label, { exact: true })
          .filter({ visible: true })
          .first()
          .click();
        await button(page, "Dosya seç").click();
        await expect(page.getByText(/· 1 satır/)).toBeVisible();
        await button(page, "İleri").click();
        await button(page, "İleri").click();
        await expect(page.getByText(/1 yeni kayıt eklenecek/)).toBeVisible();
        await button(page, "İçe aktar").click();
        const notice = page
          .getByRole("region", { name: "Bildirimler" })
          .getByRole("status")
          .filter({ hasText: "İçe aktarıldı: 1 yeni" });
        await expect(notice).toBeVisible();
        await open(page);
        await expect(row(page, seen)).toBeVisible();
        await button(notice, "Geri al").click();
        await expect(
          page.getByText("İçe aktarma geri alındı: 1 kayıt")
        ).toBeVisible();
        await menu(page, "Bugün");
        await open(page);
        await expect(page.getByRole("row").first()).toBeVisible();
        await expect(row(page, seen)).toHaveCount(0);
        for (const close of await page
          .getByRole("region", { name: "Bildirimler" })
          .getByRole("button", { name: /kapat/i })
          .all())
          await close.click({ timeout: 2_000 }).catch(() => undefined);
      });

  for (const write of [csv, xlsx])
    await test.step(`a terminal's readings, ${write === csv ? "CSV" : "Excel"}`, async () => {
      const path = write("okumalar", [
        ["Kart No", "Tarih", "Saat"],
        ["66001", [2026, 12, 1], "08:03"],
        ["66001", [2026, 12, 1], "17:02"],
      ]);
      await answerDialogs(app, { open: path, save: path });
      await openPunchFile(page);
      await button(page, "İleri").click();
      await button(page, "Okumaları kaydet").click();
      await expect(
        page.getByText("2 okuma alındı.", { exact: false })
      ).toBeVisible();
      await expect(row(page, /66001/)).toContainText("2");
      await button(
        page.getByRole("region", { name: "Bildirimler" }),
        "Geri al"
      ).click();
      await expect(page.getByText("2 okuma geri alındı.")).toBeVisible();
      await expect(row(page, /66001/)).toHaveCount(0);
    });
  await app.close();
});
