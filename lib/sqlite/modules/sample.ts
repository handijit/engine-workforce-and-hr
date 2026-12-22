import { SAMPLE_CHANNELS } from "@handijitcom/engine-kit";
import { moduleTables, sampleOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { WORKFORCE_MIGRATION_CHAIN } from "../chain";
import type { SampleClock } from "../sample";
import { keepWhatIsUsed } from "../sample-kept";
import type { WorkforceWorld } from "../world";

/** `sample`: the sector's sample through the engine's own operations, removed row by row but for what the company used. */
const sampleModule = (
  { clock, data, minuteNow, operations, ops, undo }: WorkforceWorld,
  script: SampleScript<SampleClock>
): OperationTable => {
  const registry = moduleTables(WORKFORCE_MIGRATION_CHAIN);
  const sample = sampleOps(operations, {
    data,
    script,
    ops,
    registry,
    clock,
    undo,
    extra: { minuteNow },
  });
  const clear = sample[SAMPLE_CHANNELS.clear] as OperationTable[string];
  return {
    ...sample,
    [SAMPLE_CHANNELS.clear]: (input) =>
      data.transaction(() => {
        keepWhatIsUsed(data, registry);
        return clear(input);
      }),
  };
};

export { sampleModule };
