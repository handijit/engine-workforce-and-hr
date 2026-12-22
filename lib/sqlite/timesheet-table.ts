import type { DataTable } from "@handijitcom/data";
import { durationText } from "@handijitcom/engine-workforce-and-hr";

import type { Timesheet } from "./modules/timesheet";

/** Minutes as hours with two decimals, as payroll programs add them up. */
const hours = (minutes: number): number =>
  Math.round((minutes / 60) * 100) / 100;

/** How the lengths are written: numbers a payroll program adds up, or `81:06` as the screen says. */
const LENGTHS = {
  file: { unit: "saat", write: hours },
  paper: {
    unit: "sa:dk",
    write: (minutes: number) => (minutes === 0 ? "–" : durationText(minutes)),
  },
} as const;

/** The timesheet as a list: the letters of the days and the totals. */
const timesheetTable = (
  { days, letters, rows, title }: Timesheet,
  target: keyof typeof LENGTHS
): DataTable => {
  const { unit, write } = LENGTHS[target];
  // Only the leaves somebody took have a column.
  const used = letters.filter(({ letter }) =>
    rows.some(({ totals }) => (totals.leaves[letter] ?? 0) > 0)
  );
  const whole = (header: string) => ({ header, kind: "integer" as const });
  const length = (header: string) => ({
    header: `${header} (${unit})`,
    kind: target === "file" ? ("number" as const) : ("text" as const),
  });
  return {
    name: title,
    columns: [
      { header: "Sicil no", kind: "text" },
      { header: "Ad soyad", kind: "text", width: 28 },
      { header: "Departman", kind: "text", width: 18 },
      ...days.map((day) => ({
        header: String(Number(day.slice(8))),
        kind: "text" as const,
        width: 5,
      })),
      whole("Çalıştığı gün"),
      length("Çalışma"),
      length("Fazla çalışma"),
      length("Gece çalışması"),
      length("Tatilde çalışma"),
      whole("Hafta tatili"),
      whole("Genel tatil"),
      ...used.map(({ name }) => whole(name)),
      whole("Devamsız"),
      whole("Geç kalma (dk)"),
    ],
    rows: rows.map(({ code, days: own, department, name, totals }) => [
      code,
      name,
      department,
      ...own,
      totals.workedDays,
      write(totals.workedMin),
      write(totals.overtimeMin),
      write(totals.nightMin),
      write(totals.holidayWorkMin),
      totals.weeklyOff,
      totals.holidays,
      ...used.map(({ letter }) => totals.leaves[letter] ?? 0),
      totals.absent,
      totals.lateMin,
    ]),
  };
};

export { timesheetTable };
