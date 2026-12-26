/** The overtime that counts, over a day (`d`) and its approval (`a`). */
const COUNTED_OVERTIME = `coalesce(a.overtime_approved_min,
  CASE WHEN d.needs_approval THEN 0 ELSE d.overtime_min END)`;

export { COUNTED_OVERTIME };
