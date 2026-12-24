import { afterEach, expect, test } from "vitest";

import { MENU, SETTINGS_ITEM } from "../../lib/react/menu";
import { TOURS } from "../../lib/react/tours";

const SIDEBAR = [
  ...Object.values(MENU).map(({ label, route }) => ({ label, route })),
  { label: "Ayarlar", route: SETTINGS_ITEM.route },
  // Yardım opens over the screen the program starts on: it has no route of its own.
  { label: "Yardım", route: { view: "today" } },
];

afterEach(() => {
  document.body.replaceChildren();
});

test("the general tour tells every item of the sidebar, in its order, on its own screen", () => {
  const nav = document.createElement("nav");
  for (const { label } of SIDEBAR) {
    const item = document.createElement("a");
    item.textContent = label;
    nav.append(item);
  }
  document.body.append(nav);

  const steps = TOURS.find(({ id }) => id === "general")?.steps ?? [];
  const told = steps.map(({ route, target }) => ({
    label: typeof target === "function" ? target()?.textContent : target,
    route,
  }));

  expect(told).toEqual(SIDEBAR);
});
