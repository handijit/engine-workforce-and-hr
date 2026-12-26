import type { FieldIssue } from "@handijitcom/data";
import { defineRecord } from "@handijitcom/engine-kit";

import { weekdayOf } from "../rules/clock";

const HOLIDAY_KINDS = Object.freeze([
  { value: "official", label: "Resmî tatil" },
  { value: "half_day", label: "Yarım gün" },
  { value: "administrative", label: "İdari izin" },
] as const);

const HOLIDAY_SOURCES = Object.freeze([
  { value: "tr_codes", label: "Resmî takvim" },
  { value: "user", label: "Elle" },
] as const);

const minuteField = (label: string, max: number, initial = 0) =>
  ({
    kind: "integer",
    label,
    min: 0,
    max,
    default: initial,
    required: true,
  }) as const;

/**
 * The day a change of the hours or of the pattern holds from; no column keeps it. The days before
 * it are worked out as they were.
 */
const VALID_FROM = {
  kind: "date",
  label: "Şu günden geçerli",
  help: "Önceki günler değişmez.",
} as const;

/** Vardiya türü (`shifts.shift-type`). */
const SHIFT_TYPE = defineRecord({
  id: "shift_type",
  module: "shifts",
  class: "main",
  channel: "shifts.shift-type",
  terms: { one: "shiftType", many: "shiftType.plural" },
  fields: {
    code: { kind: "text", label: "Kod", required: true, maxLength: 10 },
    name: { kind: "text", label: "Ad", required: true, maxLength: 60 },
    starts_at: { kind: "time-of-day", label: "Başlangıç", required: true },
    ends_at: {
      kind: "time-of-day",
      label: "Bitiş",
      required: true,
      help: "Başlangıçtan erken bir saat ertesi gündür.",
    },
    break_min: minuteField("Mola (dk)", 240, 60),
    late_grace_min: minuteField("Geç kalma toleransı (dk)", 120, 5),
    early_grace_min: minuteField("Erken çıkma toleransı (dk)", 120, 5),
    overtime_after_min: {
      ...minuteField("Fazla çalışma eşiği (dk)", 600),
      help: "Vardiya süresini bu kadar aşan çalışma fazla çalışma sayılmaz.",
    },
    active: { kind: "boolean", label: "Kullanımda", default: true },
    valid_from: VALID_FROM,
  },
  title: "name",
  rules: ({ ends_at, starts_at }): FieldIssue[] =>
    ends_at === starts_at
      ? [{ field: "ends_at", message: "Bitiş başlangıçla aynı olamaz." }]
      : [],
  list: {
    columns: [
      { field: "code" },
      { field: "name" },
      { field: "starts_at", sortable: false },
      { field: "ends_at", sortable: false },
      { field: "break_min", sortable: false, priority: 1 },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
    ],
  },
  import: false,
  export: false,
  print: false,
});

type PatternDay = { readonly shift?: unknown };

