import { ACCESS_MODULE } from "@handijitcom/access/sqlite";
import { DOC_TEMPLATE_MODULE } from "@handijitcom/doc-template/sqlite";
import { ATTACHMENT_MODULE } from "@handijitcom/domain-attachment/sqlite";
import { CUSTOM_FIELD_MODULE } from "@handijitcom/domain-custom-field/sqlite";
import { EMPLOYEE_MODULE } from "@handijitcom/domain-employee/sqlite";
import { ENTRY_CONTROL_MODULE } from "@handijitcom/domain-entry-control/sqlite";
import { PARTY_MODULE } from "@handijitcom/domain-party/sqlite";
import { REMINDER_MODULE } from "@handijitcom/domain-reminder/sqlite";
import { defineEngineModule } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  EngineModuleSpec,
} from "@handijitcom/engine-kit/sqlite";
import { PRINT_MODULE } from "@handijitcom/print/sqlite";
import { REPORT_MODULE } from "@handijitcom/report/sqlite";

import {
  ENGINE,
  WORKFORCE_PAST_SQL,
  WORKFORCE_RULES_SQL,
  WORKFORCE_SCHEMA_V1_SQL,
  WORKFORCE_START_SQL,
  WORKFORCE_TABLES,
} from "./schema";

/** The packages' tables, in the engine document's order (section 3.3). */
const PACKAGE_MODULES: readonly EngineModuleSpec[] = [
  ACCESS_MODULE,
  PRINT_MODULE,
  REPORT_MODULE,
  DOC_TEMPLATE_MODULE,
  PARTY_MODULE,
  CUSTOM_FIELD_MODULE,
  ATTACHMENT_MODULE,
  REMINDER_MODULE,
  EMPLOYEE_MODULE,
  ENTRY_CONTROL_MODULE,
];

/** The engine's own module. */
const WORKFORCE_MODULE: EngineModule = defineEngineModule({
  name: ENGINE.name,
  layer: "engine",
  tables: WORKFORCE_TABLES,
  steps: [
    WORKFORCE_SCHEMA_V1_SQL,
    // A half holiday's work had too short a break: the open months' are worked out again.
    `INSERT OR IGNORE INTO workforce_day_queue (staff_id, from_day, to_day)
      SELECT '', day, day FROM workforce_holiday WHERE kind = 'half_day' AND deleted_at IS NULL`,
    WORKFORCE_PAST_SQL,
    WORKFORCE_RULES_SQL,
    WORKFORCE_START_SQL,
  ],
});

/** The migration chain (engine document section 3.3): it only ever grows. */
const WORKFORCE_MIGRATION_CHAIN: readonly EngineModule[] = Object.freeze([
  ...PACKAGE_MODULES.map((module) => defineEngineModule(module)),
  WORKFORCE_MODULE,
]);

export { WORKFORCE_MIGRATION_CHAIN, WORKFORCE_MODULE };
