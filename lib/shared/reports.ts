import type {
  ReportColumn,
  ReportDefinition,
  ReportFilter,
  ReportGroup,
} from "@handijitcom/report";

import { BALANCE_COLUMNS } from "./balance";
import { COUNTED_OVERTIME } from "./overtime";

/** Raporlar's headings: the modules that have reports, in order. */
const REPORT_GROUPS: readonly ReportGroup[] = Object.freeze([
  { id: "attendance", label: "Giriş çıkış" },
  { id: "leave", label: "İzinler" },
  { id: "timesheet", label: "Puantaj" },
  { id: "punches", label: "Okumalar" },
]);

const STAFF = `JOIN employee_staff s ON s.id = d.staff_id AND s.deleted_at IS NULL
  LEFT JOIN employee_department u ON u.id = s.department_id`;
const WHO = `s.name AS name, s.name_sort AS name_sort, s.code AS code, s.search AS search,
  coalesce(u.name, '–') AS department, coalesce(u.name_sort, '') AS department_sort`;
const APPROVAL = `LEFT JOIN workforce_day_approval a ON a.staff_id = d.staff_id
  AND a.day = d.day AND a.deleted_at IS NULL`;
/** A moment's clock on the company's time. */
const clock = (column: string): string =>
  `strftime('%H:%M', ${column}, '+3 hours')`;

const NAME: ReportColumn = {
  key: "name",
  label: "Personel",
  kind: "text",
  sort: "name_sort",
};
const DEPARTMENT: ReportColumn = {
  key: "department",
  label: "Departman",
  kind: "text",
  sort: "department_sort",
};
const DAY: ReportColumn = {
  key: "day",
  label: "Gün",
  kind: "date",
  sort: true,
};
const whole = (
  key: string,
  label: string,
  more: Partial<ReportColumn> = {}
): ReportColumn => ({ key, label, kind: "integer", sort: true, ...more });
const sum = (key: string, label: string): ReportColumn =>
  whole(key, label, { total: "sum" });
const words = (key: string, label: string): ReportColumn => ({
  key,
  label,
  kind: "text",
});

const SEARCH: ReportFilter = {
  key: "search",
  label: "Personel",
  type: "search",
  column: "search",
};
const RANGE: ReportFilter = {
  key: "day",
  label: "Tarih",
  type: "dateRange",
  column: "day",
  default: "month",
};
const BY_STAFF = {
  key: "staff",
  label: "Personele göre",
  columns: ["name", "department"],
};
const BY_DEPARTMENT = {
  key: "department",
  label: "Departmana göre",
  columns: ["department"],
};

/** A day still ahead, by the rule the screens say it with (`isAwaited`). */
const AWAITED = "workforce_awaited(d.status, d.planned_start)";
const STATUS = `CASE WHEN ${AWAITED} THEN 'Bekleniyor' ELSE CASE d.status WHEN 'present' THEN 'Geldi' WHEN 'incomplete' THEN
  CASE WHEN workforce_day_over(d.day, d.planned_end) THEN 'Tek okuma' ELSE 'İçeride' END
  WHEN 'absent' THEN 'Gelmedi' WHEN 'leave' THEN 'İzinli' WHEN 'holiday' THEN 'Tatil'
  WHEN 'weekly_off' THEN 'Hafta tatili' ELSE 'Çalışma düzeni yok' END END`;

