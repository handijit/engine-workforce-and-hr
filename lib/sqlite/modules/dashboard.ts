import {
  BAR_VIEWS,
  REPORT_GROUPS,
  REPORTS,
} from "@handijitcom/engine-workforce-and-hr";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { reportOutput } from "@handijitcom/report/print";
import {
  createReportOperations,
  registerReportFunctions,
} from "@handijitcom/report/sqlite";

import { readDays } from "../day-view";
import type { TodayItem } from "../hooks";
import { nothing } from "../input";
import type { WorkforceWorld } from "../world";
import { countViews } from "./attendance";
import { readerStatuses } from "./devices";

/** What is wrong comes first, what is only told last. */
const TONES: readonly TodayItem["tone"][] = ["danger", "warning", "info"];

/** `dashboard`: Bugün, and Raporlar, each report as a page, a printout and an Excel file. */
const dashboardModule = (world: WorkforceWorld): OperationTable => {
  const { clock, db, hooks, operations, outputs, program } = world;
  registerReportFunctions(db.raw);
  const reports = createReportOperations({
    db: db.raw,
    definitions: () => REPORTS,
    groups: REPORT_GROUPS,
    isModuleOn: program.isModuleOn,
    today: clock.today,
    now: clock.now,
  });
  outputs.register(reportOutput(reports));
  return operationTable(operations, "dashboard", {
    ...reports.operations,
    /** What the bottom bar says of today. */
    "dashboard.bar": operation({
      input: nothing,
      run: () => {
        const counts = countViews(
          readDays(world, "d.day = ?", [clock.today()])
        );
        return Object.fromEntries(
          BAR_VIEWS.map((view) => [view, counts[view]])
        );
      },
    }),
    /** Bugün: how the day stands, and what waits for somebody. */
    "dashboard.today": operation({
      input: nothing,
      run: () => {
        const today = clock.today();
        return {
          day: today,
          counts: countViews(readDays(world, "d.day = ?", [today])),
          items: hooks.todayItems
            .flatMap((read) => read(today))
            .sort((a, b) => TONES.indexOf(a.tone) - TONES.indexOf(b.tone)),
          readers: readerStatuses(world),
        };
      },
    }),
  });
};

export { dashboardModule };
