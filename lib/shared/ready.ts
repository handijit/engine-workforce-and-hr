/** The shift types a new file starts with; the breaks are those of 4857 art. 68. */
const READY_SHIFTS = Object.freeze(
  (
    [
      ["S", "Sabah", "08:00", "17:00", 60],
      ["A", "Akşam", "16:00", "00:00", 30],
      ["G", "Gece", "00:00", "08:00", 30],
    ] as const
  ).map(([code, name, starts_at, ends_at, break_min]) => ({
    code,
    name,
    starts_at,
    ends_at,
    break_min,
    late_grace_min: 5,
    early_grace_min: 5,
    overtime_after_min: 0,
    active: true,
  }))
);

/** The leave types a new file starts with, each with its letter in the timesheet. */
const READY_LEAVE_TYPES = Object.freeze(
  (
    [
      ["YILLIK", "Yıllık izin", "Y", true, true, false],
      ["RAPOR", "Rapor", "R", false, false, true],
      ["UCRETSIZ", "Ücretsiz izin", "Ü", false, false, false],
      ["MAZERET", "Mazeret izni", "M", true, false, false],
      ["GOREV", "Görevli", "GV", true, false, false],
    ] as const
  ).map(([code, name, day_code, paid, annual, needs_document]) => ({
    code,
    name,
    day_code,
    paid,
    annual,
    needs_document,
    active: true,
  }))
);

export { READY_LEAVE_TYPES, READY_SHIFTS };
