import { createStore } from "@handijitcom/data/sqlite";
import { countLeaveDays } from "@handijitcom/engine-workforce-and-hr";

import { readPlans } from "./planner";
import { WORKFORCE_TABLE } from "./schema";
import type { WorkforceWorld } from "./world";

type LeaveRow = {
  id: string;
  version: number;
  staff_id: string;
  starts_on: string;
  ends_on: string;
  work_days: number;
};

/**
 * Counts the leaves a changed holiday or pattern touches again: a leave written before the year's
 * holidays were added must not take them from the balance. A leave of a closed month stays.
 */
const recountLeaves = (
  { data, periods }: WorkforceWorld,
  from: string,
  to: string | null,
  staffId: string | null = null
): void => {
  const store = createStore(data, WORKFORCE_TABLE.leave);
  const rows = store.list({
    where:
      "unit = 'day' AND ends_on >= ? AND starts_on <= ? AND (? IS NULL OR staff_id = ?)",
    params: [from, to ?? "2999-12-31", staffId, staffId],
  }) as unknown as LeaveRow[];
  if (rows.length === 0) return;
  const plans = readPlans(data);
  for (const row of rows) {
    if (periods.closedIn(row.starts_on, row.ends_on) !== undefined) continue;
    const days = countLeaveDays(row.starts_on, row.ends_on, {
      planOf: plans.of(row.staff_id).planOf,
      holidayOf: plans.holidayOf,
    });
    if (days !== row.work_days)
      store.update(row.id, row.version, { work_days: days });
  }
};

export { recountLeaves };
