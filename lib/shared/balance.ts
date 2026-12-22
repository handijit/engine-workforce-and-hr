/**
 * A person's yearly leave as SQL over the staff row `t` (section 3.4): the rights less the
 * working days used. An opening balance is what was left on its day, so what came before the
 * latest one no longer counts.
 */
const OPENED = `coalesce((SELECT max(o.accrued_on) FROM workforce_leave_entitlement o
  WHERE o.staff_id = t.id AND o.source = 'opening' AND o.deleted_at IS NULL), '')`;

const RIGHTS = `(SELECT coalesce(sum(e.days), 0) FROM workforce_leave_entitlement e
  WHERE e.staff_id = t.id AND e.deleted_at IS NULL
    AND (e.accrued_on > ${OPENED} OR (e.accrued_on = ${OPENED} AND e.source <> 'legal')))`;

const USED = `(SELECT coalesce(sum(l.work_days), 0) FROM workforce_leave l
  JOIN workforce_leave_type y ON y.id = l.leave_type_id AND y.annual = 1
  WHERE l.staff_id = t.id AND l.deleted_at IS NULL AND l.starts_on >= ${OPENED})`;

const BALANCE_COLUMNS = `${RIGHTS} AS rights, ${USED} AS used`;
const BALANCE = `${RIGHTS} - ${USED}`;

export { BALANCE, BALANCE_COLUMNS };
