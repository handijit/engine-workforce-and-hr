import type { ContactId } from "@handijitcom/domain-party";
import type { Department, Staff } from "@handijitcom/domain-employee";
import {
  EMPLOYEE_TABLES,
  staffRecord,
} from "@handijitcom/domain-employee/sqlite";
import { ENTRY_CONTROL_TABLES } from "@handijitcom/domain-entry-control/sqlite";
import type {
  Credential,
  CredentialId,
  CredentialKind,
} from "@handijitcom/domain-entry-control";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  BALANCE,
  CREDENTIAL,
  DEPARTMENT,
  EMPLOYEE,
  shiftDay,
  workforceError,
} from "@handijitcom/engine-workforce-and-hr";
import { createStore } from "@handijitcom/data/sqlite";
import { z } from "zod";

import { day, id } from "../input";
import { WORKFORCE_TABLE } from "../schema";
import { STAFF_TYPE } from "../services";
import type { WorkforceWorld } from "../world";
import { assignSchedule, currentSchedule } from "./shifts";

/** The rows of a person that keep their card from being removed. */
const HISTORY = [
  `SELECT 1 FROM entrycontrol_pass WHERE subject_type = '${STAFF_TYPE}' AND subject_id = ?`,
  "SELECT 1 FROM workforce_leave WHERE staff_id = ? AND deleted_at IS NULL",
  "SELECT 1 FROM workforce_leave_entitlement WHERE staff_id = ? AND source <> 'legal' AND deleted_at IS NULL",
  "SELECT 1 FROM workforce_notice WHERE staff_id = ? AND deleted_at IS NULL",
  "SELECT 1 FROM workforce_period_line WHERE staff_id = ?",
] as const;

/** Whether the person has rows that keep their card. */
const hasHistory = ({ data }: WorkforceWorld, staffId: string): boolean =>
  HISTORY.some((sql) => data.db.prepare(sql).get(staffId) !== undefined);

const CARDS = `FROM entrycontrol_credential c WHERE c.contact_type = '${STAFF_TYPE}'
  AND c.contact_id = t.id AND c.active = 1 AND c.deleted_at IS NULL`;

type TermsRow = { id: string; version: number };

/** The person's cards and QR codes that read now. */
const activeCards = (
  { services: { entry } }: WorkforceWorld,
  staffId: string
): readonly Credential[] =>
  entry.credentials.list({
    contact: { type: STAFF_TYPE, id: staffId },
    active: true,
  });

/** Gives a person a card or a QR code of their own. */
const issueCard = (
  { services: { entry } }: WorkforceWorld,
  staffId: string,
  kind: Exclude<CredentialKind, "terminal_user">,
  code: string | null,
  label = ""
): string => {
  if (kind === "card" && code !== null && code !== "")
    if (entry.credentials.byCode(code)?.active === true)
      throw workforceError(
        "CONFLICT",
        "Bu kart numarası bir personelde; önce o kartı pasif yapın.",
        "code"
      );
  return entry.credentials.save({
    id: null,
    kind,
    ...(kind === "qr" || code === null ? {} : { code }),
    contact: { type: STAFF_TYPE, id: staffId },
    label,
  }).id;
};

const needStaff = (
  { services: { employee } }: WorkforceWorld,
  staffId: string
): Staff => {
  const card = employee.staff.get(staffId);
  if (card === null) throw workforceError("NOT_FOUND", "Personel bulunamadı.");
  return card;
};

/**
 * A person a leave, a reading or a month still names, for what only reads: an import taken back
 * before 2.1.3 removed the card of one who had them.
 */
const knownStaff = (world: WorkforceWorld, staffId: string): Staff => {
  const { staff } = world.services.employee;
  const card =
    staff.get(staffId) ??
    (hasHistory(world, staffId) ? staff.get(staffId, { deleted: true }) : null);
  if (card === null) throw workforceError("NOT_FOUND", "Personel bulunamadı.");
  return card;
};

