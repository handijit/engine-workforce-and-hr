// The daily calculation's facts, said shortly: a shift, readings by their day and time, a day.
import {
  calculateDay,
  dayStart,
  splitByDay,
  timeMinutes,
} from "@handijitcom/engine-workforce-and-hr";
import type {
  DayFacts,
  DayPlan,
  DayResult,
  Punch,
  Shift,
} from "@handijitcom/engine-workforce-and-hr";

const shift = (values: Partial<Shift> = {}): Shift => ({
  id: "morning",
  startsAt: "08:00",
  endsAt: "17:00",
  breakMin: 60,
  lateGraceMin: 5,
  earlyGraceMin: 5,
  overtimeAfterMin: 0,
  ...values,
});

const planned = (values: Partial<Shift> = {}): DayPlan => ({
  kind: "shift",
  shift: shift(values),
});

/** A wall minute from `2026-03-02 08:04`. */
const at = (text: string): number =>
  dayStart(text.slice(0, 10)) + timeMinutes(text.slice(11));

const punch = (text: string, values: Partial<Punch> = {}): Punch => ({
  id: text,
  at: at(text),
  pointId: "door",
  way: null,
  ...values,
});

const DAY = "2026-03-02";

/** A day worked out from its readings, split over its days as the engine does. */
const dayOfWork = (
  punches: readonly (string | Punch)[],
  facts: Partial<Omit<DayFacts, "punches">> = {}
): DayResult => {
  const day = facts.day ?? DAY;
  const plan = facts.plan ?? planned();
  const read = punches.map((each) =>
    typeof each === "string" ? punch(each) : each
  );
  return calculateDay({
    day,
    isEmployed: true,
    holiday: null,
    leaves: [],
    night: { start: "20:00", end: "06:00" },
    hasNightConsent: false,
    ...facts,
    plan,
    punches: splitByDay(read, (asked) =>
      asked === day ? plan : { kind: "none" }
    ).get(day) ?? { own: [], stray: [] },
  });
};

export { at, DAY, dayOfWork, planned, punch, shift };
