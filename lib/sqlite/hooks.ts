/** Something that waits on Bugün: a line with what it opens. */
type TodayItem = {
  /** What kind of thing it is; the page knows what each opens. */
  readonly group:
    | "issues"
    | "unknown"
    | "reader"
    | "folder"
    | "period"
    | "limit"
    | "holidays"
    | "retention"
    | "schedule";
  readonly id: string;
  /** The record it opens, when it is about one. */
  readonly record: string;
  readonly title: string;
  readonly text: string;
  readonly tone: "danger" | "warning" | "info";
};

/** What the modules add to Bugün, each in its own turn (engine document section 2). */
type WorkforceHooks = {
  readonly todayItems: ((today: string) => readonly TodayItem[])[];
};

const createHooks = (): WorkforceHooks => ({ todayItems: [] });

export type { TodayItem, WorkforceHooks };
export { createHooks };
