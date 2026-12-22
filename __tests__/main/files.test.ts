import {
  existsSync,
  mkdtempSync,
  readdirSync,
  truncateSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  ATTACHMENTS_CHANNEL,
  defineWorkforceProgram,
  MODULE_LIST,
  PUNCH_FILE_CHANNELS,
} from "@handijitcom/engine-workforce-and-hr";
import { workforceProgramOptions } from "@handijitcom/engine-workforce-and-hr/main";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createOffice } from "../support/office";
import type { Office } from "../support/office";

const identity = { id: "deneme", name: "Deneme", glyph: "program-frame" };
const program = defineWorkforceProgram(identity);
const LINES = [
  "Kart No;Tarih;Saat",
  "1001;01.04.2026;07:58",
  "1001;01.04.2026;17:02",
].join("\r\n");

type Answer = {
  readonly ok?: boolean;
  readonly value?: unknown;
  readonly error: unknown;
  readonly file?: { readonly token: string; readonly rows: number } | null;
  readonly folder?: string | null;
  readonly files?: number;
};
type Desk = {
  readonly office: Office;
  readonly folder: string;
  readonly reader: string;
  readonly call: (channel: string, input?: object) => Promise<Answer>;
  /** What the next dialog answers. */
  readonly choose: (...paths: readonly string[]) => void;
  readonly write: (name: string, text?: string) => string;
  readonly setReadOnly: () => void;
  readonly breakData: () => void;
  readonly quit: () => Promise<void>;
};

/** Main's channels over an open file, as the window reaches them. */
const openDesk = (): Desk => {
  const office = createOffice();
  office.person("Ayşe Demir", { card_code: "1001" });
  const reader = office.terminal();
  const folder = mkdtempSync(join(tmpdir(), "readings-"));
  let chosen: readonly string[] = [];
  let isReadOnly = false;
  let isBroken = false;
  const options = workforceProgramOptions(program);
  const { extension } = options;
  const handlers = extension.handlers({
    data: {
      request: async ({
        channel,
        input,
      }: {
        channel: string;
        input: unknown;
      }) => {
        await Promise.resolve();
        if (isBroken) throw new Error("the data process is gone");
        return office.answer(channel, input ?? {});
      },
    },
    dialog: {
      showOpenDialog: () =>
        Promise.resolve({ canceled: chosen.length === 0, filePaths: chosen }),
    },
    folders: { folder, attachments: folder, backups: folder },
    guard: {
      check: (channel: string) =>
        isReadOnly && [...options.writeChannels].includes(channel)
          ? { ok: false, code: "READ_ONLY", message: "Salt okunur" }
          : null,
    },
    window: () => null,
  } as never) as unknown as Record<string, (input: object) => Promise<Answer>>;
  return {
    office,
    folder,
    reader,
    call: (channel, input = {}) =>
      (handlers[channel] as (input: object) => Promise<Answer>)(input),
    choose: (...paths) => {
      chosen = paths;
    },
    write: (name, text = LINES) => {
      const path = join(folder, name);
      writeFileSync(path, text);
      // Written a while ago: a file still being written is not taken.
      const before = Date.now() / 1000 - 60;
      utimesSync(path, before, before);
      return path;
    },
    setReadOnly: () => {
      isReadOnly = true;
    },
    breakData: () => {
      isBroken = true;
    },
    quit: async () => {
      await extension.atQuit?.();
    },
  };
};

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval"],
  });
});
afterEach(() => {
  vi.useRealTimers();
});

it("reads the file picked for a reader, and says why one is not read", async () => {
  const desk = openDesk();
  const pick = () =>
    desk.call(PUNCH_FILE_CHANNELS.pick, { reader: desk.reader });
  expect(await pick()).toEqual({ file: null, error: null });

  desk.choose(desk.write("mart.txt"));
  expect((await pick()).file).toMatchObject({ rows: 2, isTaken: false });

  desk.choose(desk.write("resim.csv", ""));
  expect(await pick()).toMatchObject({ file: null, error: expect.any(String) });

  const large = desk.write("büyük.csv");
  truncateSync(large, 65 * 1024 * 1024);
  desk.choose(large);
  expect((await pick()).error).toMatch(/çok büyük/);

  desk.choose(join(desk.folder, "yok.csv"));
  expect((await pick()).error).toMatch(/okunamadı/);
});

