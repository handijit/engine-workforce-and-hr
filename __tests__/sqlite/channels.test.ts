// The channels the list, the data process and the screens must agree on. An operation the list
// forgets is refused by main while every other engine test, which calls the data process
// directly, still passes.
import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { auditEngineChannels } from "@handijitcom/engine-kit/testing";
import {
  SETTING_DEFAULTS,
  WORKFORCE_CHANNELS,
} from "@handijitcom/engine-workforce-and-hr";
import { expect, it } from "vitest";

import { createOffice } from "../support/office";

const SCREENS = resolve(import.meta.dirname, "../../lib/react");

/** The terms the screens name that read like a channel. */
const TERMS = ["staff.plural", "leave.plural"];

it("agrees on every channel between the list, the data process and the screens", () => {
  const pages = Object.fromEntries(
    globSync("**/*.{ts,tsx}", { cwd: SCREENS }).map((path) => [
      path,
      readFileSync(resolve(SCREENS, path), "utf8"),
    ])
  );
  expect(Object.keys(pages).length).toBeGreaterThan(20);
  expect(
    auditEngineChannels({
      channels: WORKFORCE_CHANNELS,
      operations: createOffice().engine.ops,
      pages,
      names: [...TERMS, ...Object.keys(SETTING_DEFAULTS)],
    })
  ).toEqual([]);
});