/** The next personnel number after the highest one in use. */
const nextCode = ({ data }: WorkforceWorld): string => {
  const { last } = data.db
    .prepare(
      `SELECT max(CAST(code AS INTEGER)) AS last FROM employee_staff
        WHERE code <> '' AND code NOT GLOB '*[^0-9]*' AND length(code) < 10`
    )
    .get() as { last: number | null };
  return String((last ?? 0) + 1);
};

/** A person's card over the contact, the staff card, the terms, the first card and the pattern. */
const employeeRecord = (world: WorkforceWorld): RecordService => {
  const { clock, data } = world;
  const { employee, entry, party } = world.services;
  const cards = createStore(data, EMPLOYEE_TABLES.staff);
  const terms = createStore(data, WORKFORCE_TABLE.staff_terms);
  const assignments = createStore(data, WORKFORCE_TABLE.schedule_assignment);
  const rights = createStore(data, WORKFORCE_TABLE.leave_entitlement);
  const termsOf = (staffId: string) =>
    terms.list({ where: "staff_id = ?", params: [staffId] })[0] as
      TermsRow | undefined;

  /** Takes back what stands beside a card that has no history; one that has it is refused. */
  const clearBeside = (staffId: string): void => {
    if (hasHistory(world, staffId))
      throw workforceError(
        "BLOCKED",
        "Okuması, izni ya da puantajı olan personel silinmez; “İşten ayrıldı” deyin."
      );
    for (const card of activeCards(world, staffId))
      entry.credentials.remove(card.id, card.version);
    for (const store of [assignments, rights, terms])
      for (const row of store.list({
        where: "staff_id = ?",
        params: [staffId],
      }) as TermsRow[])
        store.remove(row.id, row.version);
  };

  const view = tableView(data, {
    table: EMPLOYEE_TABLES.staff,
    joins: `JOIN party_contact p ON p.id = t.contact_id
      LEFT JOIN employee_department d ON d.id = t.department_id
      LEFT JOIN workforce_staff_terms w ON w.staff_id = t.id AND w.deleted_at IS NULL`,
    select: `t.name AS name, t.code AS code, NULLIF(p.tax_number, '') AS tckn,
      p.birth_date AS birth_date, t.department_id AS department, d.name AS department_name,
      NULLIF(t.title, '') AS title, NULLIF(p.phone_e164, '') AS phone, t.hired_on AS hired_on,
      t.left_on AS left_on, coalesce(w.weekly_minutes, 2700) / 60 AS weekly_hours,
      w.leave_seniority_from AS leave_seniority_from, coalesce(w.night_consent, 0) AS night_consent,
      NULLIF(t.note, '') AS note, t.status = 'active' AS active,
      (SELECT c.code ${CARDS} ORDER BY c.created_at DESC LIMIT 1) AS card_code,
      (SELECT group_concat(DISTINCT CASE c.kind WHEN 'qr' THEN 'QR' ELSE 'Kart' END) ${CARDS})
        AS method, ${BALANCE} AS leave_balance`,
    booleans: ["active", "night_consent"],
    read: ({ id: staffId }) => {
      const schedule = currentSchedule(world, staffId, clock.today());
      return {
        schedule: schedule?.id ?? null,
        schedule_name: schedule?.name ?? null,
      };
    },
    // A person is found by the name, the number, the T.C. number, the phone and the card.
    search: `(t.search || ' ' || p.tax_number || ' ' || ltrim(p.phone_e164, '+') || ' ' || coalesce((SELECT group_concat(workforce_fold(c.code), ' ') ${CARDS}), ''))`,
    name: "t.name_sort",
    sorts: { code: "CAST(t.code AS INTEGER), t.code_key" },
    filters: { active: "(t.status = 'active')", department: "t.department_id" },
  });

  /** The row of a removed person who has history: their page still opens, to be read. */
  const removedRow = (staffId: string): RecordServiceRow | null => {
    const card = cards.get(staffId, { deleted: true });
    if (card === undefined || !hasHistory(world, staffId)) return null;
    const { id: own, version, created_at, updated_at, deleted_at } = card;
    return {
      id: own as string,
      version: version as number,
      created_at: created_at as string,
      updated_at: updated_at as string,
      deleted_at: deleted_at as string,
      name: card["name"],
      code: card["code"],
      hired_on: card["hired_on"],
      left_on: card["left_on"],
      department: card["department_id"],
      title: card["title"] || null,
      note: card["note"] || null,
      active: false,
      weekly_hours: 45,
      night_consent: false,
      // What went with the card.
      ...Object.fromEntries(
        [
          "tckn",
          "birth_date",
          "department_name",
          "phone",
          "leave_seniority_from",
          "card_code",
          "method",
          "leave_balance",
          "schedule",
          "schedule_name",
        ].map((field) => [field, null])
      ),
    };
  };

  const record = staffRecord(data, employee, {
    contacts: party.contacts,
    extra: {
      save: (staffId, { card, value, values }) => {
        const has = (field: string): boolean => Object.hasOwn(values, field);
        const saved = employee.staff.get(staffId) as Staff;
        const code = value("code") as string | null;
        if (card === null || has("code") || has("department"))
          employee.staff.save({
            id: saved.id,
            version: saved.version,
            code: code ?? saved.code ?? nextCode(world),
            departmentId: value("department") as string | null,
          });
        if (has("tckn") || has("birth_date")) {
          const contact = party.contacts.get(
            saved.contactId as ContactId
          ) as NonNullable<ReturnType<typeof party.contacts.get>>;
          party.contacts.save({
            id: contact.id,
            version: contact.version,
            kind: contact.kind,
            taxNumber: (value("tckn") as string | null) ?? "",
            birthDate: value("birth_date") as string | null,
          });
        }
        const row = {
          staff_id: staffId,
          weekly_minutes: ((value("weekly_hours") as number | null) ?? 45) * 60,
          leave_seniority_from: value("leave_seniority_from") as string | null,
          night_consent: value("night_consent") === true,
        };
        const kept = termsOf(staffId);
        if (kept === undefined) terms.insert(row);
        else terms.update(kept.id, kept.version, row);
        const cardCode = values["card_code"] as string | null | undefined;
        const held = activeCards(world, staffId);
        // The row shows one of the cards; it comes back unchanged with any other field.
        if (
          typeof cardCode === "string" &&
          held.every(({ code: own }) => own !== cardCode)
        ) {
          if (held.length > 0)
            throw workforceError(
              "INVALID",
              "Bu personelin kartı var; yenisini Kart ve QR sekmesinden verin.",
              "card_code"
            );
          issueCard(world, staffId, "card", cardCode);
        }
        const scheduleId = values["schedule"];
        if (
          typeof scheduleId === "string" &&
          scheduleId !== currentSchedule(world, staffId, clock.today())?.id
        ) {
          const startsOn =
            card === null
              ? world.periods.openFrom(saved.hiredOn as string)
              : clock.today();
          // One given earlier the same day was a slip: it is replaced, not in the way.
          for (const row of assignments.list({
            where: "staff_id = ? AND starts_on = ? AND ends_on IS NULL",
            params: [staffId, startsOn],
          }) as TermsRow[])
            assignments.remove(row.id, row.version);
          assignSchedule(world, {
            staffId,
            scheduleId,
            startsOn,
            endsOn: null,
          });
        }
      },
      undoInsert: clearBeside,
    },
  }) as RecordService;
  const { save, undoInsert } = record;
  return {
    save,
    undoInsert,
    ...view,
    get: (staffId) => view.get(staffId) ?? removedRow(staffId),
    remove: (item, previous) => {
      clearBeside(item.id);
      record.remove(item, previous);
    },
  };
};

