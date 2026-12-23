// Choosing people over two searches: the box over the column is about the people listed, and
// whoever was chosen before stays chosen.
import { expect, test } from "@playwright/test";

import { button, menu, tab } from "./drive";
import { launchHost, passFirstStart } from "./launch";

test("choosing all of a search keeps who was chosen in another", async () => {
  const { app, page } = await launchHost();
  page.setDefaultTimeout(8_000);
  await passFirstStart(page, { company: "Demir Ticaret", isSample: true });
  await menu(page, "Çalışma düzeni");
  await tab(page, "Kim hangi düzende");
  const rows = page.locator("tbody tr");
  const search = page.getByRole("searchbox", { name: /Ad, sicil no/ });
  const all = page
    .getByRole("columnheader")
    .getByRole("checkbox", { name: /hepsini seç/i });
  const find = async (word: string, name: string): Promise<void> => {
    await search.fill(word);
    await expect(rows.filter({ hasNotText: name })).toHaveCount(0);
    await expect(rows).not.toHaveCount(0);
  };
  const give = (count: number) =>
    button(page, `${String(count)} personele düzen ver`);

  await expect(rows).not.toHaveCount(0);
  const everyone = await rows.count();

  await find("aksoy", "Aksoy");
  const first = await rows.count();
  await all.check();
  await expect(give(first)).toBeVisible();

  await find("kaya", "Kaya");
  const second = await rows.count();
  // The chosen are of the other search: nobody listed here is one of them.
  await expect(all).not.toBeChecked();
  expect(await all.evaluate((box: HTMLInputElement) => box.indeterminate)).toBe(
    false
  );
  await expect(
    page.getByText(
      `${String(first)} personel seçili, ${String(first)} tanesi şu an listede görünmüyor.`
    )
  ).toBeVisible();
  await all.check();
  await expect(give(first + second)).toBeVisible();
  await all.uncheck();
  await expect(give(first)).toBeVisible();
  await all.check();

  await search.fill("");
  await expect(rows).toHaveCount(everyone);
  expect(await all.evaluate((box: HTMLInputElement) => box.indeterminate)).toBe(
    true
  );
  await expect(page.locator("tbody input:checked")).toHaveCount(first + second);
  await expect(
    page.getByText(`${String(first + second)} personel seçili.`)
  ).toBeVisible();
  await app.close();
});
