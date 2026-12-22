import { moduleTables, sampleOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { WORKFORCE_MIGRATION_CHAIN } from "../chain";
import type { SampleClock } from "../sample";
import type { WorkforceWorld } from "../world";

/** `sample`: the sector's sample through the engine's own operations, removed row by row. */
const sampleModule = (
  { clock, data, minuteNow, operations, ops, undo }: WorkforceWorld,
  script: SampleScript<SampleClock>
): OperationTable =>
  sampleOps(operations, {
    data,
    script,
    ops,
    registry: moduleTables(WORKFORCE_MIGRATION_CHAIN),
    clock,
    undo,
    extra: { minuteNow },
  });

export { sampleModule };
