/**
 * The company's wall clock as whole minutes since 1970-01-01 00:00 of that clock. Turkish time
 * has no daylight saving (UTC+3 all year), so an instant and its wall minute differ by a
 * constant, and a night that ends the next day is plain arithmetic.
 */
const DAY_MIN = 1440;
const UTC_OFFSET_MIN = 180;

/** The wall minute of a day's midnight. */
const dayStart = (day: string): number =>
  Date.UTC(
    Number(day.slice(0, 4)),
    Number(day.slice(5, 7)) - 1,
    Number(day.slice(8, 10))
  ) / 60_000;

/** `HH:MM` as minutes from midnight. */
const timeMinutes = (time: string): number =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** The wall minute an instant falls in; its seconds are dropped. */
const minuteOf = (instant: string): number =>
  Math.floor(Date.parse(instant) / 60_000) + UTC_OFFSET_MIN;

/** The instant of a wall minute. */
const instantOf = (minute: number): string =>
  new Date((minute - UTC_OFFSET_MIN) * 60_000).toISOString();

/** The calendar day a wall minute is in. */
const dayOf = (minute: number): string =>
  new Date(minute * 60_000).toISOString().slice(0, 10);

/** The clock reading of a wall minute (`HH:MM`). */
const timeOf = (minute: number): string =>
  new Date(minute * 60_000).toISOString().slice(11, 16);

/** The day `count` days after another. */
const shiftDay = (day: string, count: number): string =>
  dayOf(dayStart(day) + count * DAY_MIN);

/** Every day from the first to the last, both included. */
const daysIn = (from: string, to: string): readonly string[] => {
  const days: string[] = [];
  const last = dayStart(to);
  for (let start = dayStart(from); start <= last; start += DAY_MIN)
    days.push(dayOf(start));
  return days;
};

/** The day of the week, 1 Monday to 7 Sunday. */
const weekdayOf = (day: string): number =>
  ((((dayStart(day) / DAY_MIN + 3) % 7) + 7) % 7) + 1;

/** The minutes two spans share. */
const overlap = (
  from: number,
  to: number,
  otherFrom: number,
  otherTo: number
): number => Math.max(0, Math.min(to, otherTo) - Math.max(from, otherFrom));

/** A length in minutes as the user reads it: `8:05`. */
const durationText = (minutes: number): string =>
  `${minutes < 0 ? "-" : ""}${String(Math.floor(Math.abs(minutes) / 60))}:${String(Math.abs(minutes) % 60).padStart(2, "0")}`;

/** A day as the user reads it: `05.03.2026`. */
const dayText = (day: string): string => day.split("-").reverse().join(".");

export {
  DAY_MIN,
  dayOf,
  daysIn,
  dayStart,
  dayText,
  durationText,
  instantOf,
  minuteOf,
  overlap,
  shiftDay,
  timeMinutes,
  timeOf,
  weekdayOf,
};
