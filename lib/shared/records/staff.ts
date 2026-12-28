import { STAFF_FIELDS } from "@handijitcom/domain-employee";
import { defineRecord } from "@handijitcom/engine-kit";

/** How a person is read: nothing of the body, ever (engine document section 3.4). */
const CREDENTIAL_KINDS = Object.freeze([
  { value: "card", label: "Kart" },
  { value: "qr", label: "QR" },
] as const);

const CREDENTIAL_STATES = Object.freeze([
  { value: "active", label: "Etkin" },
  { value: "lost", label: "Kayıp" },
  { value: "passive", label: "Pasif" },
] as const);

/** Whether a person works here, in words. */
const STAFF_STATE = Object.freeze({ active: "Çalışıyor", left: "Ayrıldı" });

/** Personel (`staff.employee`): the person's card, their terms, and their first card and pattern. */
const EMPLOYEE = defineRecord({
  id: "employee",
  module: "staff",
  class: "main",
  channel: "staff.employee",
  terms: { one: "staff", many: "staff.plural" },
  fields: {
    name: STAFF_FIELDS.name,
    code: {
      kind: "text",
      label: "Sicil no",
      maxLength: 40,
      search: true,
      help: "Boş bırakırsanız sıradaki numara verilir.",
    },
    tckn: { kind: "tckn", label: "T.C. kimlik no", search: true },
    birth_date: { kind: "date", label: "Doğum tarihi" },
    department: {
      kind: "ref",
      label: "Departman",
      record: "department",
      display: "name",
      table: "employee_department",
    },
    title: STAFF_FIELDS.title,
    phone: STAFF_FIELDS.phone,
    hired_on: { ...STAFF_FIELDS.hired_on, required: true },
    left_on: {
      ...STAFF_FIELDS.left_on,
      label: "İşten çıkış",
      readOnly: true,
    },
    weekly_hours: {
      kind: "integer",
      label: "Haftalık çalışma (saat)",
      min: 0,
      max: 45,
      default: 45,
    },
    leave_seniority_from: {
      kind: "date",
      label: "Kıdem başlangıcı",
      help: "İşe giriş gününden başkaysa yazın; yıllık izin hakkı bu güne göre hesaplanır.",
    },
    night_consent: {
      kind: "boolean",
      label: "7,5 saati aşan gece çalışmasına yazılı onayı var",
      help: "Yalnız turizm, özel güvenlik ve sağlık işinde geçerlidir.",
    },
    note: STAFF_FIELDS.note,
    /** A new person's card and pattern, written with the person. */
    card_code: { kind: "text", label: "Kart no", maxLength: 64 },
    schedule: {
      kind: "ref",
      label: "Çalışma düzeni",
      record: "schedule",
      display: "name",
      table: "workforce_schedule",
    },
    method: { kind: "text", label: "Kart / QR", readOnly: true },
    leave_balance: {
      kind: "integer",
      label: "İzin bakiyesi",
      readOnly: true,
    },
    active: { ...STAFF_FIELDS.active, readOnly: true },
  },
  title: "name",
  rules: ({ birth_date, hired_on, leave_seniority_from }) => [
    ...(typeof birth_date === "string" && birth_date >= String(hired_on)
      ? [
          {
            field: "birth_date",
            message: "Doğum tarihi işe girişten önce olmalı.",
          },
        ]
      : []),
    ...(typeof leave_seniority_from === "string" &&
    typeof birth_date === "string" &&
    leave_seniority_from <= birth_date
      ? [
          {
            field: "leave_seniority_from",
            message: "Kıdem başlangıcı doğum tarihinden sonra olmalı.",
          },
        ]
      : []),
  ],
  list: {
    columns: [
      { field: "code" },
      { field: "name" },
      { field: "department", sortable: false },
      { field: "method", sortable: false, priority: 1 },
      { field: "schedule", sortable: false, priority: 1 },
      { field: "leave_balance", sortable: false, priority: 2 },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Çalışıyor", field: "active", kind: "boolean" },
      {
        id: "department",
        label: "Departman",
        field: "department",
        kind: "ref",
      },
    ],
  },
  import: {
    key: "code",
    headers: {
      name: ["personel", "ad soyad", "adı soyadı", "çalışan"],
      code: ["sicil no", "sicil", "personel no"],
      tckn: ["tc", "tckn", "tc kimlik no", "kimlik no"],
      birth_date: ["doğum tarihi"],
      department: ["bölüm", "birim"],
      title: ["görev", "unvan"],
      phone: ["telefon", "cep"],
      hired_on: ["işe giriş", "işe başlama", "giriş tarihi"],
      leave_seniority_from: ["kıdem başlangıcı", "kıdem tarihi"],
      card_code: ["kart no", "kart numarası"],
      schedule: ["çalışma düzeni", "vardiya düzeni"],
    },
  },
  export: {
    columns: [
      "code",
      "name",
      "tckn",
      "birth_date",
      "department",
      "title",
      "phone",
      "hired_on",
      "left_on",
      "weekly_hours",
      "leave_seniority_from",
      "method",
      "schedule",
      "leave_balance",
    ],
  },
  print: false,
});

