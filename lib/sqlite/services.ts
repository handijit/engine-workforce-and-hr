import type { DataContext, ImportProfiles } from "@handijitcom/data/sqlite";
import { createImportProfiles } from "@handijitcom/data/sqlite";
import { createAttachmentStore } from "@handijitcom/domain-attachment/sqlite";
import { createEmployeeService } from "@handijitcom/domain-employee/sqlite";
import type { EmployeeService } from "@handijitcom/domain-employee/sqlite";
import type { HolderClaim } from "@handijitcom/domain-entry-control";
import { createEntryControlService } from "@handijitcom/domain-entry-control/sqlite";
import type { EntryControlService } from "@handijitcom/domain-entry-control/sqlite";
import { createPartyStore } from "@handijitcom/domain-party/sqlite";
import type { PartyStore } from "@handijitcom/domain-party/sqlite";
import { createFollowupService } from "@handijitcom/domain-reminder/sqlite";
import type {
  CompanyClock,
  EngineContext,
} from "@handijitcom/engine-kit/sqlite";
import { minuteOf, dayOf } from "@handijitcom/engine-workforce-and-hr";

import { createCardMove, moveReferences, referencesTo } from "./merge";
import { createEmployments } from "./employment";
import { BY_HAND_UNTIL, WORKFORCE_TABLES } from "./schema";

/** The record type a card or a reading names a person of the staff by. */
const STAFF_TYPE = "employee.staff";

/** The domain packages' services of one open file. */
type WorkforceServices = {
  readonly party: PartyStore;
  readonly employee: EmployeeService;
  /** Readers, cards and QR codes, readings. */
  readonly entry: EntryControlService;
  readonly attachments: ReturnType<typeof createAttachmentStore>;
  /** The saved column layouts of the terminals' files. */
  readonly profiles: ImportProfiles;
  /** Whether a reading of a card is its holder's on that day. */
  readonly holds: (
    claim: Pick<HolderClaim, "credential" | "local" | "subject">
  ) => boolean;
  /** Writes every reading of `work` with one moment of record: a file's readings are known by it. */
  readonly stamped: <T>(at: string, work: () => T) => T;
};

/** The engine's own columns that name a contact or an account, by the record's type. */
const REFERENCES = {
  "party.contact": referencesTo(WORKFORCE_TABLES, "party_contact"),
  "party.account": referencesTo(WORKFORCE_TABLES, "party_account"),
} as const;

/**
 * Whether a reading (`p`) says from when the file knows its days: a reader's does; one written by
 * hand for a day long past is of its person alone, or everybody would be absent since that day.
 * Those written before the rule keep what they said.
 */
const saysStart = (p: string): string =>
  `${p}.subject_type = '${STAFF_TYPE}' AND ${p}.reverses_id IS NULL
    AND (${p}.source <> 'manual' OR ${p}.created_at <= coalesce((SELECT trim(value_json, '"')
      FROM workforce_setting WHERE key = '${BY_HAND_UNTIL}' AND deleted_at IS NULL), ''))`;

/**
 * Whether a reading of a card is its holder's: on a day they work here, and never from before the
 * card was theirs when somebody else had it earlier.
 */
const createHolds = (data: DataContext): WorkforceServices["holds"] => {
  const employments = createEmployments(data.db);
  const earlier = data.db.prepare(
    `SELECT 1 FROM entrycontrol_credential c
      JOIN entrycontrol_credential mine ON mine.id = ?
      WHERE c.code_key = mine.code_key AND c.id <> mine.id
        AND c.created_at < mine.created_at AND c.deleted_at IS NULL LIMIT 1`
  );
  return ({ credential, local, subject }) => {
    // Somebody whose card was taken back has no day here, and reads nothing.
    if (!employments.isOn(subject.id, local.date)) return false;
    return (
      local.date >= dayOf(minuteOf(credential.createdAt)) ||
      earlier.get(credential.id) === undefined
    );
  };
};

/** Makes the domain packages' services over the file, each told what the others need. */
const createServices = (
  { data, events }: EngineContext,
  clock: CompanyClock,
  dedupMinutes: () => number
): WorkforceServices => {
  const onEvent = events.emit;
  // A reading's moment is a business fact: it reads the company's moment, which a sample moves to
  // its past; every other row keeps the file's own stamp.
  let stamp: string | null = null;
  const facts: DataContext = { ...data, now: () => stamp ?? clock.now() };
  const followups = createFollowupService({ context: data, triggers: [] });
  /** Every package in the chain that names a card: a new one is added here with its tables. */
  const moveCard = createCardMove(() => ({
    subjects: [attachments, employee, entry, followups],
    accounts: [],
  }));
  const mover =
    (type: keyof typeof REFERENCES) =>
    (from: string, to: string): void => {
      moveCard(type, from, to);
      moveReferences(data, REFERENCES[type], from, to);
    };
  const party = createPartyStore(data, {
    onEvent,
    onContactMerge: mover("party.contact"),
    onAccountMerge: mover("party.account"),
  });
  const attachments = createAttachmentStore(data);
  const employee = createEmployeeService(data, {
    contacts: party.contacts,
    onEvent,
  });
  const holds = createHolds(data);
  const entry = createEntryControlService(facts, {
    holds,
    repeatSec: () => dedupMinutes() * 60,
    insideHours: 16,
    texts: {
      credentials: {
        codeRequired: "Kart numarasını yazın.",
        codeTaken: "Bu kart numarası başka bir personelde.",
        notFound: "Kart bulunamadı.",
      },
      gate: { pointNotFound: "Okuyucu bulunamadı." },
      passes: {
        notFound: "Okuma bulunamadı.",
        alreadyReversed: "Bu okuma zaten geçersiz.",
        atInFuture: "Gelecekteki bir an yazılamaz.",
      },
      points: {
        codeTaken: "Bu ad başka bir okuyucuda.",
        notFound: "Okuyucu bulunamadı.",
      },
    },
  });
  return {
    party,
    employee,
    entry,
    attachments,
    profiles: createImportProfiles(data),
    holds,
    stamped: (at, work) => {
      stamp = at;
      try {
        return work();
      } finally {
        stamp = null;
      }
    },
  };
};

export type { WorkforceServices };
export { createServices, saysStart, STAFF_TYPE };
