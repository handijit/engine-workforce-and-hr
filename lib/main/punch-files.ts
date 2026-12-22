import { readFile, stat } from "node:fs/promises";
import { basename } from "node:path";

import type { ProgramExtension } from "@handijitcom/app-kit/program";
import { createOperationCall } from "@handijitcom/app-kit/program";
import { createWatchedFolder } from "@handijitcom/data/node";
import { isEngineError } from "@handijitcom/engine-kit";
import type { Handlers } from "@handijitcom/electron/main";
import { PUNCH_FILE_CHANNELS } from "@handijitcom/engine-workforce-and-hr";
import { z } from "zod";

type Context = Parameters<ProgramExtension["handlers"]>[0];

/** How often the watched folders are looked at. */
const WATCH_EVERY_MS = 60_000;
/** The first look, once the program is up. */
const FIRST_LOOK_MS = 5_000;
/** No terminal writes a file this large; a wrong pick is told instead of filling the memory. */
const MAX_FILE_BYTES = 64 * 1024 * 1024;

const EXTENSIONS = ["csv", "txt", "dat", "tsv", "log", "xlsx", "xls"];
const isPunchFile = (name: string): boolean =>
  EXTENSIONS.some((extension) => name.toLowerCase().endsWith(`.${extension}`));

const FAILED = "Dosya okunamadı. Yeniden deneyin.";
const TOO_LARGE = "Dosya çok büyük; terminalin verdiği okuma dosyasını seçin.";

const reader = z.object({ reader: z.string().min(1).max(64) });
const error = z.string().nullable();

/** A terminal's file and its folder: the page names the reader, never a path. */
const PUNCH_FILES_CONTRACT = {
  invoke: {
    [PUNCH_FILE_CHANNELS.pick]: {
      input: reader,
      output: z.object({ file: z.unknown(), error }),
    },
    [PUNCH_FILE_CHANNELS.folder]: {
      input: reader,
      output: z.object({ folder: z.string().nullable(), error }),
    },
    [PUNCH_FILE_CHANNELS.check]: {
      output: z.object({ files: z.number().int(), error }),
    },
  },
  events: {},
} as const;

/** What the licence guard refuses in read-only mode. */
const PUNCH_FILES_WRITES: readonly string[] = [
  PUNCH_FILE_CHANNELS.folder,
  PUNCH_FILE_CHANNELS.check,
];

type Watched = { readonly reader: string; readonly folder: string };

const sentence = (cause: unknown): string =>
  isEngineError(cause) ? cause.message : FAILED;

const readPunchBytes = async (path: string): Promise<Uint8Array | null> =>
  (await stat(path)).size > MAX_FILE_BYTES
    ? null
    : new Uint8Array(await readFile(path));

/** The pickers, and the watched folders looked at every minute while the program is open. */
const punchFiles = ({
  data,
  dialog,
  guard,
  window,
}: Context): {
  readonly handlers: Handlers<typeof PUNCH_FILES_CONTRACT>;
  readonly stop: () => Promise<void>;
} => {
  const call = createOperationCall(data);

  /** Hands every settled file of the folders to the data process, the oldest first. */
  const look = async (): Promise<number> => {
    let files = 0;
    for (const { folder, reader: readerId } of await call<readonly Watched[]>(
      "punches.folder.list"
    )) {
      const inbox = createWatchedFolder({
        directory: folder,
        accept: isPunchFile,
      });
      for (const { id } of (await inbox.list()).reverse()) {
        const bytes = await readPunchBytes(inbox.pathOf(id));
        if (bytes === null) continue;
        const { isDone } = await call<{ isDone: boolean }>(
          "punches.folder.take",
          { reader: readerId, fileName: id, bytes }
        );
        if (!isDone) continue;
        await inbox.done(id);
        files += 1;
      }
    }
    return files;
  };
  // One look at a time: a second one waits for the first and finds what it left.
  let running: Promise<unknown> = Promise.resolve();
  const lookNow = (): Promise<number> => {
    const next = running.then(look);
    running = next.catch(() => undefined);
    return next;
  };
  const watch = (): void => {
    if (guard.check(PUNCH_FILE_CHANNELS.check) === null)
      void lookNow().catch(() => undefined);
  };
  const first = setTimeout(watch, FIRST_LOOK_MS);
  const timer = setInterval(watch, WATCH_EVERY_MS);

  return {
    handlers: {
      [PUNCH_FILE_CHANNELS.pick]: async ({ reader: readerId }) => {
        const { canceled, filePaths } = await dialog.showOpenDialog(window(), {
          title: "Okuyucunun dosyasını seçin",
          filters: [
            { name: "Okuma dosyası", extensions: EXTENSIONS },
            { name: "Bütün dosyalar", extensions: ["*"] },
          ],
          properties: ["openFile"],
        });
        const [path] = filePaths;
        if (canceled || path === undefined) return { file: null, error: null };
        try {
          const bytes = await readPunchBytes(path);
          if (bytes === null) return { file: null, error: TOO_LARGE };
          const file = await call("punches.import.read", {
            reader: readerId,
            fileName: basename(path),
            bytes,
          });
          return { file, error: null };
        } catch (cause) {
          return { file: null, error: sentence(cause) };
        }
      },
      [PUNCH_FILE_CHANNELS.folder]: async ({ reader: readerId }) => {
        const refused = guard.check(PUNCH_FILE_CHANNELS.folder);
        if (refused !== null) return { folder: null, error: refused.message };
        const { canceled, filePaths } = await dialog.showOpenDialog(window(), {
          title: "Okuyucunun dosya yazdığı klasörü seçin",
          properties: ["openDirectory"],
        });
        const [folder] = filePaths;
        if (canceled || folder === undefined)
          return { folder: null, error: null };
        try {
          await call("punches.folder.watch", { reader: readerId, folder });
          return { folder, error: null };
        } catch (cause) {
          return { folder: null, error: sentence(cause) };
        }
      },
      [PUNCH_FILE_CHANNELS.check]: async () => {
        const refused = guard.check(PUNCH_FILE_CHANNELS.check);
        if (refused !== null) return { files: 0, error: refused.message };
        try {
          return { files: await lookNow(), error: null };
        } catch (cause) {
          return { files: 0, error: sentence(cause) };
        }
      },
    },
    stop: async () => {
      clearTimeout(first);
      clearInterval(timer);
      await running;
    },
  };
};

export { PUNCH_FILES_CONTRACT, PUNCH_FILES_WRITES, punchFiles };
