// The engine's screens over a real file: the page, the frame and the data process, without
// Electron (host/ drives the built program).
import { wireRows } from "@handijitcom/data";
import { defineWorkforceProgram } from "@handijitcom/engine-workforce-and-hr";
import { WorkforceProgram } from "@handijitcom/engine-workforce-and-hr/react";
import { fireEvent, render, screen } from "@testing-library/react";
import { onTestFinished, vi } from "vitest";

import { createOffice } from "./office";
import type { Office } from "./office";

const PROGRAM = defineWorkforceProgram({
  id: "deneme",
  name: "Deneme",
  glyph: "program-frame",
});

const LICENSE = {
  status: "active",
  holder: null,
  keyLast4: null,
  expiresAt: null,
  daysLeft: null,
  lastCheckedAt: null,
  isLocal: true,
  activation: { pending: false, error: null },
};
const UPDATE = {
  status: "idle",
  revision: 1,
  currentVersion: "0.1.0",
  policy: {
    verdict: "supported",
    latestVersion: null,
    minSupportedVersion: null,
    checkedAt: null,
  },
  checkedAt: null,
  isInstallPending: false,
};
/** The same license, its last day over: the program is read-only. */
const EXPIRED = { ...LICENSE, status: "expired" };
/** What the window's own channels answer. */
const WINDOW: Readonly<Record<string, unknown>> = {
  "license:get-state": LICENSE,
  "update:get-state": UPDATE,
  "core-theme:get": { preference: "light", resolved: "light" },
};
/** The channels the preload exposes, each answered by `answer`. */
const channels = (answer: (channel: string) => unknown): object =>
  new Proxy(
    {},
    {
      get: (_target, channel) => answer(String(channel)),
      getOwnPropertyDescriptor: (_target, channel) => ({
        configurable: true,
        enumerable: true,
        value: answer(String(channel)),
      }),
    }
  );

/** The program open on a menu item over a real file; `sheet` is the file its imports are given. */
const openProgram = async (
  menu: string,
  {
    office = createOffice(),
    sheet = [],
    printer = () => ({ printed: true, error: null }),
    isReadOnly = false,
    answers = () => undefined,
  }: {
    readonly office?: Office;
    readonly sheet?: readonly (readonly string[])[];
    /** What the system's print dialog answers. */
    readonly printer?: () => { printed: boolean; error: string | null };
    /** The license is over: the records are only read. */
    readonly isReadOnly?: boolean;
    /** Answers a call of the page in the program's place, or later than it would. */
    readonly answers?: (
      channel: string,
      input: unknown
    ) => Promise<unknown> | undefined;
  } = {}
): Promise<Office> => {
  // The page's day is the file's: the computer's own would be another from the next midnight on.
  vi.useFakeTimers({ toFake: ["Date"], now: office.now() });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  office.call("shell.firstRun.done");
  const bridge = {
    invoke: (channel: string, input?: unknown): Promise<unknown> => {
      if (channel === "program:invoke") {
        const asked = input as { channel: string; input?: unknown };
        const other = answers(asked.channel, asked.input);
        if (other !== undefined) return other;
        return Promise.resolve(office.answer(asked.channel, asked.input));
      }
      const own = answers(channel, input);
      if (own !== undefined) return own;
      if (channel === "program:info")
        return Promise.resolve({
          version: "0.1.0",
          license: { status: "valid" },
          isReadOnly: false,
          platform: "win32",
        });
      if (channel === "backup:list") return Promise.resolve([]);
      if (channel === "encryption:state")
        return Promise.resolve({ status: "off" });
      if (channel === "outputs:render") {
        const [item] = (input as { items: unknown[] }).items;
        const { ok, value } = office.answer("outputs.render", item) as {
          ok: boolean;
          value: object;
        };
        return Promise.resolve({
          document: ok ? value : null,
          error: ok ? null : "Belge hazırlanamadı.",
        });
      }
      if (channel === "document:preview")
        return Promise.resolve({ url: "about:blank" });
      if (channel === "document:print") return Promise.resolve(printer());
      if (channel === "document:save-pdf")
        return Promise.resolve({ fileName: "Dilekçe.pdf", error: null });
      if (channel === "program:seen")
        return Promise.resolve(["first-run", "tour-offer"]);
      if (channel === "transfer:read-sheet")
        return Promise.resolve({
          fileName: "liste.xlsx",
          sheets: [{ name: "Liste", rows: wireRows(sheet) }],
          error: null,
        });
      return Promise.resolve(null);
    },
  };
  Object.assign(window, {
    desktop: {
      invoke: channels(
        (channel) => () =>
          Promise.resolve(
            isReadOnly && channel === "license:get-state"
              ? EXPIRED
              : (WINDOW[channel] ?? null)
          )
      ),
      on: channels(() => () => () => undefined),
    },
  });
  render(<WorkforceProgram program={PROGRAM} bridge={bridge} />);
  fireEvent.click(await screen.findByRole("link", { name: menu }));
  await screen.findByRole("heading", { name: menu });
  return office;
};

/** Presses the button of a name once it is there. */
const click = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(await screen.findByRole("button", { name }));
};
/** Opens a table's cell, by its column and what it shows, types in it and takes it with Enter. */
const fill = async (
  name: RegExp,
  label: string,
  value: string
): Promise<void> => {
  await click(name);
  const field = await screen.findByRole("textbox", { name: label });
  fireEvent.change(field, { target: { value } });
  fireEvent.keyDown(field, { key: "Enter" });
};

export { click, fill, openProgram };
