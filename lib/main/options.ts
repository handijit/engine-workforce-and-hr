import { engineProgramOptions } from "@handijitcom/app-kit/program";
import type {
  OperationCall,
  ProgramExtension,
  ProgramOptions,
} from "@handijitcom/app-kit/program";
import { createAttachmentExtension } from "@handijitcom/domain-attachment/electron";
import type { WorkforceProgramDefinition } from "@handijitcom/engine-workforce-and-hr";
import {
  ATTACHMENTS_CHANNEL,
  OUTPUT_NAMES,
  WORKFORCE_CHANNELS,
} from "@handijitcom/engine-workforce-and-hr";
import { app, nativeImage, shell } from "electron";

import {
  PUNCH_FILES_CONTRACT,
  PUNCH_FILES_WRITES,
  punchFiles,
} from "./punch-files";

type WorkforceProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<Pick<ProgramOptions, "extension" | "outputs">>;

/** The engine's main-side channels: the files kept beside a record and the terminals' files. */
const workforceExtension = (
  program: WorkforceProgramDefinition
): ProgramExtension => {
  const attachments = program.isModuleOn("attachments")
    ? createAttachmentExtension({
        channel: ATTACHMENTS_CHANNEL,
        electron: { app, nativeImage, shell },
      })
    : null;
  let stop: () => Promise<void> = () => Promise.resolve();
  return {
    contract: {
      invoke: {
        ...PUNCH_FILES_CONTRACT.invoke,
        ...attachments?.contract.invoke,
      },
      events: {},
    },
    handlers: (context: Parameters<ProgramExtension["handlers"]>[0]) => {
      const punches = punchFiles(context);
      stop = punches.stop;
      return {
        ...punches.handlers,
        ...attachments?.handlers(context),
      };
    },
    // A file being taken is finished before the backup at close; the copies opened outside go.
    atQuit: async () => {
      await stop();
      await attachments?.atQuit();
    },
  } as unknown as ProgramExtension;
};

/** The ready lists of a file that has none, by module; each writes once. */
const SETUPS = [
  ["shifts", "shifts.setup"],
  ["leave", "leave.setup"],
  ["devices", "devices.setup"],
] as const;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, the ready lists of a new file, main's own channels and the outputs'
 * names.
 */
const workforceProgramOptions = (
  program: WorkforceProgramDefinition
): WorkforceProgramOptions => ({
  ...engineProgramOptions({
    channels: WORKFORCE_CHANNELS,
    mainWrites: [ATTACHMENTS_CHANNEL, ...PUNCH_FILES_WRITES],
    modules: program.modules,
    setup: async (call: OperationCall) => {
      for (const [module, channel] of SETUPS)
        if (program.isModuleOn(module)) await call(channel, {});
    },
  }),
  extension: workforceExtension(program),
  outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
});

export type { WorkforceProgramOptions };
export { workforceProgramOptions };