const departmentRecord = ({
  data,
  services: { employee },
}: WorkforceWorld): RecordService => {
  const view = tableView(data, {
    table: EMPLOYEE_TABLES.department,
    select: `t.name AS name, (SELECT count(*) FROM employee_staff s WHERE s.department_id = t.id
      AND s.deleted_at IS NULL AND s.status = 'active') AS staff_count`,
    where: "t.kind = 'department'",
  });
  return {
    ...view,
    save: ({ id: departmentId, values, version }) => {
      const name = values["name"] as string;
      const twin = employee.departments
        .list()
        .find(
          (each: Department) =>
            each.id !== departmentId &&
            each.name.toLocaleLowerCase("tr") === name.toLocaleLowerCase("tr")
        );
      if (twin !== undefined)
        throw workforceError("CONFLICT", "Bu adda bir departman var.", "name");
      return employee.departments.save(
        departmentId === null
          ? { name }
          : { id: departmentId, version: version as number, name }
      ).id;
    },
    remove: (item) => {
      employee.departments.remove(item.id, item.version);
    },
  };
};

const credentialRecord = (world: WorkforceWorld): RecordService => {
  const { data } = world;
  const { entry } = world.services;
  return {
    ...tableView(data, {
      table: ENTRY_CONTROL_TABLES.credential,
      joins: "JOIN employee_staff s ON s.id = t.contact_id",
      select: `t.contact_id AS staff, s.name AS staff_name, s.code AS staff_code, t.kind AS kind,
        t.code AS code, NULLIF(t.label, '') AS label, report_day(t.created_at) AS given_on,
        CASE WHEN t.active = 1 THEN 'active' WHEN t.inactive_reason = 'lost' THEN 'lost'
          ELSE 'passive' END AS state`,
      where: `t.contact_type = '${STAFF_TYPE}' AND t.kind IN ('card', 'qr')`,
      search: "(s.search || ' ' || workforce_fold(t.code))",
      name: "s.name_sort, t.active DESC",
      filters: {
        kind: "t.kind",
        staff: "t.contact_id",
        state:
          "(CASE WHEN t.active = 1 THEN 'active' WHEN t.inactive_reason = 'lost' THEN 'lost' ELSE 'passive' END)",
      },
    }),
    save: ({ id: credentialId, values, version }) => {
      const label = (values["label"] as string | null | undefined) ?? "";
      if (credentialId === null)
        return issueCard(
          world,
          needStaff(world, values["staff"] as string).id,
          values["kind"] as "card" | "qr",
          values["code"] as string | null,
          label
        );
      const card = entry.credentials.get(credentialId as CredentialId);
      return entry.credentials.save({
        id: credentialId as CredentialId,
        version: version as number,
        kind: card?.kind as CredentialKind,
        label,
      }).id;
    },
    remove: ({ id: credentialId, version }) => {
      if (
        data.db
          .prepare(
            "SELECT 1 FROM entrycontrol_pass WHERE credential_id = ? LIMIT 1"
          )
          .get(credentialId) !== undefined
      )
        throw workforceError(
          "BLOCKED",
          "Okuması olan kart silinmez; kullanılmayacaksa “Pasif yap” deyin."
        );
      entry.credentials.remove(credentialId as CredentialId, version);
    },
  };
};

