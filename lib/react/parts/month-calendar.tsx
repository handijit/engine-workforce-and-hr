import {
  dayText,
  daysIn,
  periodDays,
  weekdayOf,
} from "@handijitcom/engine-workforce-and-hr";
import type { ReactElement } from "react";

import type { StaffMonth } from "../answers";
import { clockText, DayBadge } from "../kit";

const HEADS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"] as const;

/**
 * Aylık takvim: a person's month, every day under its own weekday and a button that opens it. A
 * day nothing is known of is empty; one still ahead, or of somebody not here yet, opens nothing.
 */
const MonthCalendar = ({
  month: { days, empty },
  onOpen,
  period,
}: {
  readonly period: string;
  readonly month: Pick<StaffMonth, "days" | "empty">;
  readonly onOpen: (day: string) => void;
}): ReactElement => {
  const { from, to } = periodDays(period);
  const known = new Map(days.map((row) => [row.day, row]));
  const canOpen = new Set(empty);
  return (
    <div className="workforce-month">
      {HEADS.map((name) => (
        <span key={name} className="workforce-month__head" aria-hidden>
          {name}
        </span>
      ))}
      {daysIn(from, to).map((day, index) => {
        const row = known.get(day);
        return (
          <button
            key={day}
            type="button"
            className="workforce-month__day"
            aria-label={dayText(day)}
            disabled={row === undefined && !canOpen.has(day)}
            // The month starts under its own weekday.
            {...(index === 0
              ? { style: { gridColumnStart: weekdayOf(day) } }
              : {})}
            onClick={() => onOpen(day)}
          >
            <span className="workforce-month__number">
              {String(Number(day.slice(8)))}
            </span>
            {row !== undefined && (
              <>
                <DayBadge state={row.state} />
                <span className="workforce-month__times">
                  {row.firstIn === null && row.lastOut === null
                    ? (row.shift ?? "")
                    : [row.firstIn, row.lastOut].map(clockText).join(" / ")}
                </span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
};

export { MonthCalendar };
