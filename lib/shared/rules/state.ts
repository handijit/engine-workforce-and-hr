import type { Choice, Tone } from "../types";
import { DAY_MIN, dayStart } from "./clock";
import { BLOCKING_ISSUES } from "./day";
import type { DayStatus, IssueCode } from "./day";
import { WINDOW_AFTER_MIN } from "./punches";

/** What a person's day looks like right now, with its colour (screen document section 2). */
const DAY_STATES = Object.freeze([
  { value: "inside", label: "İçeride", tone: "info" },
  { value: "incomplete", label: "Tek okuma", tone: "warning" },
  { value: "present", label: "Geldi", tone: "success" },
  { value: "accepted", label: "Olduğu gibi kabul edildi", tone: "success" },
  { value: "absent", label: "Gelmedi", tone: "danger" },
  { value: "late", label: "Geç kaldı", tone: "danger" },
  { value: "early", label: "Erken çıktı", tone: "danger" },
  { value: "expected", label: "Bekleniyor", tone: "neutral" },
  { value: "leave", label: "İzinli", tone: "neutral" },
  { value: "holiday", label: "Tatil", tone: "neutral" },
  { value: "weekly_off", label: "Hafta tatili", tone: "neutral" },
  { value: "unplanned", label: "Çalışma düzeni yok", tone: "warning" },
  { value: "not_employed", label: "Çalışmıyor", tone: "neutral" },
  // A day from before the first reading: nobody was away on it.
  { value: "unknown", label: "Kayıt yok", tone: "neutral" },
] as const satisfies readonly (Choice & { readonly tone: Tone })[]);

type DayState = (typeof DAY_STATES)[number]["value"];

/** The issues in the user's words. */
const ISSUES: readonly (Choice & { readonly value: IssueCode })[] =
  Object.freeze([
    { value: "single_punch", label: "Tek okuma" },
    { value: "off_shift", label: "Vardiya dışı okuma" },
    { value: "unknown_order", label: "Giriş ve çıkış sırası uymuyor" },
    { value: "holiday_work", label: "Tatilde çalıştı" },
    { value: "night_over_limit", label: "Gece çalışması 7,5 saati aştı" },
  ]);

/** A worked out day as the state needs it; the moments are wall minutes. */
type StateFacts = {
  readonly day: string;
  readonly status: DayStatus;
  readonly issues: readonly IssueCode[];
  readonly accepted: readonly IssueCode[];
  readonly plannedStart: number | null;
  readonly plannedEnd: number | null;
  readonly lateMin: number;
  readonly earlyMin: number;
  /** The person's last reading that counts is a way in. */
  readonly isInside: boolean;
};

/** Whether nothing more is to come for a day: its shift's window is over, or the day itself. */
const isDayOver = (
  { day, plannedEnd }: Pick<StateFacts, "day" | "plannedEnd">,
  now: number
): boolean =>
  now >
  Math.max(
    dayStart(day) + DAY_MIN,
    plannedEnd === null ? 0 : plannedEnd + WINDOW_AFTER_MIN
  );

/** The issues of a day that still wait for somebody. */
const openIssues = ({
  accepted,
  issues,
}: Pick<StateFacts, "accepted" | "issues">): readonly IssueCode[] =>
  issues.filter(
    (issue) => BLOCKING_ISSUES.includes(issue) && !accepted.includes(issue)
  );

/**
 * Whether a day without readings is still ahead at a moment: its shift has not begun, so it is
 * nobody's absence yet. The one rule of the screens, the totals, the papers and the reports
 * (`workforce_awaited`).
 */
const isAwaited = (
  { plannedStart, status }: Pick<StateFacts, "plannedStart" | "status">,
  now: number
): boolean =>
  status === "absent" && plannedStart !== null && now < plannedStart;

/** What to say of a day at a moment: nobody left early while they are still inside. */
const dayState = (facts: StateFacts, now: number): DayState => {
  const { earlyMin, isInside, lateMin, status } = facts;
  const isOver = isDayOver(facts, now);
  if (isAwaited(facts, now)) return "expected";
  if (status === "incomplete") {
    if (openIssues(facts).length === 0) return "accepted";
    return isInside && !isOver ? "inside" : "incomplete";
  }
  if (status !== "present") return status;
  if (isInside && !isOver) return "inside";
  if (lateMin > 0) return "late";
  if (earlyMin > 0) return "early";
  return facts.accepted.length > 0 ? "accepted" : "present";
};

export type { DayState, StateFacts };
export { DAY_STATES, dayState, isAwaited, isDayOver, ISSUES, openIssues };
