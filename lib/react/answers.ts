// What the engine's operations answer, as the screens read it.
import type {
  DayState,
  DayStatus,
  IssueCode,
  LimitWarning,
  PeriodStatus,
  PeriodTotals,
  Tone,
} from "@handijitcom/engine-workforce-and-hr";

/** A person's day (`attendance.day` and the others that list days). */
type DayRow = {
  readonly staff: string;
  readonly name: string;
  readonly code: string;
  readonly department: string | null;
  readonly phone: string | null;
  readonly day: string;
  readonly shift: string | null;
  readonly plannedStart: string | null;
  readonly plannedEnd: string | null;
  readonly firstIn: string | null;
  readonly lastOut: string | null;
  readonly workedMin: number;
  readonly lateMin: number;
  readonly earlyMin: number;
  readonly overtimeMin: number;
  readonly countedOvertimeMin: number;
  readonly approvedMin: number | null;
  readonly nightMin: number;
  readonly status: DayStatus;
  readonly dayCode: string;
  readonly state: DayState;
  readonly issues: readonly IssueCode[];
  readonly accepted: readonly IssueCode[];
  readonly open: readonly IssueCode[];
  readonly note: string;
};

/** `attendance.staff-day`. */
type StaffDay = {
  readonly row: DayRow;
  /** The ids of the day's own readings, a night's morning after included. */
  readonly punches: readonly string[];
  readonly holiday: string | null;
  readonly leaves: readonly { readonly id: string; readonly name: string }[];
  readonly isOverridden: boolean;
  readonly isClosed: boolean;
};

/** A reading (`punches.list`). */
type PunchRow = {
  readonly id: string;
  readonly day: string;
  readonly time: string;
  readonly reader: string;
  readonly way: "in" | "out";
  readonly source: "live" | "file" | "manual";
  readonly state: "counted" | "repeat" | "void" | "denied";
  readonly reason: string;
  readonly voidReason: string;
};

/** `attendance.month`. */
type StaffMonth = {
  readonly days: readonly DayRow[];
  readonly totals: PeriodTotals;
  readonly isClosed: boolean;
  /** The days up to today nothing is known of: they are opened to write a reading. */
  readonly empty: readonly string[];
};

/** A card nobody holds (`punches.unknown.list`). */
type UnknownCard = {
  readonly code: string;
  readonly count: number;
  readonly firstAt: string;
  readonly lastAt: string;
  readonly readers: string;
  /** Why its readings are not its holder's; empty for a card nobody holds. */
  readonly why: string;
};

/** `devices.status`. */
type ReaderStatus = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly kind: "card_terminal" | "qr_terminal" | "screen";
  readonly direction: string;
  readonly active: boolean;
  readonly state: "unused" | "error" | "waiting" | "silent" | "current";
  readonly lastPassAt: string | null;
  readonly lastImportAt: string | null;
  readonly folder: string;
  readonly error: string;
};

/** What a file brings (`punches.import.preview` and `.commit`). */
type PunchCount = {
  readonly rows: number;
  readonly added: number;
  readonly duplicates: number;
  readonly unknown: number;
  readonly closed: number;
  readonly errorCount: number;
  readonly errors: readonly {
    readonly row: number;
    readonly message: string;
  }[];
  readonly unknownCodeCount: number;
  readonly unknownCodes: readonly {
    readonly code: string;
    readonly count: number;
  }[];
};

/** `leave.balance`, and a row of `leave.balances`. */
type Balance = {
  readonly right: number;
  readonly used: number;
  readonly left: number;
  readonly next: { readonly accruedOn: string; readonly days: number };
};
type BalanceRow = Balance & {
  readonly seniorityFrom: string;
  readonly staff: string;
  readonly name: string;
  readonly code: string;
  readonly department: string | null;
};

/** `leave.leave`. */
type LeaveRow = {
  readonly id: string;
  readonly version: number;
  readonly staff: string;
  readonly staff_name: string;
  readonly department_name: string | null;
  readonly type: string;
  readonly type_name: string;
  readonly starts_on: string;
  readonly ends_on: string;
  readonly unit: "day" | "hour";
  readonly from_time: string | null;
  readonly to_time: string | null;
  readonly work_days: number;
  readonly minutes: number | null;
  readonly note: string | null;
  readonly lacks_document: boolean;
};

/** `staff.employee`. */
type StaffRow = {
  readonly id: string;
  readonly version: number;
  /** Set on a removed person whose readings, leaves or months still stand: only read. */
  readonly deleted_at: string | null;
  readonly name: string;
  readonly code: string;
  readonly tckn: string | null;
  readonly birth_date: string | null;
  readonly department_name: string | null;
  readonly title: string | null;
  readonly phone: string | null;
  readonly hired_on: string;
  readonly left_on: string | null;
  readonly weekly_hours: number;
  readonly leave_seniority_from: string | null;
  readonly note: string | null;
  readonly method: string | null;
  readonly schedule: string | null;
  readonly schedule_name: string | null;
  readonly leave_balance: number | null;
  readonly active: boolean;
};

/** `staff.credential`. */
type CardRow = {
  readonly id: string;
  readonly version: number;
  readonly kind: "card" | "qr";
  readonly code: string;
  readonly state: "active" | "lost" | "passive";
  readonly label: string | null;
  readonly given_on: string;
};

/** `timesheet.read`. */
type Timesheet = {
  readonly period: string;
  readonly title: string;
  readonly status: PeriodStatus;
  readonly approvedAt: string | null;
  readonly isOver: boolean;
  /** Somebody worked here that month, whichever department is shown. */
  readonly hasStaff: boolean;
  readonly openIssues: number;
  readonly days: readonly string[];
  readonly rows: readonly {
    readonly staff: string;
    readonly name: string;
    readonly code: string;
    readonly department: string | null;
    readonly days: readonly string[];
    readonly totals: PeriodTotals;
  }[];
  readonly letters: readonly {
    readonly letter: string;
    readonly name: string;
  }[];
};

/** `dashboard.today`. */
type Today = {
  readonly day: string;
  readonly counts: Readonly<Record<string, number>>;
  readonly items: readonly {
    readonly group: string;
    readonly id: string;
    readonly record: string;
    readonly title: string;
    readonly text: string;
    readonly tone: Extract<Tone, "danger" | "warning" | "info">;
  }[];
  readonly readers: readonly ReaderStatus[];
};

/** A person's limit passed or near (`attendance.limits`). */
type Limit = LimitWarning & {
  readonly staff: string;
  readonly name: string;
};

export type {
  Balance,
  BalanceRow,
  CardRow,
  DayRow,
  LeaveRow,
  Limit,
  PunchCount,
  PunchRow,
  ReaderStatus,
  StaffDay,
  StaffMonth,
  StaffRow,
  Timesheet,
  Today,
  UnknownCard,
};
