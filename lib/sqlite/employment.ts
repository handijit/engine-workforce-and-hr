import type { SqlConnection } from "@handijitcom/data/sqlite";

/** A person's first and last day of one stay; no last day while they are here. */
type Employment = { readonly from: string; readonly to: string | null };

/** Every stay of a person whose card is in the file: the one the card has, and those before. */
const EMPLOYMENTS = `SELECT s.id AS staff_id, s.hired_on, s.left_on FROM employee_staff s
    WHERE s.deleted_at IS NULL AND s.hired_on IS NOT NULL
  UNION ALL SELECT e.staff_id, e.hired_on, e.left_on FROM workforce_past_employment e
    JOIN employee_staff s ON s.id = e.staff_id AND s.deleted_at IS NULL
    WHERE e.deleted_at IS NULL`;

type EmploymentReader = {
  readonly of: (staffId: string) => readonly Employment[];
  /** Whether the person worked here on a day. */
  readonly isOn: (staffId: string, day: string) => boolean;
};

const worksOn = (stays: readonly Employment[], day: string): boolean =>
  stays.some(({ from, to }) => from <= day && (to === null || day <= to));

const createEmployments = (db: SqlConnection): EmploymentReader => {
  const stays = db.prepare(
    `SELECT hired_on AS "from", left_on AS "to" FROM (${EMPLOYMENTS})
      WHERE staff_id = ? ORDER BY hired_on`
  );
  const of = (staffId: string): readonly Employment[] =>
    stays.all(staffId) as Employment[];
  return { of, isOn: (staffId, day) => worksOn(of(staffId), day) };
};

export type { Employment };
export { createEmployments, EMPLOYMENTS, worksOn };
