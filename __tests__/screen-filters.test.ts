// A list a screen asks for by something its record does not know is refused, and a screen that shows
// only what arrived shows nothing: every filter written in the screens is one the lists take.
import { readdirSync, readFileSync } from "node:fs";

import ts from "typescript";
import { expect, test } from "vitest";

import { ALL_RECORDS } from "../lib/shared/records";

const SCREENS = new URL("../lib/react/", import.meta.url);

/** The record behind the parts and pages that name it elsewhere than beside the filters. */
const RECORD_OF: Readonly<Record<string, string>> = {
  "pages/LeavesPage.tsx": "leave.leave",
  // The people of a pattern: the one tab of the page that is narrowed.
  "pages/SchedulesPage.tsx": "staff.employee",
  "pages/StaffListPage.tsx": "staff.employee",
  // The leaves and the rights are asked with one query; the rights know fewer filters.
  "pages/StaffPage.tsx": "leave.entitlement",
};

/** What a value written elsewhere narrows by. */
const GIVEN: Readonly<Record<string, readonly string[]>> = {
  rangeOf: ["range"],
};

/** The names an object is narrowed by, through its spreads and conditions; not a range's `from`. */
const namesOf = (node: ts.Node): readonly string[] => {
  if (ts.isObjectLiteralExpression(node))
    return node.properties.flatMap((property) =>
      ts.isSpreadAssignment(property)
        ? namesOf(property.expression)
        : [(property.name as ts.Identifier).text]
    );
  if (ts.isIdentifier(node)) return GIVEN[node.text] ?? [];
  if (ts.isCallExpression(node)) return namesOf(node.expression);
  return ts.isConditionalExpression(node)
    ? [node.whenTrue, node.whenFalse].flatMap(namesOf)
    : ts.isParenthesizedExpression(node)
      ? namesOf(node.expression)
      : [];
};

/** The record written around the filters: a list's channel, a part's `record`, or `RECORD_OF`. */
const recordAround = (node: ts.Node, file: string): string => {
  for (let at = node.parent; !ts.isSourceFile(at); at = at.parent) {
    if (ts.isCallExpression(at)) {
      const channel = at.arguments
        .filter(ts.isStringLiteral)
        .find(({ text }) => /^[a-z]+\.[a-z-]+(?::list)?$/u.test(text));
      if (channel !== undefined) return channel.text.replace(":list", "");
    }
    if (ts.isJsxOpeningElement(at) || ts.isJsxSelfClosingElement(at)) {
      const record = at.attributes.properties
        .filter(ts.isJsxAttribute)
        .find((each) => each.name.getText() === "record")?.initializer;
      if (record && ts.isStringLiteral(record)) return record.text;
      const known = RECORD_OF[at.tagName.getText()];
      if (known !== undefined) return known;
    }
  }
  return RECORD_OF[file] ?? `? ${file}`;
};

/** Every "record filter" the screens send. */
const asked = (): Set<string> => {
  const found = new Set<string>();
  for (const file of readdirSync(SCREENS, { recursive: true }) as string[]) {
    if (!/\.tsx?$/u.test(file)) continue;
    const text = readFileSync(new URL(file, SCREENS), "utf8");
    const visit = (node: ts.Node): void => {
      const filters =
        ts.isPropertyAssignment(node) && node.name.getText() === "filters"
          ? node.initializer
          : ts.isJsxAttribute(node) &&
              node.name.getText() === "filters" &&
              node.initializer &&
              ts.isJsxExpression(node.initializer)
            ? node.initializer.expression
            : undefined;
      for (const name of filters === undefined ? [] : namesOf(filters))
        found.add(`${recordAround(node, file)} ${name}`);
      ts.forEachChild(node, visit);
    };
    visit(
      ts.createSourceFile(
        file,
        text,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX
      )
    );
  }
  return found;
};

test("the lists take every filter the screens send", () => {
  // A screen names a record by its channel or by its id.
  const known = new Set(
    ALL_RECORDS.flatMap(({ channel, id, list }) =>
      (list.filters ?? []).flatMap((filter) => [
        `${channel} ${filter.id}`,
        `${id} ${filter.id}`,
      ])
    )
  );
  const filters = [...asked()];
  expect(filters.length).toBeGreaterThan(6);
  expect(filters.filter((each) => !known.has(each))).toEqual([]);
});

test("only the tabs named after their days narrow a list to them: every other opens with what is years old", () => {
  const ranges = new Set(
    ALL_RECORDS.flatMap(({ channel, id, list }) =>
      (list.filters ?? [])
        .filter(({ kind }) => kind === "date-range")
        .flatMap((filter) => [`${channel} ${filter.id}`, `${id} ${filter.id}`])
    )
  );
  expect([...asked()].filter((each) => ranges.has(each)).sort()).toEqual([
    "leave.leave range",
  ]);
});
