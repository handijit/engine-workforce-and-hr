import { useEngine } from "@handijitcom/app-kit/program-react";
import { selectCell } from "@handijitcom/ui";
import type { DataTableCellEdit } from "@handijitcom/ui";

import type { StaffRow } from "../answers";
import { saveCell } from "../kit";
import type { Named } from "../kit";

/**
 * A person's pattern chosen in a list: it holds from today on, as on the person's form. A person is
 * never left without one here, and one who left follows none.
 */
const useScheduleCell = (
  schedules: readonly Named[],
  onChanged: () => void
): DataTableCellEdit<StaffRow> => {
  const { call } = useEngine();
  return selectCell<StaffRow, string>({
    canEdit: ({ active }) => active,
    options: schedules.map(({ id, name }) => ({ value: id, label: name })),
    value: ({ schedule }) => schedule,
    onSave: (row, schedule) =>
      saveCell(async () => {
        await call("staff.employee:save", {
          id: row.id,
          version: row.version,
          schedule,
        });
        onChanged();
      }),
  });
};

export { useScheduleCell };
