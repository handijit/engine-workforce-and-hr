// "Şu günden geçerli" is asked where a change makes other days: it opens on today, says which
// approved months stay, and is not asked for a name.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { createOffice, line } from "../support/office";
import type { Row } from "../support/office";
import { click, openProgram } from "../support/screen";

const LABEL = /^Şu günden geçerli/;
const TODAY = "2026-04-02";

/** One person late in March, which is approved, and on the first of April. */
const openApril = () => {
  const office = createOffice(TODAY);
  const ada = office.person("Ada Kaya");
  office.take(
    office.terminal(),
    ["2026-03-31", "2026-04-01"].flatMap((day) =>
      line(ada["card_code"], day, "08:50", "20:00")
    )
  );
  for (const { day, open } of office.call<{
    rows: { day: string; open: string[] }[];
  }>("attendance.issues", { to: "2026-03-31", limit: 500 }).rows)
    office.call("attendance.issues.accept", {
      staff: ada.id,
      day,
      issues: open,
      reason: "Yönetici bildirdi",
    });
  office.call("timesheet.approve", { period: "2026-03" });
  const late = () =>
    ["2026-03-31", "2026-04-01"].map((day) => office.day(ada.id, day));
  return { office, late };
};
/** Types in a field of the open dialog, or of the page when none is open. */
const change = (label: RegExp, value: string): void => {
  const dialog = screen.queryByRole("dialog");
  const scope = dialog === null ? screen : within(dialog);
  fireEvent.change(scope.getByLabelText(label), { target: { value } });
};
const asked = (): HTMLInputElement =>
  screen.getByLabelText<HTMLInputElement>(LABEL);
const tab = async (name: RegExp): Promise<void> => {
  fireEvent.click(await screen.findByRole("tab", { name }));
};

it("asks for the day of a shift's new hours, and not for its name", async () => {
  const { late, office } = openApril();
  await openProgram("Çalışma düzeni", { office });
  await tab(/^Vardiya türleri/);
  await click("Sabah");
  await screen.findByRole("dialog");
  change(/^Ad/, "Sabahçı");
  expect(screen.queryByLabelText(LABEL)).toBeNull();
  change(/^Mola/, "45");
  change(/^Başlangıç/, "08:30");
  await screen.findByLabelText(LABEL);
  expect(asked().value).toBe(TODAY);
  expect(asked().max).toBe(TODAY);
  await screen.findByText("Önceki günler değişmez.");
  // What it was again: nothing to ask.
  change(/^Mola/, "60");
  change(/^Başlangıç/, "08:00");
  expect(screen.queryByLabelText(LABEL)).toBeNull();
  change(/^Başlangıç/, "08:30");
  change(LABEL, "2026-03-31");
  await screen.findByText(
    "Önceki günler değişmez. Mart 2026 onaylı, değişmez."
  );
  change(LABEL, "");
  fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
  await screen.findByText("Hangi günden geçerli olduğunu yazın.");
  change(LABEL, "2026-03-31");
  fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
  await waitFor(() => {
    expect(late()).toMatchObject([
      { lateMin: 50 },
      { lateMin: 20, shift: "Sabahçı" },
    ]);
  });
});

it("does not ask a new shift type for a day", async () => {
  await openProgram("Çalışma düzeni", { office: createOffice(TODAY) });
  await tab(/^Vardiya türleri/);
  await click("Yeni vardiya türü");
  await screen.findByRole("dialog");
  change(/^Başlangıç/, "10:00");
  change(/^Mola/, "15");
  change(/^Başlangıç/, "");
  expect(screen.queryByLabelText(LABEL)).toBeNull();
});

it("asks for the day of a pattern's new days, and not for its name", async () => {
  const { late, office } = openApril();
  await openProgram("Çalışma düzeni", { office });
  await click("Hafta içi sabah");
  await screen.findByTestId("schedule");
  change(/^Ad/, "Hafta içi");
  expect(screen.queryByLabelText(LABEL)).toBeNull();
  change(/^İlk günün tarihi/, "2026-03-23");
  expect((await screen.findByLabelText<HTMLInputElement>(LABEL)).value).toBe(
    TODAY
  );
  change(LABEL, "");
  await click("Kaydet");
  await screen.findByText("Hangi günden geçerli olduğunu yazın.");
  change(LABEL, "2026-04-01");
  const wednesday = screen.getByRole("combobox", { name: /^Çarşamba/ });
  fireEvent.click(wednesday);
  fireEvent.click(await screen.findByRole("option", { name: "Tatil" }));
  await click("Kaydet");
  await waitFor(() => {
    expect(late()).toMatchObject([
      { lateMin: 50, shift: "Sabah" },
      { lateMin: 0, shift: null },
    ]);
  });
});

it("asks once for the day of all the timesheet's rules", async () => {
  const { late, office } = openApril();
  // Four approved months are counted, not named.
  for (const period of ["2025-12", "2026-01", "2026-02"]) {
    const { data } = office.engine;
    data.db
      .prepare(
        `INSERT INTO workforce_period (id, created_at, updated_at, version, period, status)
          SELECT '00000000-0000-7000-8000-00000' || replace(?, '-', '') || '0', created_at, updated_at, 1, ?, 'approved' FROM workforce_period LIMIT 1`
      )
      .run(period, period);
  }
  await openProgram("Puantaj", { office });
  await tab(/^Kurallar/);
  await screen.findByLabelText(/^Gece başlangıcı/);
  expect(screen.queryByLabelText(LABEL)).toBeNull();
  change(/^Gece başlangıcı/, "");
  await click("Kaydet");
  await screen.findByText("Boş bırakılmaz.");
  change(/^Gece başlangıcı/, "19:00");
  fireEvent.click(screen.getByRole("checkbox", { name: /^Fazla çalışma/ }));
  change(LABEL, "2025-12-15");
  await screen.findByText("Önceki günler değişmez. 4 ay onaylı, değişmez.");
  change(LABEL, "2026-04-09");
  await click("Kaydet");
  await screen.findByText("En geç bugün olabilir.");
  change(LABEL, "2026-04-01");
  await click("Kaydet");
  await waitFor(() => {
    expect(late()).toMatchObject([
      { nightMin: 0 },
      { nightMin: 60, countedOvertimeMin: 0 },
    ]);
  });
  await waitFor(() => {
    expect(screen.queryByLabelText(LABEL)).toBeNull();
  });
  // Another window saved meanwhile: said over the rules, and what was typed stays.
  office.call("core.settings.save", {
    key: "attendance.nightStart",
    value: "21:00",
    version: 1,
  });
  change(/^Gece başlangıcı/, "18:00");
  await click("Kaydet");
  await screen.findByRole("alert");
  expect(
    screen.getByLabelText<HTMLInputElement>(/^Gece başlangıcı/).value
  ).toBe("18:00");
});

it("opens a reader's window at once", async () => {
  const office = createOffice(TODAY);
  office.terminal("Ana kapı", "in");
  await openProgram("Ayarlar", { office });
  await click("Cihazlar");
  fireEvent.click(await screen.findByRole("button", { name: "Ana kapı" }));
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByLabelText<HTMLInputElement>(/^Ad/).value).toBe(
    "Ana kapı"
  );
  expect((office.rows("devices.point")[0] as Row).id).toBeTruthy();
});