it("takes the settled files of a watched folder and sets them aside", async () => {
  const desk = openDesk();
  const { check, folder } = PUNCH_FILE_CHANNELS;
  const ask = () => desk.call(folder, { reader: desk.reader });
  expect(await ask()).toEqual({ folder: null, error: null });
  desk.choose(desk.folder);
  expect(await ask()).toEqual({ folder: desk.folder, error: null });
  expect((await desk.call(folder, { reader: "none" })).error).toMatch(
    /bulunamadı/
  );

  desk.write("nisan.dat");
  desk.write("not.pdf");
  const large = desk.write("büyük.log");
  truncateSync(large, 65 * 1024 * 1024);
  const before = Date.now() / 1000 - 60;
  utimesSync(large, before, before);
  desk.write("bozuk.txt", "merhaba");
  expect(await desk.call(check)).toEqual({ files: 1, error: null });
  expect(readdirSync(join(desk.folder, "islenenler"))).toEqual(["nisan.dat"]);
  expect(existsSync(join(desk.folder, "bozuk.txt"))).toBe(true);
  expect(
    desk.office
      .call<{ state: string }[]>("devices.status")
      .map(({ state }) => state)
  ).toContain("error");
});

it("looks at the folders every minute, until the program closes", async () => {
  const desk = openDesk();
  desk.choose(desk.folder);
  await desk.call(PUNCH_FILE_CHANNELS.folder, { reader: desk.reader });
  const done = (name: string): boolean =>
    existsSync(join(desk.folder, "islenenler", name));

  desk.write("bir.csv");
  await vi.advanceTimersByTimeAsync(5_000);
  await vi.waitFor(() => expect(done("bir.csv")).toBe(true));

  desk.write("iki.csv", LINES.replaceAll("01.04", "02.04"));
  await vi.advanceTimersByTimeAsync(60_000);
  await vi.waitFor(() => expect(done("iki.csv")).toBe(true));

  await desk.quit();
  desk.write("üç.csv", LINES.replaceAll("01.04", "03.04"));
  await vi.advanceTimersByTimeAsync(600_000);
  expect(done("üç.csv")).toBe(false);
});

it("takes nothing in a read-only program, and stays quiet when a look fails", async () => {
  const desk = openDesk();
  desk.choose(desk.folder);
  await desk.call(PUNCH_FILE_CHANNELS.folder, { reader: desk.reader });
  desk.breakData();
  await vi.advanceTimersByTimeAsync(5_000);
  expect((await desk.call(PUNCH_FILE_CHANNELS.check)).error).toMatch(
    /okunamadı/
  );
  desk.setReadOnly();
  await vi.advanceTimersByTimeAsync(60_000);
  for (const channel of [PUNCH_FILE_CHANNELS.check, PUNCH_FILE_CHANNELS.folder])
    expect((await desk.call(channel, { reader: desk.reader })).error).toBe(
      "Salt okunur"
    );
});

it("keeps the files beside a record; a read-only program only opens them", async () => {
  const desk = openDesk();
  const [person] = desk.office.rows("staff.employee");
  const entity = { type: "employee.staff", id: person?.id };
  const pick = { method: "pick", args: [{ entity, category: "Diğer" }] };
  desk.choose(desk.write("belge.pdf", "%PDF-1.4\n%%EOF\n"));
  expect(await desk.call(ATTACHMENTS_CHANNEL, pick)).toMatchObject({
    ok: true,
  });
  desk.setReadOnly();
  const list = { method: "list", args: [entity] };
  expect((await desk.call(ATTACHMENTS_CHANNEL, list)).value).toHaveLength(1);
  expect(await desk.call(ATTACHMENTS_CHANNEL, pick)).toMatchObject({
    ok: false,
    error: { code: "READ_ONLY" },
  });
});

it("has no channel for the files in a program without them", async () => {
  const { extension } = workforceProgramOptions(
    defineWorkforceProgram({
      ...identity,
      modules: MODULE_LIST.filter((module) => module !== "attachments"),
    })
  );
  expect(Object.keys(extension.contract.invoke)).toEqual(
    Object.values(PUNCH_FILE_CHANNELS)
  );
  await expect(extension.atQuit?.()).resolves.toBeUndefined();
  const handlers = extension.handlers({
    data: { request: () => Promise.resolve([]) },
    guard: { check: () => null },
  } as never);
  expect(Object.keys(handlers)).toEqual(Object.values(PUNCH_FILE_CHANNELS));
  await extension.atQuit?.();
});

it("writes the ready lists of a new file at the first start, and once", async () => {
  const office = createOffice();
  const asked: string[] = [];
  const run = async (modules: readonly string[]): Promise<void> => {
    const { setup } = workforceProgramOptions(
      defineWorkforceProgram({ ...identity, modules })
    );
    await setup?.({
      request: ({ channel, input }: { channel: string; input: unknown }) => {
        asked.push(channel);
        return Promise.resolve(office.answer(channel, input));
      },
    } as never);
  };
  await run(MODULE_LIST);
  expect(asked).toEqual(["shifts.setup", "leave.setup", "devices.setup"]);
  asked.length = 0;
  await run(["core", "devices"]);
  expect(asked).toEqual(["devices.setup"]);
});
