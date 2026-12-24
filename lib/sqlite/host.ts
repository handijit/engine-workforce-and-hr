import type { DataHost } from "@handijitcom/data/node";
import type { WorkforceProgramDefinition } from "@handijitcom/engine-workforce-and-hr";
import { RECORDS } from "@handijitcom/engine-workforce-and-hr";
import { createEngineDataHost } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  OperationTable,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { WORKFORCE_MIGRATION_CHAIN } from "./chain";
import { attachmentsModule } from "./modules/attachments";
import { attendanceModule } from "./modules/attendance";
import { consentModule } from "./modules/consent";
import { coreModule } from "./modules/core";
import { dashboardModule } from "./modules/dashboard";
import { devicesModule } from "./modules/devices";
import { accrueRights, leaveModule } from "./modules/leave";
import { punchesModule } from "./modules/punches";
import { sampleModule } from "./modules/sample";
import { shellModule } from "./modules/shell";
import { shiftsModule } from "./modules/shifts";
import { staffModule, stopLeavers } from "./modules/staff";
import { timesheetModule } from "./modules/timesheet";
import { transferModule } from "./modules/transfer";
import { registerOutputs } from "./outputs";
import { guardPeriods } from "./period-guard";
import { workforceSample } from "./sample";
import type { SampleClock } from "./sample";
import { ENGINE } from "./schema";
import { createWorld } from "./world";
import type { WorkforceWorld } from "./world";

type WorkforceDataHostOptions = {
  readonly program: WorkforceProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()` of `@handijitcom/print/node`). */
  readonly stylesheet: string;
  /** The sector's data part: its `paket_` tables, its operations, and a sample in place of the engine's. */
  readonly sector?: {
    readonly modules?: readonly EngineModule[];
    readonly operations?: (world: WorkforceWorld) => OperationTable;
    readonly sample?: SampleScript<SampleClock>;
  };
  /** The clock in milliseconds; default `Date.now()`. */
  readonly now?: () => number;
  /**
   * Runs each operation, without the days worked out before and after it: a test's watch. Those are
   * a write of their own, whose queue stays in the file until they are done.
   */
  readonly measure?: <T>(channel: string, work: () => T) => T;
};

/**
 * Brings what is worked out from the rest up to date: before an operation reads it, since the
 * undo stack and the midnight change it too, and after one wrote.
 */
const upkeep = (world: WorkforceWorld): void => {
  world.forgetSettings();
  if (!world.days.isBehind()) return;
  world.data.transaction(() => {
    stopLeavers(world);
    accrueRights(world);
    world.days.settle();
  });
};

/** The operations, each between two of the engine's upkeeps. */
const upkept = (
  world: WorkforceWorld,
  operations: OperationTable,
  measure: NonNullable<WorkforceDataHostOptions["measure"]>
): OperationTable =>
  Object.fromEntries(
    Object.entries(operations).map(([channel, run]) => [
      channel,
      (input?: unknown) => {
        upkeep(world);
        const answer = measure(channel, () => run(input));
        upkeep(world);
        return answer;
      },
    ])
  );

/** The data process's host of a program on the engine, over `data.sqlite`. */
const createWorkforceDataHost = ({
  program,
  stylesheet,
  sector = {},
  now,
  measure = (_channel, work) => work(),
}: WorkforceDataHostOptions): DataHost =>
  createEngineDataHost({
    engine: ENGINE,
    databaseFile: "data.sqlite",
    modules: WORKFORCE_MIGRATION_CHAIN,
    records: RECORDS,
    isModuleOn: program.isModuleOn,
    text: program.text,
    beforeWrite: guardPeriods,
    ...(now === undefined ? {} : { now }),
    ...(sector.modules === undefined
      ? {}
      : { sector: { modules: sector.modules } }),
    operations: (engine) => {
      const world = createWorld(engine, { program, stylesheet });
      const operations = {
        ...coreModule(world),
        ...attachmentsModule(world),
        ...staffModule(world),
        ...devicesModule(world),
        ...punchesModule(world),
        ...shiftsModule(world),
        ...leaveModule(world),
        ...attendanceModule(world),
        ...timesheetModule(world),
        ...consentModule(world),
        ...shellModule(world),
        ...dashboardModule(world),
        ...transferModule(world),
        ...sampleModule(world, sector.sample ?? workforceSample),
        ...sector.operations?.(world),
      };
      registerOutputs(world);
      world.outputs.install();
      return upkept(world, operations, measure);
    },
  });

export type { WorkforceDataHostOptions };
export { createWorkforceDataHost };
