import type { LICENSE_SECTION } from "@handijitcom/app-kit/program-react";

/** Ayarlar's sections. */
type SettingsSection =
  | "company"
  | "readers"
  | "shifts"
  | "leave-types"
  | "departments"
  | "rules"
  | "privacy"
  | "import"
  | "sample"
  | "backup"
  | typeof LICENSE_SECTION;

/** Giriş çıkış: whose days are listed; `came` and `leave` are Bugün's boxes over every day. */
type DayTab = "late" | "early" | "absent" | "inside" | "all" | "came" | "leave";
type IssuesTab = "single_punch" | "off_shift" | "unknown" | "all";
type StaffTab = "active" | "left" | "all";
type StaffPageTab =
  "summary" | "calendar" | "punches" | "leaves" | "cards" | "privacy";
type SchedulesTab = "patterns" | "people" | "overrides" | "holidays";
type LeavesTab = "month" | "next" | "balances" | "all";

/** Every screen of the program: one route per screen, a record's page carries its id. */
type Route =
  | { readonly view: "today" }
  | {
      readonly view: "attendance";
      readonly tab?: DayTab;
      readonly day?: string;
    }
  | { readonly view: "punch-import" }
  | { readonly view: "issues"; readonly tab?: IssuesTab }
  | { readonly view: "staff-list"; readonly tab?: StaffTab }
  | {
      readonly view: "staff";
      readonly id: string;
      readonly tab?: StaffPageTab;
    }
  | { readonly view: "schedules"; readonly tab?: SchedulesTab }
  | { readonly view: "schedule"; readonly id: string | null }
  | { readonly view: "leaves"; readonly tab?: LeavesTab }
  | { readonly view: "timesheet"; readonly period?: string }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSection };

export type {
  DayTab,
  IssuesTab,
  LeavesTab,
  Route,
  SchedulesTab,
  SettingsSection,
  StaffPageTab,
  StaffTab,
};
