import type { DataContext } from "@handijitcom/data/sqlite";
import type { CompanyClock } from "@handijitcom/engine-kit/sqlite";
import {
  calculateDay,
  dayOf,
  dayStart,
  countedPunches,
  daysIn,
  instantOf,
  minuteOf,
  NOTHING,
  periodDays,
  periodOf,
  shiftDay,
} from "@handijitcom/engine-workforce-and-hr";
import type {
  DayLeave,
  DayResult,
  Punch,
} from "@handijitcom/engine-workforce-and-hr";

import { createEmployments, worksOn } from "./employment";
import type { Employment } from "./employment";
import type { Periods } from "./periods";
import { readPlans } from "./planner";
import type { Plans } from "./planner";
import type { DayRules } from "./rule-past";
import { saysStart, STAFF_TYPE } from "./services";

type Range = { from: string; to: string };

/** What a settling did: the rows it wrote. */
type Settled = { readonly days: number };

/** The days worked out from the rest of the file (`workforce_day`). */
type Days = {
  /** Whether a write, or a new day, waits to be worked out. */
  readonly isBehind: () => boolean;
  /** Works out every day a write touched since the last time, and the days that came meanwhile. */
  readonly settle: () => Settled;
  /** Works a range out again for some people, or for everybody. */
  readonly rebuild: (
    staffIds: readonly string[] | null,
    from: string,
    to: string
  ) => Settled;
};

/** Ranges in order, those that touch joined. */
const joined = (ranges: readonly Range[]): Range[] => {
  const result: Range[] = [];
  for (const range of [...ranges].sort((a, b) => (a.from < b.from ? -1 : 1))) {
    const last = result.at(-1);
    if (last !== undefined && range.from <= shiftDay(last.to, 1)) {
      if (range.to > last.to) last.to = range.to;
    } else result.push({ ...range });
  }
  return result;
};

/** A range without the days of the closed months. */
const openParts = ({ from, to }: Range, closed: readonly string[]): Range[] => {
  const parts: Range[] = [];
  let start = from;
  for (const period of closed) {
    const month = periodDays(period);
    if (month.to < start || month.from > to) continue;
    if (month.from > start)
      parts.push({ from: start, to: shiftDay(month.from, -1) });
    start = shiftDay(month.to, 1);
  }
  if (start <= to) parts.push({ from: start, to });
  return parts;
};

type StaffRow = {
  id: string;
  night_consent: number | null;
};
type LeaveRow = {
  starts_on: string;
  ends_on: string;
  from_time: string | null;
  to_time: string | null;
  day_code: string;
  annual: number;
};
type PassRow = {
  id: string;
  point_id: string;
  passed_at: string;
  direction: "in" | "out";
  isDirected: number;
};

/** The readings of a person that were not taken back, in time order (section 5.2). */
const createPunchReader = ({
  db,
}: DataContext): ((staffId: string, from: string, to: string) => Punch[]) => {
  const passes = db.prepare(
    `SELECT p.id, p.point_id, p.passed_at, p.direction,
        p.source = 'manual' OR o.direction <> 'both' AS isDirected
      FROM entrycontrol_pass p JOIN entrycontrol_point o ON o.id = p.point_id
      WHERE p.subject_type = '${STAFF_TYPE}' AND p.subject_id = ?
        AND p.passed_at >= ? AND p.passed_at < ? AND p.decision = 'allow'
        AND p.reversed_by IS NULL AND p.reverses_id IS NULL AND p.deleted_at IS NULL
      ORDER BY p.passed_at, p.id`
  );
  return (staffId, from, to) =>
    (
      passes.all(
        staffId,
        instantOf(dayStart(from)),
        instantOf(dayStart(shiftDay(to, 1)))
      ) as PassRow[]
    ).map(({ direction, id, isDirected, passed_at, point_id }) => ({
      id,
      at: minuteOf(passed_at),
      pointId: point_id,
      way: isDirected === 1 ? direction : null,
    }));
};

type DaysOptions = {
  readonly clock: CompanyClock;
  readonly periods: Periods;
  /** The settings as they were on each day (`createDayRules`). */
  readonly rules: () => DayRules;
};

