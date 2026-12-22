import {
  defineWorkforceProgram,
  OUTPUT_NAMES,
  WORKFORCE_CHANNELS,
} from "@handijitcom/engine-workforce-and-hr";
import { workforceProgramOptions } from "@handijitcom/engine-workforce-and-hr/main";
import { exposeWorkforceProgramBridge } from "@handijitcom/engine-workforce-and-hr/preload";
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

it("exposes one bridge, window.desktop", () => {
  exposeWorkforceProgramBridge();
  expect(contextBridge.exposeInMainWorld).toHaveBeenCalledWith(
    "desktop",
    expect.anything()
  );
});
