// Every form of the engine is app-kit's WriteFormDialog: what is typed in it is not lost.
import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { auditDialogs } from "@handijitcom/engine-kit/testing";
import { expect, it } from "vitest";

const SCREENS = resolve(import.meta.dirname, "../lib/react");

it("has no dialog that drops what is typed without a question", () => {
  const pages = Object.fromEntries(
    globSync("**/*.tsx", { cwd: SCREENS }).map((path) => [
      path,
      readFileSync(resolve(SCREENS, path), "utf8"),
    ])
  );
  expect(Object.keys(pages).length).toBeGreaterThan(20);
  expect(auditDialogs({ pages })).toEqual([]);
});