const createDays = (
  data: DataContext,
  { clock, periods, rules }: DaysOptions
): Days => {
  const { db } = data;
  const punchesOf = createPunchReader(data);
  const employments = createEmployments(db);
  const everybody = db.prepare(
    `SELECT s.id, t.night_consent
      FROM employee_staff s
      LEFT JOIN workforce_staff_terms t ON t.staff_id = s.id AND t.deleted_at IS NULL
      WHERE s.deleted_at IS NULL`
  );
  const leaves = db.prepare(
    `SELECT l.starts_on, l.ends_on, l.from_time, l.to_time, t.day_code, t.annual
      FROM workforce_leave l JOIN workforce_leave_type t ON t.id = l.leave_type_id
      WHERE l.staff_id = ? AND l.ends_on >= ? AND l.starts_on <= ? AND l.deleted_at IS NULL
      ORDER BY l.starts_on, l.from_time`
  );
  const clear = db.prepare(
    "DELETE FROM workforce_day WHERE staff_id = ? AND day BETWEEN ? AND ?"
  );
  const write = db.prepare(
    `INSERT INTO workforce_day (staff_id, day, shift_type_id, planned_start, planned_end, first_in,
        last_out, worked_min, late_min, early_min, missing_min, overtime_min, night_min, status,
        day_code, issues_json, computed_at, needs_approval)
      VALUES (${Array.from({ length: 18 }, () => "?").join(", ")})`
  );
  // The first day the file knows about: the first reading of a reader (`saysStart`), or the day the
  // file was made. A pattern given from a day of hire years back says nothing about those years.
  const firstDay = db.prepare(
    `SELECT min(
        coalesce((SELECT p.passed_at FROM entrycontrol_pass p
          WHERE ${saysStart("p")} AND p.reversed_by IS NULL
          ORDER BY p.passed_at LIMIT 1), '9999'),
        coalesce((SELECT min(created_at) FROM data_company), '9999')) AS at`
  );
  /** A person's own first reading: one by hand may be of a day before the file's first. */
  const ownFirst = db.prepare(
    `SELECT passed_at AS at FROM entrycontrol_pass WHERE subject_type = '${STAFF_TYPE}'
      AND subject_id = ? AND reversed_by IS NULL AND reverses_id IS NULL AND deleted_at IS NULL
      ORDER BY passed_at LIMIT 1`
  );
  const lastDay = db.prepare(
    "SELECT max(day) AS day FROM workforce_day WHERE day <= ?"
  );
  const aheadDays = db.prepare(
    "SELECT DISTINCT day FROM workforce_day WHERE day > ? ORDER BY day"
  );
  const clearDay = db.prepare("DELETE FROM workforce_day WHERE day = ?");
  const waitFor = db.prepare(
    "INSERT OR IGNORE INTO workforce_day_queue (staff_id, from_day, to_day) VALUES ('', ?, ?)"
  );
  // A change of a day may move the readings of its neighbours, so tomorrow's is today's work; a
  // later one waits for its day.
  const queued = db.prepare(
    "SELECT staff_id, from_day, to_day FROM workforce_day_queue WHERE from_day <= ?"
  );
  const forget = db.prepare(
    "DELETE FROM workforce_day_queue WHERE from_day <= ?"
  );
  const instant = (minute: number | null): string | null =>
    minute === null ? null : instantOf(minute);

  const writeDay = (
    staffId: string,
    result: DayResult,
    at: string,
    needsApproval: boolean
  ): void => {
    write.run(
      staffId,
      result.day,
      result.shiftTypeId,
      instant(result.plannedStart),
      instant(result.plannedEnd),
      instant(result.firstIn),
      instant(result.lastOut),
      result.workedMin,
      result.lateMin,
      result.earlyMin,
      result.missingMin,
      result.overtimeMin,
      result.nightMin,
      result.status,
      result.dayCode,
      JSON.stringify(result.issues),
      at,
      needsApproval ? 1 : 0
    );
  };

  /** One person's range, worked out from what the file holds now. */
  const work = (
    person: StaffRow,
    { from, to }: Range,
    {
      at,
      first,
      plans,
      ruleOf,
      stays,
    }: {
      plans: Plans;
      ruleOf: DayRules;
      first: string;
      at: string;
      stays: readonly Employment[];
    }
  ): number => {
    const { planOf, split } = plans.of(person.id);
    // A reading of the day before or after may belong to a day of the range.
    const punches = countedPunches(
      punchesOf(person.id, shiftDay(from, -1), shiftDay(to, 1)),
      split,
      (day) => ruleOf(day).dedupMinutes
    );
    const away = leaves.all(person.id, from, to) as LeaveRow[];
    const days = daysIn(from, to);
    for (const day of days) {
      const { needsApproval, night } = ruleOf(day);
      const result = calculateDay({
        day,
        isEmployed: worksOn(stays, day),
        plan: planOf(day),
        holiday: plans.holidayOf(day),
        leaves: away
          .filter(
            ({ ends_on, starts_on }) => starts_on <= day && day <= ends_on
          )
          .map(({ annual, day_code, from_time, to_time }): DayLeave => ({
            dayCode: day_code,
            isAnnual: annual === 1,
            hours:
              from_time === null
                ? null
                : { from: from_time, to: to_time as string },
          })),
        punches: punches.get(day) ?? NOTHING,
        night,
        hasNightConsent: person.night_consent === 1,
      });
      // Nobody was away on a day the file did not know yet; of the months before it, only what
      // was read by hand is known.
      const isKnown =
        day < `${periodOf(first)}-01`
          ? result.status === "present" ||
            result.status === "incomplete" ||
            result.issues.length > 0
          : day >= first || result.status !== "absent";
      if (isKnown) writeDay(person.id, result, at, needsApproval);
    }
    return days.length;
  };

  /** The open days after today, while a moment of an earlier day is written (`clock.at`). */
  const daysAhead = (today: string): readonly string[] => {
    const days = aheadDays.all(today) as { day: string }[];
    if (days.length === 0) return [];
    const closed = new Set(periods.closed());
    return days
      .map(({ day }) => day)
      .filter((day) => !closed.has(periodOf(day)));
  };

  /**
   * Takes the days after today out of the file, for everybody at once, and notes them: each is
   * worked out again when it comes. Left in, a day would be missing for those it was cleared for,
   * and wrong for the others.
   */
  const dropAhead = (today: string): void => {
    const ahead = daysAhead(today);
    const last = ahead.at(-1);
    if (last === undefined) return;
    for (const day of ahead) clearDay.run(day);
    // Settling looks a day before what is noted.
    const from = shiftDay(today, 2);
    waitFor.run(from, last > from ? last : from);
  };

  /**
   * Works out each person's ranges. The days kept are those from the month a person came, or the
   * file's first day (earlier, only what was read of them), to the month they left, up to today; the days of closed months stay as they
   * were approved.
   */
  const run = (asked: ReadonlyMap<string, readonly Range[]>): Settled => {
    const today = clock.today();
    dropAhead(today);
    const closed = periods.closed();
    const plans = readPlans(data);
    const ruleOf = rules();
    const people = new Map(
      (everybody.all() as StaffRow[]).map((person) => [person.id, person])
    );
    const at = data.now();
    const first = dayOf(minuteOf((firstDay.get() as { at: string }).at));
    const everyone = asked.get("") ?? [];
    const ids =
      everyone.length > 0 ? new Set(people.keys()) : new Set<string>();
    for (const id of asked.keys()) if (id !== "") ids.add(id);
    let days = 0;
    for (const id of ids) {
      const person = people.get(id);
      const stays = employments.of(id);
      const own = ownFirst.get(id) as { at: string } | undefined;
      const begins = [
        `${periodOf(first)}-01`,
        // A night's way out is of the day before.
        own === undefined ? first : shiftDay(dayOf(minuteOf(own.at)), -1),
      ].sort()[0] as string;
      const ranges = joined([...everyone, ...(asked.get(id) ?? [])]);
      for (const range of ranges)
        for (const part of openParts(range, closed)) {
          clear.run(id, part.from, part.to);
          const [earliest] = stays;
          if (person === undefined || earliest === undefined) continue;
          const last = stays
            .map((stay) =>
              stay.to === null ? today : periodDays(periodOf(stay.to)).to
            )
            .sort()
            .at(-1) as string;
          const from = [
            part.from,
            begins,
            `${periodOf(earliest.from)}-01`,
          ].sort()[2] as string;
          const to = [part.to, today, last].sort()[0] as string;
          if (from <= to)
            days += work(
              person,
              { from, to },
              {
                plans,
                ruleOf,
                first,
                at,
                stays,
              }
            );
        }
    }
    return { days };
  };

  const isWaiting = db.prepare(
    "SELECT 1 FROM workforce_day_queue WHERE from_day <= ? LIMIT 1"
  );
  return {
    isBehind: () => {
      const today = clock.today();
      if (isWaiting.get(shiftDay(today, 1)) !== undefined) return true;
      const { day } = lastDay.get(today) as { day: string | null };
      return (day !== null && day < today) || daysAhead(today).length > 0;
    },
    rebuild: (staffIds, from, to) =>
      data.transaction(() =>
        run(new Map((staffIds ?? [""]).map((id) => [id, [{ from, to }]])))
      ),
    settle: () => {
      const today = clock.today();
      const tomorrow = shiftDay(today, 1);
      const rows = queued.all(tomorrow) as {
        staff_id: string;
        from_day: string;
        to_day: string;
      }[];
      const asked = new Map<string, Range[]>();
      for (const { from_day, staff_id, to_day } of rows) {
        const ranges = asked.get(staff_id) ?? [];
        ranges.push({
          from: shiftDay(from_day, -1),
          to: shiftDay(to_day, 1),
        });
        asked.set(staff_id, ranges);
      }
      const { day: last } = lastDay.get(today) as { day: string | null };
      if (last !== null && last < today)
        asked.set("", [
          ...(asked.get("") ?? []),
          { from: shiftDay(last, 1), to: today },
        ]);
      return data.transaction(() => {
        forget.run(tomorrow);
        return run(asked);
      });
    },
  };
};

export type { Days };
export { createDays, createPunchReader };
