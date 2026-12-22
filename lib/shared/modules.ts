/**
 * The engine's modules (engine document section 2) in their order. A program has a module or it
 * does not, fixed when it is built; nothing in the program switches one.
 */
const MODULE_LIST = [
  "core",
  "attachments",
  "staff",
  "devices",
  "punches",
  "shifts",
  "leave",
  "attendance",
  "timesheet",
  "consent",
  "outputs",
  "dashboard",
  "transfer",
  "sample",
  "shell",
] as const;

type WorkforceModule = (typeof MODULE_LIST)[number];

/** The module a module needs: a program that has the first must have the second. */
const MODULE_NEEDS: Readonly<Record<string, string>> = Object.freeze({
  attachments: "core",
  staff: "core",
  devices: "core",
  punches: "devices",
  shifts: "staff",
  leave: "shifts",
  attendance: "leave",
  timesheet: "attendance",
  consent: "punches",
  dashboard: "core",
});

export type { WorkforceModule };
export { MODULE_LIST, MODULE_NEEDS };
