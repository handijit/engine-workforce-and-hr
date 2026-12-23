import { firstRunOps, searchOps } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { EMPLOYEE, STAFF_STATE } from "@handijitcom/engine-workforce-and-hr";

import type { WorkforceWorld } from "../world";

/** `shell`: the first start and the search in the top bar. */
const shellModule = (world: WorkforceWorld): OperationTable => {
  const { data, operations, settings } = world;
  return {
    ...firstRunOps(operations, {
      data,
      settings,
      hasRecords: () =>
        data.db
          .prepare(
            "SELECT 1 FROM employee_staff WHERE deleted_at IS NULL LIMIT 1"
          )
          .get() !== undefined,
    }),
    ...searchOps(operations, {
      sources: [
        {
          // By the name, the number, the T.C. number, the phone or the card's number.
          module: EMPLOYEE.module,
          find: (text, limit) =>
            world
              .record(EMPLOYEE.id)
              .list({
                search: text,
                filters: {},
                sort: { field: "name", direction: "asc" },
                offset: 0,
                limit,
              })
              .rows.map((row) => ({
                kind: EMPLOYEE.id,
                id: row.id,
                title: row["name"] as string,
                subtitle: [
                  `Sicil ${row["code"] as string}`,
                  row["department_name"],
                  row["active"] === true ? null : STAFF_STATE.left,
                ]
                  .filter(Boolean)
                  .join(" · "),
              })),
        },
      ],
    }),
  };
};

export { shellModule };
