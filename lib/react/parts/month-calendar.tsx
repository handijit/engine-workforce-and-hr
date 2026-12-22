import { dayText, weekdayOf } from "@handijitcom/engine-workforce-and-hr";
import type { ReactElement } from "react";

import type { DayRow } from "../answers";
import { clockText, DayBadge, WEEKDAYS } from "../kit";

/** Aylık takvim: a person's month, each day a button that opens it. */
const MonthCalendar = ({
  days,
  onOpen,
}: {
  readonly days: readonly DayRow[];
  readonly onOpen: (day: string) => void;
}): ReactElement => (
  <div className="workforce-month">
    {WEEKDAYS.map((name) => (
      <span key={name} className="workforce-month__head" aria-hidden>
        {name.slice(0, 3)}
      </span>
    ))}
    {days.map((row, index) => (
      <button
        key={row.day}
        type="button"
        className="workforce-month__day"
        aria-label={dayText(row.day)}
        // The month starts under its own weekday.
        {...(index === 0
          ? { style: { gridColumnStart: weekdayOf(row.day) } }
          : {})}
        onClick={() => onOpen(row.day)}
      >
        <span className="workforce-month__number">
          {String(Number(row.day.slice(8)))}
        </span>
        <DayBadge state={row.state} />
        <span className="workforce-month__times">
          {row.firstIn === null && row.lastOut === null
            ? (row.shift ?? "")
            : `${clockText(row.firstIn)}–${clockText(row.lastOut)}`}
        </span>
      </button>
    ))}
  </div>
);

export { MonthCalendar };
