import type { ProgramBar } from "@handijitcom/app-kit/program-react";
import type { BarFigure } from "@handijitcom/engine-workforce-and-hr";

import type { Route } from "./routes";

/** The figures under every screen, each of the list it opens (`dashboard.bar`). */
const BAR: ProgramBar<Route> = {
  items: [
    {
      id: "came",
      label: "Gelen",
      kind: "count",
      open: { view: "attendance", tab: "came", day: "today" },
    },
    {
      id: "absent",
      label: "Gelmeyen",
      kind: "count",
      open: { view: "attendance", tab: "absent", day: "today" },
      isWarning: true,
    },
    {
      id: "late",
      label: "Geç kalan",
      kind: "count",
      open: { view: "attendance", tab: "late", day: "today" },
      isWarning: true,
    },
    {
      id: "leave",
      label: "İzinli",
      kind: "count",
      open: { view: "attendance", tab: "leave", day: "today" },
    },
  ],
  read: (run) => run<Readonly<Record<BarFigure, number>>>("dashboard.bar"),
};

export { BAR };
