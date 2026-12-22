import { engineProgramOptions } from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import type { WorkforceProgramDefinition } from "@handijitcom/engine-workforce-and-hr";
import {
  OUTPUT_NAMES,
  WORKFORCE_CHANNELS,
} from "@handijitcom/engine-workforce-and-hr";

type WorkforceProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<Pick<ProgramOptions, "outputs">>;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, and the outputs' names.
 */
const workforceProgramOptions = (
  program: WorkforceProgramDefinition
): WorkforceProgramOptions => ({
  ...engineProgramOptions({
    channels: WORKFORCE_CHANNELS,
    modules: program.modules,
  }),
  outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
});

export type { WorkforceProgramOptions };
export { workforceProgramOptions };
