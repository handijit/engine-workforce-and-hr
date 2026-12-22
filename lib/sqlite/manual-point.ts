import type { PointId } from "@handijitcom/domain-entry-control";

import type { WorkforceWorld } from "./world";

const MANUAL_CODE = "ELLE";

/** The point readings written by hand belong to, made with the first one; it is no reader. */
const manualPoint = ({
  data,
  services: { entry },
}: Pick<WorkforceWorld, "data" | "services">): PointId => {
  const kept = data.db
    .prepare(
      "SELECT id FROM entrycontrol_point WHERE kind = 'manual' AND deleted_at IS NULL"
    )
    .get() as { id: PointId } | undefined;
  return (
    kept?.id ??
    entry.points.save({
      id: null,
      code: MANUAL_CODE,
      name: "Elle kayıt",
      kind: "manual",
      direction: "both",
    }).id
  );
};

export { MANUAL_CODE, manualPoint };
