import { attachmentOps } from "@handijitcom/domain-attachment";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import type { WorkforceWorld } from "../world";

/**
 * `attachments`: the records of the files kept beside a leave, a notice or a person. Main's
 * attachment service keeps the files and asks for these over its own channel.
 */
const attachmentsModule = ({
  program,
  services,
}: WorkforceWorld): OperationTable =>
  program.isModuleOn("attachments")
    ? (attachmentOps(services.attachments) as OperationTable)
    : {};

export { attachmentsModule };
