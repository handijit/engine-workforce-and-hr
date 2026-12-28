import {
  ENGINE_KIT_INTERNAL_CHANNELS,
  ENGINE_KIT_OPERATIONS,
  engineChannels,
} from "@handijitcom/engine-kit";
import type { ChannelAccess } from "@handijitcom/engine-kit";

import { RECORDS, SERVICE_RECORDS } from "./records";

/** The outputs main asks the data process for, never a page. */
const WORKFORCE_OUTPUT_CHANNELS = Object.freeze([
  "outputs.render",
  "outputs.merge",
  "outputs.excel",
] as const);

/** The hand-written operations (engine document section 5.2), each with its access. */
const WORKFORCE_OPERATIONS: Readonly<Record<string, ChannelAccess>> =
  Object.freeze({
    "core.rules.save": "write",
    "core.undo.peek": "read",
    "core.document.choices": "read",
    "core.document.choices.save": "write",
    "core.undo": "write",
    "outputs.keep": "write",
    "staff.credential.issue": "write",
    "staff.credential.replace": "write",
    "staff.credential.stop": "write",
    "staff.leave": "write",
    "staff.return": "write",
    "devices.status": "read",
    "devices.setup": "write",
    "punches.import.preview": "read",
    "punches.import.commit": "write",
    "punches.import.list": "read",
    "punches.import.undo": "write",
    "punches.folder.watch": "write",
    "punches.screen.scan": "write",
    "punches.manual.add": "write",
    "punches.void": "write",
    "punches.void.reverse": "write",
    "punches.list": "read",
    "punches.unknown.list": "read",
    "punches.unknown.assign": "write",
    "shifts.setup": "write",
    "shifts.assign": "write",
    "shifts.override": "write",
    "shifts.plan": "read",
    "shifts.holidays.suggest": "read",
    "shifts.holidays.accept": "write",
    "leave.setup": "write",
    "leave.count": "read",
    "leave.balance": "read",
    "leave.balances": "read",
    "leave.accrue.scan": "write",
    "attendance.rebuild": "write",
    "attendance.day": "read",
    "attendance.staff-day": "read",
    "attendance.month": "read",
    "attendance.issues": "read",
    "attendance.issues.accept": "write",
    "attendance.overtime": "read",
    "attendance.overtime.approve": "write",
    "attendance.limits": "read",
    "timesheet.read": "read",
    "timesheet.approve": "write",
    "timesheet.unlock": "write",
    "timesheet.closed": "read",
    "timesheet.csv": "read",
    "consent.status": "read",
    "consent.notice.record": "write",
    "consent.retention.list": "read",
    "consent.retention.purge": "write",
    "dashboard.bar": "read",
    "dashboard.today": "read",
    "dashboard.report.list": "read",
    "dashboard.report.get": "read",
    "dashboard.report.page": "read",
  });

/** The one channel of the attachments' page service: main answers it, the files are there. */
const ATTACHMENTS_CHANNEL = "attachments:call";

/** Main's own channels: the file and folder pickers and the watched folders. */
const PUNCH_FILE_CHANNELS = Object.freeze({
  /** Opens the file dialog; answers the file as the data process read it. */
  pick: "punches:pick",
  /** Opens the folder dialog for a reader's watched folder. */
  folder: "punches:folder",
  /** Looks at the watched folders now. */
  check: "punches:check",
} as const);

/** What main alone asks the data process for: the attachments' records and the watched folders. */
const WORKFORCE_MAIN_CHANNELS = Object.freeze([
  "attachment-records",
  "punches.import.read",
  "punches.folder.list",
  "punches.folder.take",
] as const);

/** The engine's channels: the records', the shared operations and its own. */
const WORKFORCE_CHANNELS = engineChannels({
  records: [...RECORDS, ...SERVICE_RECORDS],
  operations: { ...ENGINE_KIT_OPERATIONS, ...WORKFORCE_OPERATIONS },
  internal: [
    ...ENGINE_KIT_INTERNAL_CHANNELS,
    ...WORKFORCE_OUTPUT_CHANNELS,
    ...WORKFORCE_MAIN_CHANNELS,
  ],
});

export {
  ATTACHMENTS_CHANNEL,
  PUNCH_FILE_CHANNELS,
  WORKFORCE_CHANNELS,
  WORKFORCE_MAIN_CHANNELS,
  WORKFORCE_OPERATIONS,
  WORKFORCE_OUTPUT_CHANNELS,
};
