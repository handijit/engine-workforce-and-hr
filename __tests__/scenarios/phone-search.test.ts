// A person is found by the phone, however it is written, wherever people are listed.
import { expect, it } from "vitest";

import { createOffice } from "../support/office";

it.each([
  "0532 555 12 34",
  "05325551234",
  "532 555 12 34",
  "+90 532 555 12 34",
  "1234",
])("finds the person of the phone by %s", (typed) => {
  const office = createOffice();
  office.person("Ayşe Demir", { phone: "0532 555 12 34" });
  office.person("Can Kaya", { phone: "0533 444 56 78" });
  expect(
    office.rows("staff.employee", {}, typed).map(({ name }) => name)
  ).toEqual(["Ayşe Demir"]);
  // Ctrl+K too.
  expect(JSON.stringify(office.call("shell.search", { text: typed }))).toMatch(
    /Ayşe Demir/
  );
});
