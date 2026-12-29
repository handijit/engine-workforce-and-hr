import type { SettingsSectionId } from "@handijitcom/app-kit/react";

/** Giriş çıkış: whose days are listed; `came` and `leave` are Bugün's boxes over every day. */
type DayTab = "late" | "early" | "absent" | "inside" | "all" | "came" | "leave";
type AttendanceTab = DayTab | "files";
type IssuesTab = "single_punch" | "off_shift" | "unknown" | "all";
type StaffTab = "active" | "left" | "all" | "departments" | "privacy";
type StaffPageTab =
  "summary" | "calendar" | "punches" | "leaves" | "cards" | "privacy";
type SchedulesTab = "patterns" | "people" | "overrides" | "holidays" | "shifts";
type LeavesTab = "month" | "next" | "balances" | "all" | "types";
type TimesheetTab = "sheet" | "rules";

/** Every screen of the program: one route per screen, a record's page carries its id. */
type Route =
  | { readonly view: "today" }
  | {
      readonly view: "attendance";
      readonly tab?: AttendanceTab;
      /** `today`: whichever day it is when it is looked at. */
      readonly day?: string;
    }
  | { readonly view: "punch-import" }
  | { readonly view: "issues"; readonly tab?: IssuesTab }
  | { readonly view: "staff-list"; readonly tab?: StaffTab }
  | {
      readonly view: "staff";
      readonly id: string;
      readonly tab?: StaffPageTab;
      /** The month its calendar opens with. */
      readonly period?: string;
    }
  | {
      readonly view: "schedules";
      readonly tab?: SchedulesTab;
      /** The year whose official holidays are asked about at once. */
      readonly year?: number;
    }
  | { readonly view: "schedule"; readonly id: string | null }
  | { readonly view: "leaves"; readonly tab?: LeavesTab }
  | {
      readonly view: "timesheet";
      readonly tab?: TimesheetTab;
      readonly period?: string;
    }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSectionId };

export type {
  AttendanceTab,
  DayTab,
  IssuesTab,
  LeavesTab,
  Route,
  SchedulesTab,
  StaffPageTab,
  StaffTab,
  TimesheetTab,
};
