import type { ColumnMapping, SampledSheet } from "@handijitcom/data";
import {
  applyImportProfile,
  missingRequired,
  newId,
  toImportProfile,
} from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type {
  Credential,
  PassId,
  Point,
  PointId,
} from "@handijitcom/domain-entry-control";
import { codeKey } from "@handijitcom/domain-entry-control";
import {
  operation,
  operationTable,
  readPage,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  dayOf,
  dayStart,
  dayText,
  countedPunches,
  instantOf,
  minuteOf,
  shiftDay,
  timeMinutes,
  timeOf,
  workforceError,
} from "@handijitcom/engine-workforce-and-hr";
import { z } from "zod";

import { createPunchReader } from "../days";
import { createEmployments } from "../employment";
import { day, id, nothing, range, reason, time, whyIfTold } from "../input";
import { manualPoint } from "../manual-point";
import { periodText } from "../periods";
import { readPlans } from "../planner";
import { createDayRules } from "../rule-past";
import {
  findsMoments,
  PUNCH_FIELDS,
  punchRows,
  readPunchFile,
  rowDay,
  shownCell,
} from "../punch-file";
import type { PunchCells, PunchFile } from "../punch-file";
import { WORKFORCE_TABLE } from "../schema";
import { STAFF_TYPE } from "../services";
import type { WorkforceWorld } from "../world";
import { readerOf, readerStore } from "./devices";
import type { ReaderRow } from "./devices";
import { activeCards, issueCard, needStaff } from "./staff";

/** How many picked files wait for their wizard. */
const KEPT_FILES = 3;
/** How many of a file's bad rows and unknown cards are told one by one. */
const TOLD_ERRORS = 2_000;

/** A card nobody holds, with the readings it has. */
type UnknownCard = {
  readonly code: string;
  readonly count: number;
  readonly firstAt: string;
  readonly lastAt: string;
  readonly readers: string;
  /** Why its readings are nobody's though it has a holder; empty without one. */
  readonly why: string;
};

type RowError = { readonly row: number; readonly message: string };

/** What a file brings, before and after it is taken. */
type PunchCount = {
  readonly rows: number;
  readonly added: number;
  /** Read already, by an earlier file. */
  readonly duplicates: number;
  /** Rows of a card nobody holds. */
  readonly unknown: number;
  /** Rows of an approved month. */
  readonly closed: number;
  readonly errorCount: number;
  readonly errors: readonly RowError[];
  /** The numbers nobody holds, the most read first. */
  readonly unknownCodeCount: number;
  readonly unknownCodes: readonly {
    readonly code: string;
    readonly count: number;
  }[];
};

const mappingInput = z.record(z.string(), z.number().int().min(0).nullable());
const fileInput = z.object({
  token: z.string().max(64),
  reader: id,
  mapping: mappingInput,
});

