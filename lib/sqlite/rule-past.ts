import { createStore } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import { shiftDay, workforceError } from "@handijitcom/engine-workforce-and-hr";
import type { SettingKey } from "@handijitcom/engine-workforce-and-hr";
import type { CompanyClock } from "@handijitcom/engine-kit/sqlite";

import { WORKFORCE_TABLE } from "./schema";

/** What holds from a day on: a shift type's hours, a pattern's days, a rule of the timesheet. */
type RuleKind = "shift_type" | "schedule" | "setting";
type Values = Readonly<Record<string, unknown>>;
/** What a rule said up to a day; after the last one it says what its own row does. */
type Held = { readonly until: string; readonly values: Values };

/** What the rules said before they were changed (`readRulePast`). */
type RulePast = {
  /** What a rule said on a day; `now` is what it says after its last change. */
  readonly on: <T extends Values>(
    kind: RuleKind,
    subject: string,
    now: T,
    day: string
  ) => T;
  /** The days a rule changed on, in order: a day before one is worked out as it was then. */
  readonly changes: readonly string[];
};

/** Reads every rule's past once, for a run over many people and days. */
const readRulePast = ({ db }: Pick<DataContext, "db">): RulePast => {
  const held = new Map<string, Held[]>();
  const changes = new Set<string>();
  for (const { kind, subject, until, values_json } of db
    .prepare(
      `SELECT kind, subject, until_on AS until, values_json FROM workforce_rule_past
        WHERE deleted_at IS NULL ORDER BY until_on`
    )
    .all() as {
    kind: string;
    subject: string;
    until: string;
    values_json: string;
  }[]) {
    const key = `${kind}:${subject}`;
    held.set(key, [
      ...(held.get(key) ?? []),
      { until, values: JSON.parse(values_json) as Values },
    ]);
    changes.add(shiftDay(until, 1));
  }
  return {
    on: <T extends Values>(
      kind: RuleKind,
      subject: string,
      now: T,
      day: string
    ): T =>
      (held.get(`${kind}:${subject}`)?.find(({ until }) => day <= until)
        ?.values as T | undefined) ?? now,
    changes: [...changes].sort(),
  };
};

/** The rules a day is worked out by that are no shift's own. */
type DayRules = (day: string) => {
  readonly night: { readonly start: string; readonly end: string };
  readonly dedupMinutes: number;
  readonly needsApproval: boolean;
};

/** The settings a day is worked out by: each keeps what it said before a change. */
const DAY_SETTINGS = [
  "punches.dedupMinutes",
  "attendance.nightStart",
  "attendance.nightEnd",
  "attendance.overtimeNeedsApproval",
] as const satisfies readonly SettingKey[];
const isDaySetting = (key: string): boolean =>
  (DAY_SETTINGS as readonly string[]).includes(key);

/** Reads the settings of each day once, for a run over many people and days. */
const createDayRules = (
  data: Pick<DataContext, "db">,
  setting: <T>(key: SettingKey) => T
): DayRules => {
  const past = readRulePast(data);
  const kept = new Map<string, ReturnType<DayRules>>();
  const on = <T>(key: SettingKey, day: string): T =>
    past.on("setting", key, { value: setting<unknown>(key) }, day).value as T;
  return (day) => {
    const known = kept.get(day);
    if (known !== undefined) return known;
    const rules = {
      night: {
        start: on<string>("attendance.nightStart", day),
        end: on<string>("attendance.nightEnd", day),
      },
      dedupMinutes: on<number>("punches.dedupMinutes", day),
      needsApproval: on<boolean>("attendance.overtimeNeedsApproval", day),
    };
    kept.set(day, rules);
    return rules;
  };
};

type Change = {
  readonly kind: RuleKind;
  readonly subject: string;
  readonly before: Values;
  readonly after: Values;
  /** The first day the change holds on. */
  readonly from: string;
};

const isSame = (a: Values, b: Values): boolean =>
  Object.keys(b).every(
    (key) => JSON.stringify(a[key]) === JSON.stringify(b[key])
  );

/**
 * Keeps what a rule said up to the day before its change. A change taken back to an earlier day
 * puts an end to every one between: from that day on the rule says what it says now.
 */
const keepRulePast = (
  data: DataContext,
  { after, before, from, kind, subject }: Change
): void => {
  if (isSame(before, after)) return;
  const until = shiftDay(from, -1);
  const held = readRulePast(data).on(kind, subject, before, until);
  const store = createStore(data, WORKFORCE_TABLE.rule_past);
  const later = store.list({
    where: "kind = ? AND subject = ? AND until_on >= ?",
    params: [kind, subject, until],
  }) as unknown as { id: string; version: number }[];
  for (const row of later) store.remove(row.id, row.version);
  if (!isSame(held, after))
    store.insert({ kind, subject, until_on: until, values_json: held });
};

/** The day a change holds from as it was asked, today when nothing was said: never a day ahead. */
const validFrom = (
  clock: CompanyClock,
  asked: unknown,
  field: string
): string => {
  const today = clock.today();
  if (asked === undefined) return today;
  if (asked === null || asked === "")
    throw workforceError(
      "INVALID",
      "Hangi günden geçerli olduğunu yazın.",
      field
    );
  if (String(asked) > today)
    throw workforceError("INVALID", "En geç bugün olabilir.", field);
  return String(asked);
};

export type { DayRules };
export { createDayRules, isDaySetting, keepRulePast, readRulePast, validFrom };
