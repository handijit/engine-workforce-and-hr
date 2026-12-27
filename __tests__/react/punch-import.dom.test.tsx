// What the user saw counted is what is taken: a file or a column changed meanwhile is counted anew.
import { act, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { createOffice, line } from "../support/office";
import { click, openProgram } from "../support/screen";

const CHANGED = "Dosya ya da sütunları değişti; yeniden ilerleyin.";

/** The wizard at its file step; a pick or a count can be held until it is let go. */
const openImport = async () => {
  const office = createOffice("2026-04-01");
  const person = office.person("Ada Kaya");
  const code = person["card_code"];
  const reader = office.terminal();
  const first = office.open(
    reader,
    line(code, "2026-03-02", "08:00", "17:00"),
    "mart-2.csv"
  );
  const second = office.open(
    reader,
    line(code, "2026-03-03", "08:00", "17:00"),
    "mart-3.csv"
  );
  const files = [first, second];
  const held: (() => void)[] = [];
  const hold: { channel: string | null } = { channel: null };
  const later = <T,>(channel: string, value: () => T): Promise<T> =>
    hold.channel === channel
      ? new Promise((resolve) => {
          held.push(() => resolve(value()));
        })
      : Promise.resolve(value());
  const commit = vi.fn();
  await openProgram("Giriş çıkış", {
    office,
    answers: (channel, input) => {
      if (channel === "punches:pick") {
        const file = files.shift() ?? null;
        return later(channel, () => ({ error: null, file }));
      }
      if (channel === "punches.import.commit") commit(input);
      return channel === "punches.import.preview"
        ? later(channel, () => office.answer(channel, input))
        : undefined;
    },
  });
  await click("Okumaları al");
  await click("Dosya seç");
  await screen.findByText(/^mart-2\.csv/);
  return {
    commit,
    second,
    hold: (channel: string | null): void => {
      hold.channel = channel;
    },
    letGo: (): Promise<void> =>
      act(async () => {
        held.shift()?.();
        await Promise.resolve();
      }),
  };
};

it("does not go on with the file before while another is read", async () => {
  const { hold, letGo } = await openImport();
  hold("punches:pick");
  await click("Başka dosya seç");
  await click("İleri");
  await screen.findByText("Dosya okunuyor.");
  await letGo();
  await screen.findByText(/^mart-3\.csv/);
  await click("İleri");
  await screen.findByText("Alınacak okuma");
});

it("counts again when the file changed while the one before was counted", async () => {
  const { commit, hold, letGo, second } = await openImport();
  hold("punches.import.preview");
  await click("İleri");
  await click("Başka dosya seç");
  await screen.findByText(/^mart-3\.csv/);
  await letGo();
  await screen.findByText(CHANGED);
  hold(null);
  await click("İleri");
  await screen.findByText("Alınacak okuma");
  await click("Okumaları kaydet");
  await waitFor(() => {
    expect(commit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        token: (second as { token: string }).token,
      })
    );
  });
});
