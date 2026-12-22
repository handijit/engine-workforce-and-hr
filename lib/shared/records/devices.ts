import { defineRecord } from "@handijitcom/engine-kit";

/** What a reader is. A terminal gives its readings as a file; the entry screen is this computer. */
const READER_KINDS = Object.freeze([
  { value: "card_terminal", label: "Kartlı terminal" },
  { value: "qr_terminal", label: "QR terminali" },
  { value: "screen", label: "Giriş ekranı" },
] as const);

const READER_DIRECTIONS = Object.freeze([
  { value: "both", label: "Giriş ve çıkış" },
  { value: "in", label: "Yalnız giriş" },
  { value: "out", label: "Yalnız çıkış" },
] as const);

/** Okuyucu (`devices.point`). */
const READER = defineRecord({
  id: "point",
  module: "devices",
  class: "main",
  channel: "devices.point",
  terms: { one: "reader", many: "reader.plural" },
  fields: {
    name: { kind: "text", label: "Ad", required: true, maxLength: 32 },
    kind: {
      kind: "choice",
      label: "Tür",
      options: READER_KINDS,
      required: true,
      default: "card_terminal",
    },
    direction: {
      kind: "choice",
      label: "Yön",
      options: READER_DIRECTIONS,
      required: true,
      default: "both",
    },
    active: { kind: "boolean", label: "Kullanımda", default: true },
    watch_folder: { kind: "text", label: "İzlenen klasör", readOnly: true },
    last_pass_at: { kind: "instant", label: "Son okuma", readOnly: true },
    last_import_at: { kind: "instant", label: "Son alım", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "kind", sortable: false },
      { field: "last_pass_at", sortable: false },
      { field: "last_import_at", sortable: false, priority: 1 },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
      { id: "kind", label: "Tür", field: "kind", kind: "choice" },
    ],
  },
  import: false,
  export: false,
  print: false,
});

export { READER, READER_DIRECTIONS, READER_KINDS };
