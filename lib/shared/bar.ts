/**
 * The figures of the bottom bar, today's: each is as many as the view of Giriş çıkış it opens has
 * (`attendance.day` with `view`).
 */
const BAR_VIEWS = Object.freeze(["came", "absent", "late", "leave"] as const);
type BarFigure = (typeof BAR_VIEWS)[number];

export type { BarFigure };
export { BAR_VIEWS };
