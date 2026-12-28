import { searchText } from "@handijitcom/data";
import type { JsonValue } from "@handijitcom/data";
import type { DataContext } from "@handijitcom/data/sqlite";
import type { Outputs } from "@handijitcom/doc-template/sqlite";
import {
  createDocTemplateStore,
  createOutputs,
} from "@handijitcom/doc-template/sqlite";
import { serviceRecordOps } from "@handijitcom/engine-kit";
import type {
  FieldMap,
  RecordDefinition,
  RecordService,
} from "@handijitcom/engine-kit";
import type {
  DayStatus,
  SettingKey,
  WorkforceProgramDefinition,
} from "@handijitcom/engine-workforce-and-hr";
import {
  isAwaited,
  isDayOver,
  minuteOf,
  nextRight,
  SETTING_DEFAULTS,
} from "@handijitcom/engine-workforce-and-hr";
import {
  companyLetterhead,
  createCompanyClock,
  createSettingStore,
} from "@handijitcom/engine-kit/sqlite";
import type {
  CompanyClock,
  EngineWorld,
  OperationTable,
  OperationWorld,
  SettingStore,
} from "@handijitcom/engine-kit/sqlite";

import { sortKeyTr } from "@handijitcom/tr";

import { watchDays } from "./day-queue";
import { createDays } from "./days";
import type { Days } from "./days";
import { createHooks } from "./hooks";
import type { WorkforceHooks } from "./hooks";
import { createPeriods } from "./periods";
import type { Periods } from "./periods";
import { createDayRules, isDaySetting, keepRulePast } from "./rule-past";
import { SETTING_TABLE } from "./schema";
import { createServices } from "./services";
import type { WorkforceServices } from "./services";

/** What a world is made with. */
type WorldOptions = {
  readonly program: WorkforceProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()`). */
  readonly stylesheet: string;
};

/** One open file's services (`createWorld`). */
type WorkforceWorld = EngineWorld & {
  readonly program: WorkforceProgramDefinition;
  readonly data: DataContext;
  readonly operations: OperationWorld;
  readonly clock: CompanyClock;
  /** Now as a wall minute of the company's clock. */
  readonly minuteNow: () => number;
  readonly settings: SettingStore;
  /** Keeps a setting; one a day is worked out by holds from a day on, today unless said. */
  readonly saveSetting: (
    key: string,
    value: JsonValue,
    options: { readonly from?: string; readonly version?: number }
  ) => number;
  /** A setting's value, its default until the user changes it. */
  readonly setting: <T = number>(key: SettingKey) => T;
  /** Reads the settings again: an operation begins or has written. */
  readonly forgetSettings: () => void;
  readonly outputs: Outputs;
  /** The domain packages' services. */
  readonly services: WorkforceServices;
  readonly hooks: WorkforceHooks;
  /** The approved and locked months. */
  readonly periods: Periods;
  /** The days worked out from the readings. */
  readonly days: Days;
  /**
   * A record's channels over the service that keeps it, known from then on to the records that
   * refer to it.
   */
  readonly bridge: <F extends FieldMap>(
    definition: RecordDefinition<F>,
    service: RecordService
  ) => OperationTable;
  /** The service of a record a module bridged. */
  readonly record: (id: string) => RecordService;
};

/**
 * One open file's services, made once and handed to every module: engine-kit's world, the
 * company's clock, the settings, the outputs, the domain packages and the days.
 */
const createWorld = (
  engine: EngineWorld,
  { program, stylesheet }: WorldOptions
): WorkforceWorld => {
  const { context, undo } = engine;
  const { data, transaction } = context;
  const records = new Map<string, RecordService>();
  const operations: OperationWorld = {
    isModuleOn: program.isModuleOn,
    track: undo.track,
    transaction,
  };
  const clock = createCompanyClock(data);
  const stored = createSettingStore(data, {
    table: SETTING_TABLE,
    defaults: SETTING_DEFAULTS,
  });
  const saveSetting: WorkforceWorld["saveSetting"] = (
    key,
    value,
    { from = clock.today(), version }
  ) => {
    if (isDaySetting(key))
      keepRulePast(data, {
        kind: "setting",
        subject: key,
        before: { value: stored.read(key) },
        after: { value },
        from,
      });
    return stored.save(key, value, version);
  };
  // A setting a day is worked out by holds from today when nothing else is said.
  const settings: SettingStore = {
    ...stored,
    save: (key, value, version) =>
      saveSetting(key, value, version === undefined ? {} : { version }),
  };
  // Kept through one operation: a file's import asks for the same one at every row.
  const kept = new Map<SettingKey, unknown>();
  const setting: WorkforceWorld["setting"] = <T>(key: SettingKey) => {
    if (!kept.has(key)) kept.set(key, settings.read(key));
    return kept.get(key) as T;
  };
  const periods = createPeriods(data);
  watchDays(data.db);
  // A list's words are found and ordered the Turkish way, whatever their case.
  const pure = { deterministic: true } as const;
  engine.db.raw.function("workforce_fold", pure, (text) =>
    searchText(String(text))
  );
  engine.db.raw.function("workforce_order", pure, (text) =>
    sortKeyTr(String(text))
  );
  engine.db.raw.function(
    "workforce_next_right",
    (from) => nextRight(String(from), null, clock.today()).accruedOn
  );
  const minuteNow = (): number => minuteOf(clock.now());
  engine.db.raw.function("workforce_awaited", (status, plannedStart) =>
    isAwaited(
      {
        status: status as DayStatus,
        plannedStart:
          plannedStart === null ? null : minuteOf(String(plannedStart)),
      },
      minuteNow()
    )
      ? 1
      : 0
  );
  engine.db.raw.function("workforce_day_over", (day, plannedEnd) =>
    isDayOver(
      {
        day: String(day),
        plannedEnd: plannedEnd === null ? null : minuteOf(String(plannedEnd)),
      },
      minuteNow()
    )
      ? 1
      : 0
  );
  return {
    ...engine,
    program,
    data,
    operations,
    clock,
    minuteNow,
    settings,
    saveSetting,
    setting,
    forgetSettings: () => {
      kept.clear();
    },
    outputs: createOutputs({
      data,
      store: createDocTemplateStore(data),
      company: () => companyLetterhead(data),
      stylesheet,
    }),
    services: createServices(context, clock, () =>
      setting("punches.dedupMinutes")
    ),
    hooks: createHooks(),
    periods,
    days: createDays(data, {
      clock,
      periods,
      rules: () => createDayRules(data, setting),
    }),
    bridge: (definition, service) => {
      records.set(definition.id, service);
      return serviceRecordOps(definition, service, {
        track: undo.track,
        isModuleOn: program.isModuleOn,
        text: program.text,
        transaction,
        batches: engine.serviceImports,
        refs: (record) => records.get(record),
      });
    },
    record: (id) => records.get(id) as RecordService,
  };
};

export type { WorkforceWorld, WorldOptions };
export { createWorld };
