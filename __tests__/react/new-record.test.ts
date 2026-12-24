import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

const FOLDER = join(import.meta.dirname, "../../lib/react");
const sources = readdirSync(FOLDER, { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".tsx"))
  .map((name) => [name, readFileSync(join(FOLDER, name), "utf8")] as const);

/** The opening tag of every button written by hand whose words begin with "Yeni". */
const newButtons = sources.flatMap(([name, text]) =>
  [
    ...text.matchAll(/<(?:Write)?Button\b((?:(?!<\/?[A-Z]).)*?)>\s*Yeni\s/gsu),
  ].map(([, props = ""]) => ({ name, props }))
);

describe("Ctrl+N", () => {
  // app-kit marks the templates' own actions; a button written by hand is marked here.
  test("should reach every button that makes a new record", () => {
    expect(newButtons.length).toBeGreaterThan(0);
    expect(newButtons.filter(({ props }) => !/\bisNew\b/u.test(props))).toEqual(
      []
    );
  });

  test("should be left to the frame, which presses the open screen's button", () => {
    const program = sources.find(([name]) => name === "program.tsx")?.[1];
    expect(program).toMatch(/\bnewRecordKey\b/u);
    expect(program).not.toContain("Mod+N");
  });
});