/** Departman (`staff.department`). */
const DEPARTMENT = defineRecord({
  id: "department",
  module: "staff",
  class: "main",
  channel: "staff.department",
  terms: { one: "department", many: "department.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true, maxLength: 120 },
    staff_count: { kind: "integer", label: "Personel", readOnly: true },
  },
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "staff_count", sortable: false }],
    defaultSort: { field: "name", direction: "asc" },
  },
  import: false,
  export: false,
  print: false,
});

/** Kart / QR (`staff.credential`): what a person is read by. */
const CREDENTIAL = defineRecord({
  id: "credential",
  module: "staff",
  class: "main",
  channel: "staff.credential",
  terms: { one: "credential", many: "credential.plural" },
  fields: {
    staff: {
      kind: "ref",
      label: { term: "staff" },
      record: "employee",
      display: "name",
      table: "employee_staff",
      required: true,
    },
    kind: {
      kind: "choice",
      label: "Tür",
      options: CREDENTIAL_KINDS,
      required: true,
      default: "card",
    },
    code: {
      kind: "text",
      label: "Kart no",
      maxLength: 64,
      search: true,
      help: "QR seçerseniz kod kendiliğinden üretilir.",
    },
    label: { kind: "text", label: "Not", maxLength: 200 },
    given_on: { kind: "date", label: "Verildiği gün", readOnly: true },
    state: {
      kind: "choice",
      label: "Durum",
      options: CREDENTIAL_STATES,
      readOnly: true,
    },
  },
  title: "code",
  rules: ({ code, kind }) =>
    kind === "card" && (code === null || code === "")
      ? [{ field: "code", message: "Kart numarasını yazın." }]
      : [],
  list: {
    columns: [
      { field: "code", sortable: false },
      { field: "kind", sortable: false },
      { field: "staff", sortable: false },
      { field: "state", sortable: false },
    ],
    defaultSort: { field: "code", direction: "asc" },
    filters: [
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
      { id: "state", label: "Durum", field: "state", kind: "choice" },
      { id: "staff", label: { term: "staff" }, field: "staff", kind: "ref" },
    ],
  },
  import: {
    headers: {
      staff: ["personel", "ad soyad", "çalışan"],
      code: ["kart no", "kart numarası", "kart"],
      kind: ["tür"],
    },
  },
  export: { columns: ["code", "kind", "staff", "state"] },
  print: false,
});

export {
  CREDENTIAL,
  CREDENTIAL_KINDS,
  CREDENTIAL_STATES,
  DEPARTMENT,
  EMPLOYEE,
  STAFF_STATE,
};