/** The engine's reports (Raporlar): the screen, printout and Excel of each come from it. */
const REPORTS: readonly ReportDefinition[] = Object.freeze([
  {
    id: "daily",
    group: "attendance",
    title: "Günlük giriş çıkış",
    description: "Kim ne zaman geldi, ne zaman çıktı, ne kadar çalıştı.",
    keywords: "günlük liste okuma saat",
    source: `SELECT d.staff_id || d.day AS id, d.day AS day, ${WHO},
        coalesce(${clock("d.first_in")}, '–') AS first_in,
        coalesce(${clock("d.last_out")}, '–') AS last_out,
        d.worked_min AS worked, d.late_min AS late, ${STATUS} AS status, d.status AS state
      FROM workforce_day d ${STAFF} WHERE d.status <> 'not_employed'`,
    rowKey: "id",
    columns: [
      DAY,
      NAME,
      DEPARTMENT,
      words("first_in", "Giriş"),
      words("last_out", "Çıkış"),
      sum("worked", "Çalışma (dk)"),
      sum("late", "Geç (dk)"),
      words("status", "Durum"),
    ],
    filters: [{ ...RANGE, default: "today" } as ReportFilter, SEARCH],
    sort: { key: "name", direction: "asc" },
  },
  {
    id: "late",
    group: "attendance",
    title: "Geç kalanlar ve erken çıkanlar",
    description: "Kim kaç kez, toplam kaç dakika geç kaldı ya da erken çıktı.",
    keywords: "geç kalma erken çıkma dakika",
    source: `SELECT d.staff_id || d.day AS id, d.day AS day, ${WHO},
        d.late_min AS late, d.early_min AS early, d.late_min > 0 AS late_count,
        d.early_min > 0 AS early_count
      FROM workforce_day d ${STAFF} WHERE d.late_min > 0 OR d.early_min > 0`,
    rowKey: "id",
    columns: [
      DAY,
      NAME,
      DEPARTMENT,
      sum("late_count", "Geç kalma"),
      sum("late", "Geç (dk)"),
      sum("early_count", "Erken çıkma"),
      sum("early", "Erken (dk)"),
    ],
    filters: [RANGE, SEARCH],
    groupings: [BY_STAFF, BY_DEPARTMENT],
    defaultGrouping: "staff",
    sort: { key: "late", direction: "desc" },
  },
  {
    id: "absence",
    group: "attendance",
    title: "Devamsızlık",
    description: "İzinsiz ve okumasız geçen çalışma günleri.",
    keywords: "gelmedi devamsız yok",
    source: `SELECT d.staff_id || d.day AS id, d.day AS day, ${WHO}, 1 AS days
      FROM workforce_day d ${STAFF} WHERE d.status = 'absent' AND NOT ${AWAITED}`,
    rowKey: "id",
    columns: [DAY, NAME, DEPARTMENT, sum("days", "Gün sayısı")],
    filters: [RANGE, SEARCH],
    groupings: [BY_STAFF, BY_DEPARTMENT],
    sort: { key: "day", direction: "desc" },
  },
  {
    id: "overtime",
    group: "attendance",
    title: "Fazla çalışma",
    description:
      "Yılın fazla çalışması; 216 saati geçen yaklaşıyor, 270 saat yasal sınırdır.",
    keywords: "mesai fazla çalışma 270 saat sınır",
    source: `SELECT d.staff_id || substr(d.day, 1, 4) AS id, substr(d.day, 1, 4) AS year,
        max(s.name) AS name, max(s.name_sort) AS name_sort, max(s.search) AS search,
        max(coalesce(u.name, '–')) AS department, max(coalesce(u.name_sort, '')) AS department_sort,
        sum(${COUNTED_OVERTIME}) / 60 AS hours, max(0, 270 - sum(${COUNTED_OVERTIME}) / 60) AS remaining,
        CASE WHEN sum(${COUNTED_OVERTIME}) >= 16200 THEN 'Sınır aşıldı'
          WHEN sum(${COUNTED_OVERTIME}) >= 12960 THEN 'Sınıra yaklaştı' ELSE '' END AS warning
      FROM workforce_day d ${STAFF} ${APPROVAL}
      GROUP BY d.staff_id, substr(d.day, 1, 4) HAVING sum(${COUNTED_OVERTIME}) > 0`,
    rowKey: "id",
    columns: [
      { key: "year", label: "Yıl", kind: "code", sort: true },
      NAME,
      DEPARTMENT,
      sum("hours", "Fazla çalışma (saat)"),
      whole("remaining", "Sınıra kalan (saat)"),
      words("warning", "Uyarı"),
    ],
    filters: [SEARCH],
    sort: { key: "hours", direction: "desc" },
  },
  {
    id: "leave-balance",
    group: "leave",
    title: "İzin bakiyesi",
    description:
      "Hak edilen, kullanılan ve kalan yıllık izin; sıradaki hak günü.",
    keywords: "yıllık izin kalan hak bakiye",
    source: `SELECT id, name, name_sort, search, code, department, department_sort, rights, used,
        rights - used AS remaining, next_on
      FROM (SELECT t.id AS id, t.name AS name, t.name_sort AS name_sort, t.search AS search,
          t.code AS code, coalesce(u.name, '–') AS department,
          coalesce(u.name_sort, '') AS department_sort, ${BALANCE_COLUMNS},
          workforce_next_right(coalesce(w.leave_seniority_from, t.hired_on)) AS next_on
        FROM employee_staff t LEFT JOIN employee_department u ON u.id = t.department_id
        LEFT JOIN workforce_staff_terms w ON w.staff_id = t.id AND w.deleted_at IS NULL
        WHERE t.deleted_at IS NULL AND t.status = 'active' AND t.hired_on IS NOT NULL)`,
    rowKey: "id",
    columns: [
      { key: "code", label: "Sicil no", kind: "code" },
      NAME,
      DEPARTMENT,
      sum("rights", "Hak (gün)"),
      sum("used", "Kullanılan"),
      sum("remaining", "Kalan"),
      { key: "next_on", label: "Sıradaki hak", kind: "date", sort: true },
    ],
    filters: [SEARCH],
    sort: { key: "name", direction: "asc" },
  },
  {
    id: "leave-usage",
    group: "leave",
    title: "İzin kullanımı",
    description: "Hangi türden kaç gün izin kullanıldı.",
    keywords: "izin türü gün rapor yıllık",
    source: `SELECT d.id AS id, d.starts_on AS day, d.ends_on AS ends_on, ${WHO},
        y.name AS type, d.work_days AS days, coalesce(d.minutes, 0) AS minutes
      FROM workforce_leave d ${STAFF} JOIN workforce_leave_type y ON y.id = d.leave_type_id
      WHERE d.deleted_at IS NULL`,
    rowKey: "id",
    columns: [
      { ...DAY, label: "Başlangıç" },
      { key: "ends_on", label: "Bitiş", kind: "date", sort: true },
      NAME,
      DEPARTMENT,
      words("type", "İzin türü"),
      sum("days", "İş günü"),
      sum("minutes", "Saatlik (dk)"),
    ],
    filters: [{ ...RANGE, default: "year" } as ReportFilter, SEARCH],
    groupings: [
      { key: "type", label: "Türe göre", columns: ["type"] },
      BY_DEPARTMENT,
      BY_STAFF,
    ],
    sort: { key: "day", direction: "desc" },
  },
  {
    id: "timesheet-summary",
    group: "timesheet",
    title: "Puantaj özeti",
    description:
      "Onaylı ayların kişi başına toplamları. Bir ay, Puantaj'da onaylanınca burada görünür.",
    keywords: "puantaj aylık toplam onaylı bordro",
    source: `SELECT d.id AS id, m.period || '-01' AS day, m.period AS period, ${WHO},
        json_extract(d.totals_json, '$.workedDays') AS worked_days,
        json_extract(d.totals_json, '$.workedMin') AS worked,
        json_extract(d.totals_json, '$.overtimeMin') AS overtime,
        json_extract(d.totals_json, '$.nightMin') AS night,
        json_extract(d.totals_json, '$.holidayWorkMin') AS holiday_work,
        json_extract(d.totals_json, '$.absent') AS absent
      FROM workforce_period_line d
      JOIN workforce_period m ON m.id = d.period_id AND m.approval_no = d.approval_no
        AND m.status IN ('approved', 'locked') ${STAFF}`,
    rowKey: "id",
    columns: [
      { key: "period", label: "Ay", kind: "code", sort: true },
      NAME,
      DEPARTMENT,
      sum("worked_days", "Çalıştığı gün"),
      sum("worked", "Çalışma (dk)"),
      sum("overtime", "Fazla (dk)"),
      sum("night", "Gece (dk)"),
      sum("holiday_work", "Tatilde (dk)"),
      sum("absent", "Devamsız"),
    ],
    filters: [{ ...RANGE, default: "year" } as ReportFilter, SEARCH],
    groupings: [
      { key: "period", label: "Aya göre", columns: ["period"] },
      BY_DEPARTMENT,
      BY_STAFF,
    ],
    sort: { key: "period", direction: "desc" },
  },
  {
    id: "corrections",
    group: "punches",
    title: "Elle düzeltmeler",
    description: "Elle eklenen ve geçersiz sayılan okumalar, gerekçeleriyle.",
    keywords: "elle okuma düzeltme gerekçe geçersiz",
    source: `SELECT d.id AS id, date(d.passed_at, '+3 hours') AS day, ${clock("d.passed_at")} AS time,
        ${WHO}, CASE WHEN d.reverses_id IS NULL THEN 'Elle eklendi' ELSE 'Geçersiz sayıldı' END AS kind,
        CASE d.direction WHEN 'in' THEN 'Giriş' ELSE 'Çıkış' END AS way, d.message AS reason
      FROM entrycontrol_pass d
      JOIN employee_staff s ON d.subject_type = 'employee.staff' AND s.id = d.subject_id
        AND s.deleted_at IS NULL
      LEFT JOIN employee_department u ON u.id = s.department_id
      WHERE d.message <> '' AND (d.reverses_id IS NOT NULL OR d.source = 'manual')`,
    rowKey: "id",
    columns: [
      DAY,
      words("time", "Saat"),
      NAME,
      words("kind", "İşlem"),
      words("way", "Yön"),
      words("reason", "Gerekçe"),
    ],
    filters: [RANGE, SEARCH],
    sort: { key: "day", direction: "desc" },
  },
  {
    id: "readers",
    group: "punches",
    title: "Okuyucu durumu",
    description: "Okuyucu başına son okuma, son alım ve tanınmayan okumalar.",
    keywords: "cihaz terminal okuyucu alım tanınmayan",
    source: `SELECT t.id AS id, t.name AS name, t.code_key AS name_sort,
        report_day((SELECT max(p.passed_at) FROM entrycontrol_pass p
          WHERE p.point_id = t.id AND p.source <> 'manual')) AS last_pass,
        report_day((SELECT max(i.imported_at) FROM workforce_punch_import i
          WHERE i.point_id = t.id AND i.deleted_at IS NULL)) AS last_import,
        (SELECT count(*) FROM entrycontrol_pass p WHERE p.point_id = t.id
          AND p.subject_id IS NULL AND p.reversed_by IS NULL AND p.reverses_id IS NULL) AS unknown
      FROM entrycontrol_point t
      WHERE t.deleted_at IS NULL AND t.kind <> 'manual'`,
    rowKey: "id",
    columns: [
      { ...NAME, label: "Okuyucu" },
      { key: "last_pass", label: "Son okuma", kind: "date", sort: true },
      { key: "last_import", label: "Son alım", kind: "date", sort: true },
      sum("unknown", "Tanınmayan okuma"),
    ],
    sort: { key: "name", direction: "asc" },
  },
]);

export { REPORT_GROUPS, REPORTS };
