// A record saved a second time as it is, is written or refused in a sentence: never in the file's own words.
import { ALL_RECORDS } from "@handijitcom/engine-workforce-and-hr";
import { expect, it } from "vitest";

import { createOffice } from "../support/office";

it("a copy of any record is written or refused in a sentence", () => {
  const office = createOffice("2026-12-22");
  office.at("2026-12-22", "18:00");
  office.call("sample.load");
  const said: string[] = [];
  let copied = 0;
  for (const { channel, fields } of ALL_RECORDS) {
    if (channel === undefined) continue;
    for (const row of office.rows(channel).slice(0, 5)) {
      const values = Object.fromEntries(
        Object.entries(fields)
          .filter(([, field]) => field.readOnly !== true)
          .map(([name]) => [name, row[name]])
      );
      try {
        office.save(channel, values);
      } catch (error) {
        said.push(`${channel}: ${(error as Error).message}`);
      }
      copied += 1;
    }
  }
  expect(copied).toBeGreaterThan(20);
  expect(said).not.toEqual([]);
  expect(
    said.filter((text) => /constraint|SQLITE|Error:|undefined/i.test(text))
  ).toEqual([]);
}, 60_000);
