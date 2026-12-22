import type { FieldIssue } from "@handijitcom/data";
import { defineRecord } from "@handijitcom/engine-kit";

import { DAY_CODES } from "../rules/day";

/** What a leave's and a notice's files are kept under. */
const LEAVE_ENTITY = "workforce.leave";
const NOTICE_ENTITY = "workforce.notice";

const LEAVE_UNITS = Object.freeze([
  { value: "day", label: "Gün" },
  { value: "hour", label: "Saat" },
] as const);

const ENTITLEMENT_SOURCES = Object.freeze([
  { value: "legal", label: "Yasal hak" },
  { value: "opening", label: "Açılış bakiyesi" },
  { value: "manual", label: "Elle" },
] as const);

const staffField = {
  kind: "ref",
  label: { term: "staff" },
  record: "employee",
  display: "name",
  table: "employee_staff",
  required: true,
} as const;

/** İzin türü (`leave.type`). */
const LEAVE_TYPE = defineRecord({
  id: "leave_type",
  module: "leave",
  class: "main",
  channel: "leave.type",
  terms: { one: "leaveType", many: "leaveType.plural" },
  fields: {
    code: { kind: "text", label: "Kod", required: true, maxLength: 20 },
    name: { kind: "text", label: "Ad", required: true, maxLength: 60 },
    day_code: {
      kind: "text",
      label: "Puantaj kodu",
      required: true,
      maxLength: 2,
      help: "Puantaj tablosunda görünen bir ya da iki harf.",
    },
    paid: { kind: "boolean", label: "Ücretli", default: true },
    annual: { kind: "boolean", label: "Yıllık izin bakiyesinden düşer" },
    needs_document: { kind: "boolean", label: "Belge ister" },
    active: { kind: "boolean", label: "Kullanımda", default: true },
  },
  title: "name",
  rules: ({ day_code }): FieldIssue[] =>
    (Object.values(DAY_CODES) as string[]).includes(String(day_code))
      ? [
          {
            field: "day_code",
            message:
              "X, H, G ve D programın kendi kodlarıdır; başka harf seçin.",
          },
        ]
      : [],
  list: {
    columns: [
      { field: "code" },
      { field: "name" },
      { field: "day_code", sortable: false },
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

/** İzin (`leave.leave`). */
const LEAVE = defineRecord({
  id: "leave",
  module: "leave",
  class: "main",
  channel: "leave.leave",
  terms: { one: "leave", many: "leave.plural" },
  fields: {
    staff: staffField,
    type: {
      kind: "ref",
      label: "İzin türü",
      record: "leave_type",
      display: "name",
      table: "workforce_leave_type",
      required: true,
    },
    starts_on: { kind: "date", label: "Başlangıç", required: true },
    ends_on: { kind: "date", label: "Bitiş", required: true },
    unit: {
      kind: "choice",
      label: "Birim",
      options: LEAVE_UNITS,
      required: true,
      default: "day",
    },
    from_time: { kind: "time-of-day", label: "Saat başı" },
    to_time: { kind: "time-of-day", label: "Saat sonu" },
    note: { kind: "text", label: "Not", maxLength: 500, multiline: true },
    work_days: { kind: "integer", label: "Gün", readOnly: true },
    minutes: { kind: "integer", label: "Dakika", readOnly: true },
    day_code: { kind: "text", label: "Puantaj kodu", readOnly: true },
    /** The type asks for a document and none is kept yet. */
    lacks_document: {
      kind: "boolean",
      label: "Belge bekleniyor",
      readOnly: true,
    },
  },
  title: "staff",
  rules: ({ ends_on, from_time, starts_on, to_time, unit }): FieldIssue[] => {
    if (String(ends_on) < String(starts_on))
      return [{ field: "ends_on", message: "Bitiş başlangıçtan önce olamaz." }];
    if (unit !== "hour") return [];
    if (starts_on !== ends_on)
      return [
        { field: "ends_on", message: "Saatlik izin tek gün içinde olur." },
      ];
    return typeof from_time === "string" &&
      typeof to_time === "string" &&
      from_time !== to_time
      ? []
      : [{ field: "to_time", message: "İznin saatlerini yazın." }];
  },
  list: {
    columns: [
      { field: "staff" },
      { field: "type", sortable: false },
      { field: "starts_on" },
      { field: "ends_on", sortable: false },
      { field: "work_days", sortable: false },
    ],
    defaultSort: { field: "starts_on", direction: "desc" },
    filters: [
      { id: "type", label: "İzin türü", field: "type", kind: "ref" },
      { id: "staff", label: { term: "staff" }, field: "staff", kind: "ref" },
      {
        id: "range",
        label: "Tarih",
        field: "starts_on",
        kind: "date-range",
      },
    ],
  },
  import: {
    headers: {
      staff: ["personel", "ad soyad", "çalışan"],
      type: ["izin türü", "tür"],
      starts_on: ["başlangıç", "izin başlangıcı"],
      ends_on: ["bitiş", "izin bitişi"],
    },
  },
  export: {
    columns: ["staff", "type", "starts_on", "ends_on", "work_days", "note"],
  },
  print: false,
});

/** Hak satırı (`leave.entitlement`): a ledger, corrected by another row. */
const ENTITLEMENT = defineRecord({
  id: "entitlement",
  module: "leave",
  class: "main",
  channel: "leave.entitlement",
  terms: { one: "entitlement", many: "entitlement.plural" },
  fields: {
    staff: staffField,
    accrued_on: { kind: "date", label: "Hak günü", required: true },
    days: {
      kind: "integer",
      label: "Gün",
      required: true,
      min: -365,
      max: 365,
      help: "Fazla yazılan hakkı eksi günle düzeltin.",
    },
    source: {
      kind: "choice",
      label: "Nasıl yazıldı",
      options: ENTITLEMENT_SOURCES,
      required: true,
      default: "opening",
    },
    note: { kind: "text", label: "Not", maxLength: 300 },
  },
  title: "staff",
  rules: ({ days, source }): FieldIssue[] => {
    if (source === "legal")
      return [
        {
          field: "source",
          message: "Yasal hakkı program kendisi yazar; Elle seçin.",
        },
      ];
    return days === 0 ? [{ field: "days", message: "Gün sıfır olamaz." }] : [];
  },
  list: {
    columns: [
      { field: "staff" },
      { field: "accrued_on" },
      { field: "days", sortable: false },
      { field: "source", sortable: false },
    ],
    defaultSort: { field: "accrued_on", direction: "desc" },
    filters: [
      { id: "source", label: "Nasıl yazıldı", field: "source", kind: "choice" },
      { id: "staff", label: { term: "staff" }, field: "staff", kind: "ref" },
    ],
  },
  import: {
    headers: {
      staff: ["personel", "ad soyad", "çalışan"],
      accrued_on: ["tarih", "hak günü"],
      days: ["gün", "kalan izin", "bakiye"],
    },
  },
  export: { columns: ["staff", "accrued_on", "days", "source", "note"] },
  print: false,
});

/** Aydınlatma kaydı (`consent.notice`): the day a person was told, and the signed paper. */
const NOTICE = defineRecord({
  id: "notice",
  module: "consent",
  class: "main",
  channel: "consent.notice",
  terms: { one: "notice", many: "notice.plural" },
  fields: {
    staff: staffField,
    given_on: { kind: "date", label: "Verildiği gün", required: true },
    note: { kind: "text", label: "Not", maxLength: 300 },
  },
  title: "staff",
  list: {
    columns: [
      { field: "staff" },
      { field: "given_on" },
      { field: "note", sortable: false, priority: 1 },
    ],
    defaultSort: { field: "given_on", direction: "desc" },
    filters: [
      { id: "staff", label: { term: "staff" }, field: "staff", kind: "ref" },
    ],
  },
  import: false,
  export: false,
  print: false,
});

export {
  ENTITLEMENT,
  ENTITLEMENT_SOURCES,
  LEAVE,
  LEAVE_ENTITY,
  LEAVE_TYPE,
  LEAVE_UNITS,
  NOTICE,
  NOTICE_ENTITY,
};