/** `punches`: a terminal's file, the entry screen, readings by hand and unknown cards. */
const punchesModule = (world: WorkforceWorld): OperationTable => {
  const { clock, data, hooks, operations, periods, services } = world;
  const { entry, holds, profiles, stamped } = services;
  const imports = createStore(data, WORKFORCE_TABLE.punch_import);
  const files = new Map<string, PunchFile>();

  const pointOf = (readerId: string): Point => {
    const point = entry.points.get(readerId as PointId);
    if (point === null)
      throw workforceError("NOT_FOUND", "Okuyucu bulunamadı.", "reader");
    return point;
  };
  const isTaken = (readerId: string, hash: string): boolean =>
    imports.list({
      where: "point_id = ? AND file_hash = ?",
      params: [readerId, hash],
    }).length > 0;

  /** The reader's columns from its last file, over what the file itself shows. */
  const mappingFor = (reader: ReaderRow, file: PunchFile): ColumnMapping => {
    const profile =
      reader.profile_id === null ? undefined : profiles.get(reader.profile_id);
    if (profile === undefined) return file.mapping;
    const sheet: SampledSheet = { name: "", sample: [file.headers] };
    const { mapping, missing } = applyImportProfile(
      profile.settings,
      [sheet],
      PUNCH_FIELDS
    );
    return missing.length === 0 && findsMoments(file, mapping)
      ? mapping
      : file.mapping;
  };

  /** The rows of a file that may be taken, and how many are of closed months. */
  const openRows = (
    file: PunchFile,
    mapping: ColumnMapping,
    point: Point
  ): {
    readonly rows: readonly { line: number; cells: PunchCells }[];
    readonly closed: number;
    readonly period: string;
  } => {
    const missing = missingRequired(mapping, PUNCH_FIELDS);
    if (missing.length > 0)
      throw workforceError(
        "INVALID",
        `Şu sütunları seçin: ${missing.join(", ")}.`,
        "mapping"
      );
    const rows = punchRows(file, mapping, point.direction);
    const months = new Set(periods.closed());
    if (months.size === 0) return { rows, closed: 0, period: "" };
    let period = "";
    const open = rows.filter(({ cells }) => {
      const month = rowDay(cells)?.slice(0, 7) ?? "";
      if (!months.has(month)) return true;
      period = month;
      return false;
    });
    return { rows: open, closed: rows.length - open.length, period };
  };

  /** Runs entry-control's import over the rows; without `apply` nothing is written. */
  const process = (
    file: PunchFile,
    mapping: ColumnMapping,
    point: Point,
    isWritten: boolean
  ): PunchCount => {
    const { closed, period, rows } = openRows(file, mapping, point);
    const { report } = entry.imports.passLog.process(
      {
        kind: entry.imports.passLog.kind,
        fileName: file.fileName,
        pointId: point.id,
        firstRowNumber: 0,
      },
      rows.map(({ cells }) => cells),
      isWritten
    );
    if (
      isWritten &&
      report.createCount === 0 &&
      report.skipCount === 0 &&
      closed > 0
    )
      throw workforceError(
        "PERIOD_LOCKED",
        `Dosyadaki okumalar onaylı bir aya ait: ${periodText(period)}. Almak için Puantaj'dan kilidi açın.`
      );
    const bad = report.issues.filter(({ severity }) => severity === "error");
    const badRows = new Set(bad.map(({ row }) => row));
    if (isWritten && report.createCount === 0 && report.skipCount === 0)
      throw workforceError(
        "INVALID",
        bad[0]?.message ?? "Dosyada okuma yok.",
        "file"
      );
    const cards = new Map<string, Credential | null>();
    const codes = new Map<string, { code: string; count: number }>();
    for (const [index, { cells }] of rows.entries()) {
      if (badRows.has(index)) continue;
      const code = shownCell(cells.code);
      const key = codeKey(code);
      let card = cards.get(key);
      if (card === undefined) {
        card = entry.credentials.byCode(code);
        cards.set(key, card);
      }
      const subject = card?.contact ?? null;
      if (
        card !== null &&
        subject !== null &&
        holds({
          credential: card,
          subject,
          local: { date: rowDay(cells) as string } as never,
        })
      )
        continue;
      codes.set(key, { code, count: (codes.get(key)?.count ?? 0) + 1 });
    }
    const unknownCodes = [...codes.values()].sort((a, b) => b.count - a.count);
    return {
      rows: rows.length + closed,
      added: report.createCount,
      duplicates: report.skipCount,
      unknown: unknownCodes.reduce((sum, { count }) => sum + count, 0),
      closed,
      errorCount: badRows.size,
      errors: bad.slice(0, TOLD_ERRORS).map(({ message, row }) => ({
        row: (rows[row] as { line: number }).line,
        message,
      })),
      unknownCodeCount: unknownCodes.length,
      unknownCodes: unknownCodes.slice(0, TOLD_ERRORS),
    };
  };

  /** Keeps the file's columns as the reader's, for the next file and the watched folder. */
  const keepProfile = (
    reader: ReaderRow,
    file: PunchFile,
    mapping: ColumnMapping,
    name: string
  ): string => {
    const settings = toImportProfile({ mapping, headers: file.headers });
    const kept =
      reader.profile_id === null ? undefined : profiles.get(reader.profile_id);
    if (kept === undefined)
      return profiles.save({ kind: `punches:${reader.id}`, name, settings }).id;
    if (JSON.stringify(kept.settings) !== JSON.stringify(settings))
      profiles.update(kept.id, kept.version, { settings });
    return kept.id;
  };

  /** Takes a file whole: its readings, its line among the files, its columns for the next one. */
  const take = (
    file: PunchFile,
    readerId: string,
    mapping: ColumnMapping
  ): PunchCount & { readonly id: string } => {
    const point = pointOf(readerId);
    const reader = readerOf(world, readerId);
    if (isTaken(readerId, file.hash))
      throw workforceError(
        "CONFLICT",
        "Bu dosya daha önce alınmış; okumaları kayıtlarda.",
        "file"
      );
    const at = clock.now();
    const count = stamped(at, () => process(file, mapping, point, true));
    const profileId = keepProfile(reader, file, mapping, point.name);
    const row = imports.insert({
      point_id: point.id,
      file_hash: file.hash,
      file_name: file.fileName,
      imported_at: at,
      profile_id: profileId,
      rows: count.rows,
      added: count.added,
      duplicates: count.duplicates,
      unknown: count.unknown,
      closed: count.closed,
      errors_json: count.errors.map(({ message, row: line }) => ({
        row: line,
        message,
      })),
    });
    const fresh = readerOf(world, readerId);
    if (fresh.profile_id !== profileId || fresh.watch_error !== "")
      readerStore(world).update(fresh.id, fresh.version, {
        profile_id: profileId,
        watch_error: "",
      });
    return { id: row["id"] as string, ...count };
  };

  const fileOf = (token: string): PunchFile => {
    const file = files.get(token);
    if (file === undefined)
      throw workforceError(
        "NOT_FOUND",
        "Dosya artık açık değil; yeniden seçin.",
        "file"
      );
    return file;
  };

  /** Refuses a reading of a day whose month is closed: the day its shift says, not the calendar. */
  const requireOpenPunch = (staffId: string, at: number): void => {
    const { split } = readPlans(data).of(staffId);
    const [own] = split([{ id: "", at, pointId: "", way: null }]).keys();
    periods.requireOpen(own as string);
  };

  /**
   * Refuses a way out before everything read that day: the day would begin with it. A day with no
   * reading takes it, and waits for its way in.
   */
  const requireWayIn = (staffId: string, at: number): void => {
    const { split } = readPlans(data).of(staffId);
    const on = dayOf(at);
    const read = createPunchReader(data)(
      staffId,
      shiftDay(on, -1),
      shiftDay(on, 1)
    );
    const [own] = split([{ id: "", at, pointId: "", way: null }]).keys();
    const first = split(read).get(own as string)?.own[0];
    if (first === undefined || first.at < at) return;
    throw workforceError(
      "INVALID",
      `Çıkış girişten önce olamaz: günün ilk okuması ${timeOf(first.at)}. Daha geç bir saat yazın ya da önce girişi ekleyin.`,
      "time"
    );
  };

  const needPass = (passId: string) => {
    const pass = entry.passes.get(passId as PassId);
    if (pass === null) throw workforceError("NOT_FOUND", "Okuma bulunamadı.");
    return pass;
  };

  /** Why a reading of a card that has a holder is not theirs; empty for a card nobody holds. */
  const holderNote = (code: string): string => {
    const holder = entry.credentials.byCode(code)?.contact ?? null;
    if (holder === null) return "";
    const today = clock.today();
    const stays = createEmployments(data.db).of(holder.id);
    const next = stays.find(({ from }) => from > today);
    if (next !== undefined)
      return `Kartın sahibinin işe girişi ${dayText(next.from)}`;
    return stays.length > 0 && stays.every(({ to }) => to !== null)
      ? "Kartın sahibi işten ayrılmış"
      : "";
  };

  /** Every card nobody holds, the last read first; one read in two spellings is one card. */
  const unknownCards = (): readonly UnknownCard[] => {
    const cards = new Map<string, Omit<UnknownCard, "why">>();
    for (const row of data.db
      .prepare(
        `SELECT p.presented_code AS code, count(*) AS count, min(p.passed_at) AS firstAt,
            max(p.passed_at) AS lastAt, group_concat(DISTINCT o.name) AS readers
          FROM entrycontrol_pass p JOIN entrycontrol_point o ON o.id = p.point_id
          WHERE p.decision = 'allow' AND p.reversed_by IS NULL AND p.reverses_id IS NULL
            AND p.subject_id IS NULL
          GROUP BY p.presented_code ORDER BY lastAt DESC, p.presented_code`
      )
      .all() as Omit<UnknownCard, "why">[]) {
      const key = codeKey(row.code);
      const seen = cards.get(key);
      cards.set(
        key,
        seen === undefined
          ? row
          : {
              ...seen,
              count: seen.count + row.count,
              firstAt: seen.firstAt < row.firstAt ? seen.firstAt : row.firstAt,
            }
      );
    }
    return [...cards.values()].map((card) => ({
      ...card,
      why: holderNote(card.code),
    }));
  };

  hooks.todayItems.push(() => {
    const codes = unknownCards();
    return codes.length === 0
      ? []
      : [
          {
            group: "unknown",
            id: "unknown",
            record: "",
            title: `${String(codes.length)} tanınmayan kart`,
            text: "Hangi personelin olduğunu seçin; okumaları onun gününe geçer.",
            tone: "warning",
          },
        ];
  });

  return operationTable(operations, "punches", {
    /** A picked file's table and the columns found in it; main reads the bytes. */
    "punches.import.read": operation({
      input: z.object({
        reader: id,
        fileName: z.string().min(1).max(255),
        bytes: z.instanceof(Uint8Array),
      }),
      run: ({ bytes, fileName, reader }) => {
        pointOf(reader);
        const file = readPunchFile(fileName, bytes);
        const token = newId();
        files.set(token, file);
        for (const old of [...files.keys()].slice(0, -KEPT_FILES))
          files.delete(old);
        return {
          token,
          fileName,
          rows: file.rows.length,
          headers: file.headers,
          sample: file.rows.slice(0, 5).map((row) => row.map(shownCell)),
          mapping: mappingFor(readerOf(world, reader), file),
          isTaken: isTaken(reader, file.hash),
        };
      },
    }),
    "punches.import.preview": operation({
      input: fileInput,
      run: ({ mapping, reader, token }) =>
        process(fileOf(token), mapping, pointOf(reader), false),
    }),
    "punches.import.commit": operation({
      input: fileInput,
      write: true,
      run: ({ mapping, reader, token }) => {
        const result = take(fileOf(token), reader, mapping);
        files.delete(token);
        return result;
      },
    }),
    "punches.import.list": operation({
      input: z.object({
        offset: z.number().int().min(0).default(0),
        limit: z.number().int().min(1).max(500).default(50),
      }),
      run: ({ limit, offset }) =>
        readPage<Record<string, unknown>>(data.db, {
          select: `i.id, i.file_name AS fileName, i.imported_at AS at, o.name AS reader,
            i.rows, i.added, i.duplicates, i.unknown, i.closed,
            json_array_length(i.errors_json) AS errors`,
          from: "workforce_punch_import i JOIN entrycontrol_point o ON o.id = i.point_id",
          where: { sql: "i.deleted_at IS NULL", params: [] },
          orderBy: "i.imported_at DESC, i.id DESC",
          offset,
          limit,
        }),
    }),
    /** Takes a file back: every reading it brought gets its reversing row. */
    "punches.import.undo": operation({
      input: z.object({ id }),
      write: true,
      run: ({ id: importId }) => {
        const row = imports.get(importId);
        if (row === undefined)
          throw workforceError("NOT_FOUND", "Alınan dosya bulunamadı.");
        const passes = data.db
          .prepare(
            `SELECT id, date(passed_at, '+3 hours') AS day FROM entrycontrol_pass
              WHERE point_id = ? AND created_at = ? AND source = 'file' AND reverses_id IS NULL`
          )
          .all(row["point_id"] as string, row["imported_at"] as string) as {
          id: PassId;
          day: string;
        }[];
        for (const on of new Set(passes.map((pass) => pass.day)))
          periods.requireOpen(on);
        let undone = 0;
        for (const [index, pass] of passes.entries())
          undone += entry.imports.passLog.undo({
            id: index + 1,
            passId: pass.id,
          }).done;
        imports.remove(importId, row["version"] as number);
        return { undone };
      },
    }),
    "punches.folder.watch": operation({
      input: z.object({
        reader: id,
        folder: z.string().trim().max(1000).nullable(),
      }),
      write: true,
      run: ({ folder, reader }) => {
        if (pointOf(reader).kind === "screen")
          throw workforceError(
            "INVALID",
            "Giriş ekranının dosyası olmaz.",
            "reader"
          );
        const row = readerOf(world, reader);
        readerStore(world).update(row.id, row.version, {
          watch_folder: folder ?? "",
          watch_error: "",
        });
        return {};
      },
    }),
    /** The folders main watches. */
    "punches.folder.list": operation({
      input: nothing,
      run: () =>
        readerStore(world)
          .list({ where: "watch_folder <> '' AND active = 1" })
          .map((row) => ({
            reader: row["point_id"] as string,
            folder: row["watch_folder"] as string,
          })),
    }),
    /** A file main found in a watched folder; a refusal is kept and told on Bugün. */
    "punches.folder.take": operation({
      input: z.object({
        reader: id,
        fileName: z.string().min(1).max(255),
        bytes: z.instanceof(Uint8Array),
      }),
      write: true,
      run: ({ bytes, fileName, reader }) => {
        try {
          return data.transaction(() => {
            const file = readPunchFile(fileName, bytes);
            // A file taken by hand before is done with; it goes to the others.
            if (isTaken(reader, file.hash)) return { isDone: true, added: 0 };
            const mapping = mappingFor(readerOf(world, reader), file);
            return { isDone: true, added: take(file, reader, mapping).added };
          });
        } catch (error) {
          const row = readerOf(world, reader);
          const text = `${fileName}: ${(error as Error).message}`;
          if (row.watch_error !== text)
            readerStore(world).update(row.id, row.version, {
              watch_error: text,
            });
          return { isDone: false, added: 0 };
        }
      },
    }),
    "punches.screen.scan": operation({
      input: z.object({ reader: id.optional(), code: z.string().max(256) }),
      write: true,
      run: ({ code, reader }) => {
        const point = entry.points
          .list()
          .find(
            (each) =>
              each.kind === "screen" &&
              (reader === undefined || each.id === reader) &&
              readerOf(world, each.id).active
          );
        if (point === undefined)
          throw workforceError(
            "NOT_FOUND",
            "Kullanımda bir giriş ekranı yok; Ayarlar › Cihazlar'dan ekleyin.",
            "reader"
          );
        const pass = entry.passes.record({ pointId: point.id, code });
        return {
          isKnown: pass.subject !== null,
          name:
            pass.subject === null ? "" : needStaff(world, pass.subject.id).name,
          way: pass.direction,
          at: pass.passedAt,
          code: pass.code,
          why: pass.subject === null ? holderNote(pass.code) : "",
        };
      },
    }),
    "punches.manual.add": operation({
      input: z.object({
        staff: id,
        day,
        time,
        way: z.enum(["in", "out"]),
        reason,
      }),
      write: true,
      run: ({ day: on, reason: why, staff, time: clockTime, way }) => {
        const person = needStaff(world, staff);
        if (!createEmployments(world.data.db).isOn(person.id, on))
          throw workforceError(
            "INVALID",
            "Personel o gün burada çalışmıyordu.",
            "day"
          );
        const at = dayStart(on) + timeMinutes(clockTime);
        if (at > world.minuteNow())
          throw workforceError(
            "INVALID",
            "Gelecekteki bir saat yazılamaz.",
            "time"
          );
        requireOpenPunch(staff, at);
        if (way === "out") requireWayIn(staff, at);
        return {
          id: entry.passes.addManual({
            pointId: manualPoint(world),
            subject: { type: STAFF_TYPE, id: staff },
            at: instantOf(at),
            direction: way,
            reason: why,
          }).id,
        };
      },
    }),
    "punches.void": operation({
      input: z.object({ id, reason: whyIfTold }),
      write: true,
      run: ({ id: passId, reason: why }) => {
        const pass = needPass(passId);
        if (pass.subject !== null)
          requireOpenPunch(pass.subject.id, minuteOf(pass.passedAt));
        entry.passes.reverse(pass.id, { reason: why });
        return {};
      },
    }),
    /** Counts a reading left out before again: written anew as it was, for the log is only added to. */
    "punches.void.reverse": operation({
      input: z.object({ id }),
      write: true,
      run: ({ id: passId }) => {
        const pass = needPass(passId);
        if (
          pass.subject === null ||
          pass.reversedBy === null ||
          pass.reversesId !== null
        )
          throw workforceError("WRONG_STATUS", "Bu okuma zaten sayılıyor.");
        const at = minuteOf(pass.passedAt);
        requireOpenPunch(pass.subject.id, at);
        if (
          data.db
            .prepare(
              `SELECT 1 FROM entrycontrol_pass WHERE subject_id = ? AND passed_at = ?
                AND decision = 'allow' AND reversed_by IS NULL AND reverses_id IS NULL
                AND deleted_at IS NULL`
            )
            .get(pass.subject.id, pass.passedAt) !== undefined
        )
          throw workforceError("WRONG_STATUS", "Bu okuma zaten sayılıyor.");
        entry.passes.addManual({
          pointId: manualPoint(world),
          subject: pass.subject,
          at: pass.passedAt,
          direction: pass.direction,
          reason: "Geçersiz sayılması geri alındı",
        });
        return {};
      },
    }),
    /** A person's readings, with what counts and why the others do not. */
    "punches.list": operation({
      input: z.object({ staff: id, ...range }),
      run: ({ from, staff, to }) => {
        const rows = data.db
          .prepare(
            `SELECT p.id, p.passed_at, p.point_id, o.name AS reader, p.direction, p.source,
                p.message, p.decision, r.message AS void_reason, p.reversed_by
              FROM entrycontrol_pass p JOIN entrycontrol_point o ON o.id = p.point_id
              LEFT JOIN entrycontrol_pass r ON r.id = p.reversed_by
              WHERE p.subject_type = '${STAFF_TYPE}' AND p.subject_id = ? AND p.reverses_id IS NULL
                AND p.passed_at >= ? AND p.passed_at < ? AND p.deleted_at IS NULL
              ORDER BY p.passed_at, p.id`
          )
          .all(
            staff,
            instantOf(dayStart(from)),
            instantOf(dayStart(to) + 1440)
          ) as {
          id: string;
          passed_at: string;
          point_id: string;
          reader: string;
          direction: "in" | "out";
          source: "live" | "file" | "manual";
          message: string;
          decision: "allow" | "deny";
          void_reason: string | null;
          reversed_by: string | null;
        }[];
        const ruleOf = createDayRules(data, world.setting);
        const counted = new Set(
          [
            ...countedPunches(
              rows
                .filter(
                  (row) => row.reversed_by === null && row.decision === "allow"
                )
                .map((row) => ({
                  id: row.id,
                  at: minuteOf(row.passed_at),
                  pointId: row.point_id,
                  way: null,
                })),
              readPlans(data).of(staff).split,
              (on) => ruleOf(on).dedupMinutes
            ).values(),
          ].flatMap(({ own, stray }) =>
            [...own, ...stray].map((punch) => punch.id)
          )
        );
        return rows.map((row) => {
          let state = "counted";
          if (row.reversed_by !== null) state = "void";
          else if (row.decision === "deny") state = "denied";
          else if (!counted.has(row.id)) state = "repeat";
          const at = minuteOf(row.passed_at);
          return {
            id: row.id,
            day: dayOf(at),
            time: timeOf(at),
            reader: row.reader,
            way: row.direction,
            source: row.source,
            state,
            reason: row.message,
            voidReason: row.void_reason ?? "",
          };
        });
      },
    }),
    "punches.unknown.list": operation({
      input: nothing,
      run: unknownCards,
    }),
    /** Gives a person the card nobody held, with the readings it already has. */
    "punches.unknown.assign": operation({
      input: z.object({ code: z.string().trim().min(1).max(64), staff: id }),
      write: true,
      run: ({ code, staff }) => {
        const person = needStaff(world, staff);
        const kept = activeCards(world, staff).find(
          (card) => codeKey(card.code) === codeKey(code)
        );
        const credentialId =
          kept?.id ?? issueCard(world, person.id, "card", code);
        const { assigned, skipped } = entry.passes.assign({
          credentialId: credentialId as Credential["id"],
        });
        return { assigned, skipped };
      },
    }),
  });
};

export type { PunchCount };
export { punchesModule };
