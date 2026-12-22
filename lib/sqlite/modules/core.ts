import {
  operation,
  operationTable,
  settingsOps,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { workforceError } from "@handijitcom/engine-workforce-and-hr";
import type { SettingKey } from "@handijitcom/engine-workforce-and-hr";
import { z } from "zod";

import { nothing, time } from "../input";
import type { WorkforceWorld } from "../world";

const whole = (min: number, max: number, unit: string) =>
  z
    .number()
    .int()
    .min(min, `En az ${String(min)} ${unit}.`)
    .max(max, `En çok ${String(max)} ${unit}.`);

/** The rule of each of the engine's settings. */
const SCHEMAS: Readonly<Record<SettingKey, z.ZodType>> = {
  "punches.dedupMinutes": whole(0, 60, "dakika"),
  "attendance.overtimeNeedsApproval": z.boolean(),
  "attendance.nightStart": time,
  "attendance.nightEnd": time,
  "consent.retentionMonths": whole(1, 120, "ay"),
  "devices.silentHours": whole(1, 168, "saat"),
};

/** The rule of a setting's value, by its key; a setting without one keeps any JSON value. */
const schemaOf = (key: string): z.ZodType | undefined =>
  Object.hasOwn(SCHEMAS, key) ? SCHEMAS[key as SettingKey] : undefined;

const outputItem = z.object({
  output: z.string(),
  record: z.string(),
  layout: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
});

/** `core`: the settings, the program's words and the outputs main asks for. */
const coreModule = ({
  operations,
  outputs,
  program,
  settings,
  undo,
}: WorkforceWorld): OperationTable => ({
  ...settingsOps(operations, {
    settings,
    schemaOf,
    terms: program.terms,
  }),
  ...operationTable(operations, "core", {
    /** What Geri al would take back; null when there is nothing. */
    "core.undo.peek": operation({
      input: nothing,
      run: () => undo.peek()?.label ?? null,
    }),
    "core.undo": operation({
      input: nothing,
      write: true,
      run: () => {
        const step = undo.undo();
        if (step === null)
          throw workforceError("NOT_FOUND", "Geri alınacak bir işlem yok.");
        return { label: step.label };
      },
    }),
    "outputs.render": operation({ input: outputItem, run: outputs.render }),
    "outputs.merge": operation({
      input: z.object({ items: z.array(outputItem).min(1) }),
      run: ({ items }) => outputs.merge(items),
    }),
    "outputs.excel": operation({ input: outputItem, run: outputs.excel }),
  }),
});

export { coreModule };
