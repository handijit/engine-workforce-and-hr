/**
 * Whether the overtime of a day (`d`) waits for an approval: as the setting says now, and in an
 * approved month as it said when the month was approved.
 */
const NEEDS_APPROVAL = `coalesce((SELECT m.overtime_by_approval FROM workforce_period m
  WHERE m.period = substr(d.day, 1, 7) AND m.status IN ('approved', 'locked')
    AND m.deleted_at IS NULL),
  (SELECT value_json = 'true' FROM workforce_setting
    WHERE key = 'attendance.overtimeNeedsApproval' AND deleted_at IS NULL), 0)`;

/** The overtime that counts, over a day (`d`) and its approval (`a`). */
const COUNTED_OVERTIME = `coalesce(a.overtime_approved_min,
  CASE WHEN ${NEEDS_APPROVAL} THEN 0 ELSE d.overtime_min END)`;

export { COUNTED_OVERTIME };
