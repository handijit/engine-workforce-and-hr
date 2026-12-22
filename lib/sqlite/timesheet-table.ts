import type { DataTable } from "@handijitcom/data";

import type { Timesheet } from "./modules/timesheet";

/** Minutes as hours with two decimals, as payroll programs add them up. */
const hours = (minutes: number): number =>
  Math.round((minutes / 60) * 100) / 100;

/** The timesheet as a list: the letters of the days and the totals, in hours. */
const timesheetTable = ({
  days,
  letters,
  rows,
  title,
}: Timesheet): DataTable => {
  // Only the leaves somebody took have a column.
  const used = letters.filter(({ letter }) =>
    rows.some(({ totals }) => (totals.leaves[letter] ?? 0) > 0)
  );
  const whole = (header: string) => ({ header, kind: "integer" as const });
  const amount = (header: string) => ({ header, kind: "number" as const });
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
      amount("Çalışma (saat)"),
      amount("Fazla çalışma (saat)"),
      amount("Gece çalışması (saat)"),
      amount("Tatilde çalışma (saat)"),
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
      hours(totals.workedMin),
      hours(totals.overtimeMin),
      hours(totals.nightMin),
      hours(totals.holidayWorkMin),
      totals.weeklyOff,
      totals.holidays,
      ...used.map(({ letter }) => totals.leaves[letter] ?? 0),
      totals.absent,
      totals.lateMin,
    ]),
  };
};

export { timesheetTable };
