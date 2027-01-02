// The last day follows the first one typed, from the range its field was entered with and not from what
// the days on the way were. Each day is typed part by part, as the browser tells it.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { createOffice } from "../support/office";
import type { Office, Row } from "../support/office";
import { openProgram } from "../support/screen";

type Days = readonly [first: string, last: string];
type Dialog = {
  readonly name: string;
  readonly menu: string;
  readonly tab: RegExp | null;
  readonly open: string;
  readonly first: string;
  readonly last: string;
  /** What else the window asks before it is saved. */
  readonly fill: () => Promise<void>;
  /** The days that were saved. */
  readonly saved: (office: Office) => Days[];
};

const box = (): HTMLElement =>
  screen.getAllByRole("dialog").at(-1) as HTMLElement;
const choose = async (field: RegExp, option: string): Promise<void> => {
  fireEvent.click(within(box()).getByRole("combobox", { name: field }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const daysOf = (office: Office, entity: string): Days[] =>
  office
    .rows(entity)
    .map((row: Row) => [String(row["starts_on"]), String(row["ends_on"])]);

const DIALOGS: readonly Dialog[] = [
  {
    name: "Tek gün değişikliği",
    menu: "Çalışma düzeni",
    tab: /^Tek gün/,
    open: "Değişiklik yaz",
    first: "İlk gün",
    last: "Son gün",
    fill: () => choose(/^Vardiya/, "Tatil"),
    saved: (office) => {
      const days = office
        .rows("shifts.day-override")
        .map((row) => String(row["day"]))
        .sort();
      return days.length === 0
        ? []
        : [[days[0] as string, days.at(-1) as string]];
    },
  },
  {
    name: "İzin yaz",
    menu: "İzinler",
    tab: null,
    open: "İzin yaz",
    first: "Başlangıç",
    last: "Bitiş",
    fill: () => Promise.resolve(),
    saved: (office) => daysOf(office, "leave.leave"),
  },
];

/** What a date field says as the day is typed over another: its day, its month, then the year's digits. */
const typed = (from: string, to: string): string[] => {
  const [year = "", month = ""] = from.split("-");
  const [toYear = "", toMonth = "", toDay = ""] = to.split("-");
  return [
    `${year}-${month}-${toDay}`,
    `${year}-${toMonth}-${toDay}`,
    ...[1, 2, 3, 4].map(
      (count) =>
        `${toYear.slice(0, count).padStart(4, "0")}-${toMonth}-${toDay}`
    ),
  ];
};

describe.each(DIALOGS)("$name", (dialog) => {
  const field = (name: string): HTMLInputElement =>
    within(box()).getByLabelText<HTMLInputElement>(new RegExp(`^${name}`, "u"));
  const days = (): Days => [
    field(dialog.first).value,
    field(dialog.last).value,
  ];
  const type = (name: string, day: string): void => {
    const input = field(name);
    input.focus();
    for (const value of typed(input.value, day))
      fireEvent.change(input, { target: { value } });
  };
  const open = async (): Promise<Office> => {
    const office = createOffice("2027-01-02");
    office.person("Ada Kaya");
    await openProgram(dialog.menu, { office });
    if (dialog.tab !== null)
      fireEvent.click(await screen.findByRole("tab", { name: dialog.tab }));
    const [opener] = await screen.findAllByRole("button", {
      name: dialog.open,
    });
    fireEvent.click(opener as HTMLElement);
    await waitFor(() => {
      expect(days()).toEqual(["2027-01-02", "2027-01-02"]);
    });
    return office;
  };

  it.each([
    ["an earlier year", "2026-10-15"],
    ["a later day", "2027-03-20"],
    ["a few days back", "2026-12-28"],
  ])("a single day goes along to %s", async (_name, day) => {
    await open();
    type(dialog.first, day);
    expect(days()).toEqual([day, day]);
  });

  it("several days stay as they were chosen, unless the first passes the last", async () => {
    await open();
    type(dialog.first, "2027-01-01");
    type(dialog.last, "2027-01-05");
    type(dialog.first, "2027-01-03");
    field(dialog.last).focus();
    expect(days()).toEqual(["2027-01-03", "2027-01-05"]);
    type(dialog.first, "2027-01-08");
    field(dialog.last).focus();
    expect(days()).toEqual(["2027-01-08", "2027-01-08"]);
  });

  it("an empty first day leaves the last one alone", async () => {
    await open();
    field(dialog.first).focus();
    fireEvent.change(field(dialog.first), { target: { value: "" } });
    field(dialog.last).focus();
    expect(days()).toEqual(["", "2027-01-02"]);
  });

  it("another window in front is not leaving the field", async () => {
    await open();
    type(dialog.first, "2027-03-20");
    // The element stays the page's active one.
    fireEvent.blur(field(dialog.first));
    type(dialog.first, "2026-12-28");
    expect(days()).toEqual(["2026-12-28", "2026-12-28"]);
  });

  it("saved from the first day's field, it keeps what the screen then says", async () => {
    const office = await open();
    fireEvent.click(within(box()).getByRole("combobox", { name: /Personel/ }));
    fireEvent.click(await screen.findByRole("option", { name: /Ada Kaya/ }));
    await dialog.fill();
    type(dialog.first, "2027-03-20");
    fireEvent.submit(field(dialog.first).form as HTMLFormElement);
    await waitFor(() => {
      expect(dialog.saved(office)).toEqual([["2027-03-20", "2027-03-20"]]);
    });
  });
});
