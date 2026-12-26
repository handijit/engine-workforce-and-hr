import type { JsonValue } from "@handijitcom/data";
import {
  DOCUMENT_CHOICE_CHANNELS,
  documentChoiceOps,
} from "@handijitcom/doc-template/sqlite";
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
import { isDaySetting, validFrom } from "../rule-past";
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
const coreModule = (world: WorkforceWorld): OperationTable => {
  const { clock, operations, outputs, program, saveSetting, settings, undo } =
    world;
  return {
    ...settingsOps(operations, {
      settings,
      schemaOf,
      terms: program.terms,
    }),
    ...operationTable(operations, "core", {
      // Ayarlar's document choices (app-kit's section), over every document of the program.
      [DOCUMENT_CHOICE_CHANNELS.get]: operation({
        input: nothing,
        run: documentChoiceOps(outputs).get,
      }),
      [DOCUMENT_CHOICE_CHANNELS.save]: operation({
        input: z.unknown(),
        undo: "Belge seçenekleri değişti",
        run: documentChoiceOps(outputs).save,
      }),
      /** The timesheet's rules, all from one day on (Puantaj › Kurallar). */
      "core.rules.save": operation({
        input: z.object({
          from: z.unknown().optional(),
          rules: z
            .array(
              z.object({
                key: z.string().refine(isDaySetting),
                value: z.unknown(),
                version: z.number().int().optional(),
              })
            )
            .min(1),
        }),
        undo: "Puantaj kuralları değişti",
        run: ({ from: asked, rules }) => {
          const from = validFrom(clock, asked, "from");
          for (const { key, value, version } of rules) {
            const read = SCHEMAS[key as SettingKey].safeParse(value);
            if (!read.success)
              throw workforceError(
                "INVALID",
                read.error.issues[0]?.message as string,
                key
              );
            saveSetting(key, read.data as JsonValue, {
              from,
              ...(version === undefined ? {} : { version }),
            });
          }
          return {};
        },
      }),
      /** The step Geri al would take back now, by its number; null when there is none. */
      "core.undo.peek": operation({
        input: nothing,
        run: () => {
          const step = undo.peek();
          return step === null ? null : { step: step.to, label: step.label };
        },
      }),
      // `step` is the one the message offered: what was written after it is not taken back for it.
      "core.undo": operation({
        input: z.object({ step: z.number().int() }),
        write: true,
        run: ({ step: asked }) => {
          const step = undo.peek();
          if (step?.to !== asked)
            throw workforceError(
              "WRONG_STATUS",
              "Ardından başka bir değişiklik yapıldı; bu işlem artık geri alınmaz."
            );
          undo.undo();
          return { label: step.label };
        },
      }),
      // A paper only looked at follows its record; `outputs.keep` keeps the one handed out.
      "outputs.render": operation({
        input: outputItem,
        run: (item) => outputs.render(item, { keep: false }),
      }),
      "outputs.merge": operation({
        input: z.object({ items: z.array(outputItem).min(1) }),
        run: ({ items }) => outputs.merge(items, { keep: false }),
      }),
      "outputs.keep": operation({
        input: z.object({ items: z.array(outputItem).min(1) }),
        write: true,
        run: ({ items }) => {
          outputs.merge(items);
        },
      }),
      "outputs.excel": operation({ input: outputItem, run: outputs.excel }),
    }),
  };
};

export { coreModule };
