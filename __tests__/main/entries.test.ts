import {
  ATTACHMENTS_CHANNEL,
  defineWorkforceProgram,
  OUTPUT_NAMES,
  PUNCH_FILE_CHANNELS,
  WORKFORCE_CHANNELS,
} from "@handijitcom/engine-workforce-and-hr";
import { workforceProgramOptions } from "@handijitcom/engine-workforce-and-hr/main";
import {
  exposeWorkforceProgramBridge,
  WORKFORCE_PRELOAD_CHANNELS,
} from "@handijitcom/engine-workforce-and-hr/preload";
import { contextBridge } from "electron";
import { expect, it } from "vitest";

const program = defineWorkforceProgram({
  id: "deneme",
  name: "Deneme",
  glyph: "program-frame",
});

it("gives startProgram the page's channels, the guarded writes and the outputs' names", () => {
  const options = workforceProgramOptions(program);
  expect(options.channels).toEqual(WORKFORCE_CHANNELS.all);
  expect(options.writeChannels).toEqual(
    expect.arrayContaining([...WORKFORCE_CHANNELS.writes])
  );
  const { titleOf } = options.outputs(undefined as never);
  for (const [output, name] of Object.entries(OUTPUT_NAMES))
    expect(titleOf?.(output)).toBe(name);
  expect(titleOf?.("unknown")).toBeUndefined();
});

it("exposes one bridge, window.desktop, with main's own channels", () => {
  exposeWorkforceProgramBridge();
  expect(contextBridge.exposeInMainWorld).toHaveBeenCalledWith(
    "desktop",
    expect.anything()
  );
  expect(Object.keys(WORKFORCE_PRELOAD_CHANNELS.invoke)).toEqual([
    ATTACHMENTS_CHANNEL,
    ...Object.values(PUNCH_FILE_CHANNELS),
  ]);
});