/** Switches off the cards of the people whose last day is over, or who are not in the file any more. */
const stopLeavers = ({
  clock,
  data,
  services: { entry },
}: WorkforceWorld): void => {
  const rows = data.db
    .prepare(
      `SELECT c.id, c.version, c.kind FROM entrycontrol_credential c
        JOIN employee_staff s ON s.id = c.contact_id
        WHERE c.contact_type = '${STAFF_TYPE}' AND c.active = 1 AND c.deleted_at IS NULL
          AND (s.left_on < ? OR s.deleted_at IS NOT NULL)`
    )
    .all(clock.today()) as {
    id: CredentialId;
    version: number;
    kind: CredentialKind;
  }[];
  for (const { id: cardId, kind, version } of rows)
    entry.credentials.save({ id: cardId, version, kind, active: false });
};

/** `staff`: the people, their departments, and the cards and QR codes they are read by. */
const staffModule = (world: WorkforceWorld): OperationTable => {
  const { bridge, clock, data, operations, periods, services } = world;
  const { employee, entry } = services;
  const needCard = (cardId: string) => {
    const card = entry.credentials.get(cardId as CredentialId);
    if (card === null) throw workforceError("NOT_FOUND", "Kart bulunamadı.");
    return card;
  };
  return {
    ...bridge(DEPARTMENT, departmentRecord(world)),
    ...bridge(EMPLOYEE, employeeRecord(world)),
    ...bridge(CREDENTIAL, credentialRecord(world)),
    ...operationTable(operations, "staff", {
      "staff.credential.issue": operation({
        input: z.object({
          staff: id,
          kind: z.enum(["card", "qr"]),
          code: z.string().trim().max(64).nullable().default(null),
        }),
        undo: "Kart verildi",
        run: ({ code, kind, staff }) => ({
          id: issueCard(world, needStaff(world, staff).id, kind, code),
        }),
      }),
      "staff.credential.replace": operation({
        input: z.object({
          id,
          reason: z.enum(["lost", "damaged"]),
          code: z.string().trim().max(64).nullable().default(null),
        }),
        undo: "Kart yenilendi",
        run: ({ code, id: cardId, reason }) => {
          const { kind, version } = needCard(cardId);
          const { credential } = entry.credentials.replace(
            cardId as CredentialId,
            {
              version,
              reason,
              ...(kind === "qr" || code === null ? {} : { code }),
            }
          );
          return { id: credential.id };
        },
      }),
      "staff.credential.stop": operation({
        input: z.object({ id }),
        undo: "Kart pasif yapıldı",
        run: ({ id: cardId }) => {
          const { active, kind, version } = needCard(cardId);
          if (!active)
            throw workforceError("WRONG_STATUS", "Bu kart zaten pasif.");
          entry.credentials.save({
            id: cardId as CredentialId,
            version,
            kind,
            active: false,
          });
          return {};
        },
      }),
      "staff.leave": operation({
        input: z.object({ staff: id, leftOn: day }),
        undo: "Personel ayrıldı",
        run: ({ leftOn, staff }) => {
          const card = needStaff(world, staff);
          if (card.status !== "active")
            throw workforceError("WRONG_STATUS", "Bu personel zaten ayrılmış.");
          if (leftOn > clock.today())
            throw workforceError(
              "INVALID",
              "Çıkış günü bugünden sonra olamaz; ayrıldığı gün işleyin.",
              "leftOn"
            );
          periods.requireOpen(shiftDay(leftOn, 1), null);
          employee.staff.save({
            id: card.id,
            version: card.version,
            status: "left",
            leftOn,
          });
          // On the last day the card still reads: the way out is to come.
          stopLeavers(world);
          return {};
        },
      }),
      "staff.return": operation({
        input: z.object({ staff: id, hiredOn: day }),
        undo: "Personel geri döndü",
        run: ({ hiredOn, staff }) => {
          const card = needStaff(world, staff);
          if (card.status === "active")
            throw workforceError(
              "WRONG_STATUS",
              "Bu personel zaten çalışıyor."
            );
          // The days worked before the way back stay worked.
          createStore(data, WORKFORCE_TABLE.past_employment).insert({
            staff_id: card.id,
            hired_on: card.hiredOn,
            left_on: card.leftOn,
          });
          employee.staff.save({
            id: card.id,
            version: card.version,
            status: "active",
            leftOn: null,
            hiredOn,
          });
          return {};
        },
      }),
    }),
  };
};

export {
  activeCards,
  issueCard,
  knownStaff,
  needStaff,
  staffModule,
  stopLeavers,
};
