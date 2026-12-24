// A program whose license is over opens no form, by whatever way it is asked for.
import { fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { click, openProgram } from "../support/screen";

/** Yardım › "Terminalin dosyasını almak" › Bu ekrana git. */
const followHelp = async (): Promise<void> => {
  fireEvent.click((await screen.findAllByText("Yardım"))[0] as HTMLElement);
  fireEvent.click(await screen.findByText("Terminalin dosyasını almak"));
  await click("Bu ekrana git");
};

it("opens the readings' form from the help while the program is written in", async () => {
  await openProgram("Giriş çıkış");
  await followHelp();
  expect(
    await screen.findByRole("heading", { name: "Okumaları al" })
  ).toBeTruthy();
});

it("says why and stays where it is once the license is over", async () => {
  await openProgram("Giriş çıkış", { isReadOnly: true });
  await followHelp();
  expect(await screen.findByText(/^Program şu an yalnız okunur/)).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Okumaları al" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Giriş çıkış" })).toBeTruthy();
});
