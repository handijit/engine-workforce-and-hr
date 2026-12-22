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
import { coreModule } from "./modules/core";
import { dashboardModule } from "./modules/dashboard";
import { sampleModule } from "./modules/sample";
import { shellModule } from "./modules/shell";
import { transferModule } from "./modules/transfer";
import { ENGINE } from "./schema";
import { createWorld } from "./world";
import type { WorkforceWorld } from "./world";

type WorkforceDataHostOptions = {
  readonly program: WorkforceProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()` of `@handijitcom/print/node`). */
  readonly stylesheet: string;
  /** The sector's data part: its `paket_` tables, its operations and its sample. */
  readonly sector?: {
    readonly modules?: readonly EngineModule[];
    readonly operations?: (world: WorkforceWorld) => OperationTable;
    readonly sample?: SampleScript;
  };
  /** The clock in milliseconds; default `Date.now()`. */
  readonly now?: () => number;
};

const NO_SAMPLE: SampleScript = () => undefined;

/** The data process's host of a program on the engine, over `data.sqlite`. */
const createWorkforceDataHost = ({
  program,
  stylesheet,
  sector = {},
  now,
}: WorkforceDataHostOptions): DataHost =>
  createEngineDataHost({
    engine: ENGINE,
    databaseFile: "data.sqlite",
    modules: WORKFORCE_MIGRATION_CHAIN,
    records: RECORDS,
    isModuleOn: program.isModuleOn,
    text: program.text,
    ...(now === undefined ? {} : { now }),
    ...(sector.modules === undefined
      ? {}
      : { sector: { modules: sector.modules } }),
    operations: (engine) => {
      const world = createWorld(engine, { program, stylesheet });
      const operations = {
        ...coreModule(world),
        ...shellModule(world, { sources: [], hasRecords: () => false }),
        ...dashboardModule(world),
        ...transferModule(world),
        ...sampleModule(world, sector.sample ?? NO_SAMPLE),
        ...sector.operations?.(world),
      };
      world.outputs.install();
      return operations;
    },
  });

export type { WorkforceDataHostOptions };
export { createWorkforceDataHost };
