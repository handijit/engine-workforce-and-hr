// Ayarlar › Belge seçenekleri: what the company switches on its papers, and what it never reaches.
import { expect, it } from "vitest";

import { createOffice, line } from "../support/office";
import type { Row } from "../support/office";

type Answer = {
  readonly choices: Readonly<Record<string, unknown>>;
  readonly offered: readonly string[];
};
const WITHOUT_SIGNS = /class="[^"]*hd-without-signs/u;
const PRINTED_PHONE = /0\s?\(?224\)?/u;
const ALL_OFF = { phone: false, signs: false, note: "Teşekkürler" };

const createPapers = () => {
  const office = createOffice("2026-03-31");
  const company = office.call<Row>("core.company.get");
  office.call("core.company.save", {
    version: company.version,
    name: "Demir Ticaret",
    address: "Sanayi Cad. 5, Bursa",
    phone: "+902241112233",
  });
  const person = office.person("Ayşe Kaya", { hired_on: "2026-03-30" });
  office.take(office.terminal(), [
    ...line(person["card_code"], "2026-03-30", "08:00", "17:00"),
    ...line(person["card_code"], "2026-03-31", "08:00", "17:00"),
  ]);
  return {
    ...office,
    person,
    choose: (choices: object): Answer =>
      office.call<Answer>("core.document.choices.save", choices),
    print: (output: string, record: string, params = {}): string =>
      office.call<{ html: string }>("outputs.render", {
        output,
        record,
        params,
      }).html,
  };
};

it("offers what its papers have: no VAT and no photo", () => {
  const { offered } = createPapers().call<Answer>("core.document.choices");
  expect(offered).toEqual(["logo", "phone", "signs", "note"]);
});

it("leaves the boxes out of the sheet, never of what is printed to be signed", () => {
  const office = createPapers();
  office.choose(ALL_OFF);
  const sheet = office.print("timesheet", "2026-03");
  expect(sheet).toMatch(WITHOUT_SIGNS);
  expect(sheet).not.toMatch(PRINTED_PHONE);
  expect(sheet).toContain("Teşekkürler");
  expect(
    office.print("staff-month", office.person.id, { period: "2026-03" })
  ).not.toMatch(WITHOUT_SIGNS);
  // The law's text: who answers for the data can be reached, and nothing is added under it.
  const notice = office.print("privacy-notice", office.person.id);
  expect(notice).not.toMatch(WITHOUT_SIGNS);
  expect(notice).toMatch(PRINTED_PHONE);
  expect(notice).not.toContain("Teşekkürler");
});

it("leaves the sheet approved and the report written before the choice as they were", () => {
  const office = createPapers();
  office.at("2026-05-02");
  office.call("timesheet.calculate", { period: "2026-03" });
  office.call("timesheet.approve", { period: "2026-03" });
  office.at("2028-05-02");
  const { reports } = office.call<{ reports: { id: string }[] }>(
    "consent.retention.purge",
    { periods: ["2026-03"] }
  );
  // Neither was printed yet.
  office.choose(ALL_OFF);
  for (const html of [
    office.print("timesheet", "2026-03"),
    office.print("purge-report", reports[0]?.id as string),
  ]) {
    expect(html).toMatch(PRINTED_PHONE);
    expect(html).not.toContain("Teşekkürler");
    expect(html).not.toMatch(WITHOUT_SIGNS);
  }
});

it("takes a choice back with Geri al", () => {
  const office = createPapers();
  expect(office.choose({ signs: false }).choices).toMatchObject({
    signs: false,
  });
  expect(office.undo()).toBe("Belge seçenekleri değişti");
  expect(office.call<Answer>("core.document.choices").choices).toMatchObject({
    signs: true,
  });
});

it("keeps a sheet as it is approved, one never kept only when it is handed out", () => {
  const office = createPapers();
  const { raw } = office.engine.db;
  const items = [{ output: "timesheet", record: "2026-03" }];
  const keptCount = () =>
    raw.prepare("SELECT count(*) AS n FROM doctemplate_print").get()?.["n"];
  // An open month is never kept, printed or not.
  office.call("outputs.keep", { items });
  office.print("timesheet", "2026-03");
  expect(keptCount()).toBe(0);
  office.at("2026-05-02");
  office.call("timesheet.calculate", { period: "2026-03" });
  office.call("timesheet.approve", { period: "2026-03" });
  expect(keptCount()).toBe(1);
  // As 1.0.5 and before left an approved sheet nobody printed.
  raw.exec("DELETE FROM doctemplate_print");
  office.choose({ note: "Birinci not" });
  expect(office.print("timesheet", "2026-03")).toContain("Birinci not");
  office.call("outputs.merge", { items });
  expect(keptCount()).toBe(0);
  office.choose({ note: "İkinci not" });
  expect(office.print("timesheet", "2026-03")).toContain("İkinci not");
  office.call("outputs.keep", { items });
  office.choose({ note: "Üçüncü not" });
  expect(office.print("timesheet", "2026-03")).toContain("İkinci not");
  expect(keptCount()).toBe(1);
});