/** Çalışma düzeni (`shifts.schedule`): a cycle of days, each a shift or a day off. */
const SCHEDULE = defineRecord({
  id: "schedule",
  module: "shifts",
  class: "main",
  channel: "shifts.schedule",
  terms: { one: "schedule", many: "schedule.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true, maxLength: 60 },
    cycle_days: {
      kind: "integer",
      label: "Kaç günde bir tekrarlar",
      required: true,
      min: 1,
      max: 56,
      default: 7,
    },
    anchor_on: {
      kind: "date",
      label: "İlk günün tarihi",
      required: true,
      help: "Haftalık düzende bir pazartesi seçin.",
    },
    days: {
      kind: "rows",
      label: "Günler",
      maxRows: 56,
      required: true,
      columns: {
        /** Empty is the weekly day off. */
        shift: { kind: "text", label: "Vardiya" },
      },
    },
    valid_from: VALID_FROM,
    staff_count: { kind: "integer", label: "Personel", readOnly: true },
  },
  title: "name",
  rules: ({ anchor_on, cycle_days, days }): FieldIssue[] => {
    const issues: FieldIssue[] = [];
    if ((days as readonly PatternDay[] | null)?.length !== cycle_days)
      issues.push({
        field: "days",
        message: "Düzenin her günü için vardiya ya da tatil seçin.",
      });
    if (cycle_days === 7 && weekdayOf(String(anchor_on)) !== 1)
      issues.push({
        field: "anchor_on",
        message: "Haftalık düzen pazartesi günü başlar.",
      });
    return issues;
  },
  list: {
    columns: [
      { field: "name" },
      { field: "cycle_days", sortable: false },
      { field: "staff_count", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: false,
  export: false,
  print: false,
});

const staffField = {
  kind: "ref",
  label: { term: "staff" },
  record: "employee",
  display: "name",
  table: "employee_staff",
  required: true,
} as const;

/** Kim hangi düzende (`shifts.assignment`). */
const ASSIGNMENT = defineRecord({
  id: "assignment",
  module: "shifts",
  class: "main",
  channel: "shifts.assignment",
  terms: { one: "assignment", many: "assignment.plural" },
  fields: {
    staff: staffField,
    schedule: {
      kind: "ref",
      label: { term: "schedule" },
      record: "schedule",
      display: "name",
      table: "workforce_schedule",
      required: true,
    },
    starts_on: { kind: "date", label: "Başlangıç", required: true },
    ends_on: { kind: "date", label: "Bitiş" },
  },
  title: "staff",
  rules: ({ ends_on, starts_on }): FieldIssue[] =>
    typeof ends_on === "string" && ends_on < String(starts_on)
      ? [{ field: "ends_on", message: "Bitiş başlangıçtan önce olamaz." }]
      : [],
  list: {
    columns: [
      { field: "staff" },
      { field: "schedule", sortable: false },
      { field: "starts_on" },
      { field: "ends_on", sortable: false },
    ],
    defaultSort: { field: "starts_on", direction: "desc" },
    filters: [
      { id: "staff", label: { term: "staff" }, field: "staff", kind: "ref" },
      {
        id: "schedule",
        label: { term: "schedule" },
        field: "schedule",
        kind: "ref",
      },
    ],
  },
  import: false,
  export: false,
  print: false,
});

/** Tek gün değişikliği (`shifts.override`): one person's one day apart from the pattern. */
const DAY_OVERRIDE = defineRecord({
  id: "day_override",
  module: "shifts",
  class: "main",
  channel: "shifts.day-override",
  terms: { one: "override", many: "override.plural" },
  fields: {
    staff: staffField,
    day: { kind: "date", label: "Gün", required: true },
    shift_type: {
      kind: "ref",
      label: { term: "shiftType" },
      record: "shift_type",
      display: "name",
      table: "workforce_shift_type",
      help: "Boş bırakırsanız o gün tatildir.",
    },
    reason: { kind: "text", label: "Neden", maxLength: 300 },
  },
  title: "staff",
  list: {
    columns: [
      { field: "day" },
      { field: "staff", sortable: false },
      { field: "shift_type", sortable: false },
      { field: "reason", sortable: false, priority: 1 },
    ],
    defaultSort: { field: "day", direction: "desc" },
    filters: [
      { id: "staff", label: { term: "staff" }, field: "staff", kind: "ref" },
    ],
  },
  import: false,
  export: false,
  print: false,
});

/** Tatil günü (`shifts.holiday`). */
const HOLIDAY = defineRecord({
  id: "holiday",
  module: "shifts",
  class: "main",
  channel: "shifts.holiday",
  terms: { one: "holiday", many: "holiday.plural" },
  fields: {
    day: { kind: "date", label: "Gün", required: true },
    name: { kind: "text", label: "Ad", required: true, maxLength: 120 },
    kind: {
      kind: "choice",
      label: "Tür",
      options: HOLIDAY_KINDS,
      required: true,
      default: "administrative",
    },
    half_from: {
      kind: "time-of-day",
      label: "Tatil başlangıcı",
      help: "Yalnız yarım günde yazılır.",
    },
    source: {
      kind: "choice",
      label: "Nasıl yazıldı",
      options: HOLIDAY_SOURCES,
      readOnly: true,
    },
  },
  title: "name",
  rules: ({ half_from, kind }): FieldIssue[] =>
    kind === "half_day" && typeof half_from !== "string"
      ? [
          {
            field: "half_from",
            message: "Yarım günde tatilin başladığı saati yazın.",
          },
        ]
      : [],
  list: {
    columns: [
      { field: "day" },
      { field: "name", sortable: false },
      { field: "kind", sortable: false },
      { field: "source", sortable: false, priority: 1 },
    ],
    defaultSort: { field: "day", direction: "desc" },
    filters: [{ id: "day", label: "Tarih", field: "day", kind: "date-range" }],
  },
  import: false,
  export: { columns: ["day", "name", "kind", "half_from"] },
  print: false,
});

export {
  ASSIGNMENT,
  DAY_OVERRIDE,
  HOLIDAY,
  HOLIDAY_KINDS,
  HOLIDAY_SOURCES,
  SCHEDULE,
  SHIFT_TYPE,
};
