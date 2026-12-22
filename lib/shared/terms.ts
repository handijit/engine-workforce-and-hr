import { createTerms } from "@handijitcom/engine-kit";

/**
 * The engine's words by key: a record names itself with them (`terms`) and a sector may say one
 * its own way with all its forms (`plural`, `acc`).
 */
const ENGINE_TERMS = createTerms({
  staff: "Personel",
  "staff.plural": "Personel",
  "staff.acc": "personeli",
  department: "Departman",
  "department.plural": "Departmanlar",
  "department.acc": "departmanı",
  credential: "Kart / QR",
  "credential.plural": "Kart ve QR",
  "credential.acc": "kartı",
  reader: "Okuyucu",
  "reader.plural": "Okuyucular",
  "reader.acc": "okuyucuyu",
  shiftType: "Vardiya türü",
  "shiftType.plural": "Vardiya türleri",
  "shiftType.acc": "vardiya türünü",
  schedule: "Çalışma düzeni",
  "schedule.plural": "Çalışma düzenleri",
  "schedule.acc": "çalışma düzenini",
  assignment: "Kim hangi düzende",
  "assignment.plural": "Kim hangi düzende",
  "assignment.acc": "satırı",
  override: "Tek gün değişikliği",
  "override.plural": "Tek gün değişiklikleri",
  "override.acc": "değişikliği",
  holiday: "Tatil",
  "holiday.plural": "Tatiller",
  "holiday.acc": "tatili",
  leaveType: "İzin türü",
  "leaveType.plural": "İzin türleri",
  "leaveType.acc": "izin türünü",
  leave: "İzin",
  "leave.plural": "İzinler",
  "leave.acc": "izni",
  entitlement: "İzin hakkı",
  "entitlement.plural": "İzin hakları",
  "entitlement.acc": "izin hakkını",
  notice: "Aydınlatma kaydı",
  "notice.plural": "Aydınlatma kayıtları",
  "notice.acc": "aydınlatma kaydını",
});

export { ENGINE_TERMS };
