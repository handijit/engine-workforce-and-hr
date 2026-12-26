import { ENTRY_CONTROL_TABLES } from "@handijitcom/domain-entry-control/sqlite";
import { uniqueKey } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type { Store } from "@handijitcom/data/sqlite";
import type {
  PointDirection,
  PointId,
} from "@handijitcom/domain-entry-control";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import {
  instantOf,
  READER,
  workforceError,
} from "@handijitcom/engine-workforce-and-hr";

import type { TodayItem } from "../hooks";
import { nothing } from "../input";
import { MANUAL_CODE } from "../manual-point";
import { WORKFORCE_TABLE } from "../schema";
import type { WorkforceWorld } from "../world";

/** The engine's own part of a reader. */
type ReaderRow = {
  readonly id: string;
  readonly version: number;
  readonly point_id: PointId;
  readonly reads: "card" | "qr";
  readonly profile_id: string | null;
  readonly watch_folder: string;
  readonly watch_error: string;
  readonly active: boolean;
};

const readerStore = ({ data }: WorkforceWorld): Store =>
  createStore(data, WORKFORCE_TABLE.reader);

const readerOf = (world: WorkforceWorld, pointId: string): ReaderRow => {
  // Every point has its reader row: they are written together.
  const [row] = readerStore(world).list({
    where: "point_id = ?",
    params: [pointId],
  });
  return row as ReaderRow;
};

/** Reader kinds as SQL, over the point (`t`) and the reader (`r`). */
const KIND =
  "CASE WHEN t.kind = 'screen' THEN 'screen' WHEN r.reads = 'qr' THEN 'qr_terminal' ELSE 'card_terminal' END";
const LAST_PASS =
  "(SELECT max(p.passed_at) FROM entrycontrol_pass p WHERE p.point_id = t.id AND p.source <> 'manual')";
const LAST_IMPORT =
  "(SELECT max(i.imported_at) FROM workforce_punch_import i WHERE i.point_id = t.id AND i.deleted_at IS NULL)";

const readerRecord = (world: WorkforceWorld): RecordService => {
  const { data } = world;
  const { points } = world.services.entry;
  const store = readerStore(world);
  return {
    ...tableView(data, {
      table: ENTRY_CONTROL_TABLES.point,
      joins:
        "JOIN workforce_reader r ON r.point_id = t.id AND r.deleted_at IS NULL",
      select: `t.name AS name, ${KIND} AS kind, t.direction AS direction, r.active AS active,
        NULLIF(r.watch_folder, '') AS watch_folder, ${LAST_PASS} AS last_pass_at,
        ${LAST_IMPORT} AS last_import_at`,
      booleans: ["active"],
      search: "workforce_fold(t.name)",
      name: "workforce_order(t.name)",
      filters: { active: "r.active", kind: `(${KIND})` },
    }),
    save: ({ id: readerId, values, version }, previous) => {
      const value = (field: string): unknown =>
        Object.hasOwn(values, field) ? values[field] : previous?.[field];
      const name = value("name") as string;
      if (uniqueKey(name) === uniqueKey(MANUAL_CODE))
        throw workforceError("INVALID", "Başka bir ad yazın.", "name");
      const kind = value("kind") as string;
      const point = points.save({
        id: readerId as PointId | null,
        ...(version === null ? {} : { version }),
        code: name,
        name,
        kind: kind === "screen" ? "screen" : "terminal",
        direction: value("direction") as PointDirection,
      });
      const row = {
        point_id: point.id,
        reads: kind === "qr_terminal" ? "qr" : "card",
        active: value("active") as boolean,
      };
      if (readerId === null) store.insert(row);
      else {
        const kept = readerOf(world, point.id);
        store.update(kept.id, kept.version, row);
      }
      return point.id;
    },
    remove: ({ id: readerId, version }, previous) => {
      if (previous["last_pass_at"] !== null)
        throw workforceError(
          "BLOCKED",
          "Okuması olan okuyucu silinmez; “Kullanımda” işaretini kaldırın."
        );
      const kept = readerOf(world, readerId);
      store.remove(kept.id, kept.version);
      points.remove(readerId as PointId, version);
    },
  };
};

/** How a reader stands (screen document section 2). */
type ReaderState = "unused" | "error" | "waiting" | "silent" | "current";

type ReaderStatus = {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly kind: string;
  readonly direction: string;
  readonly active: boolean;
  readonly state: ReaderState;
  readonly lastPassAt: string | null;
  readonly lastImportAt: string | null;
  readonly folder: string;
  /** Why the watched folder's last file was not taken. */
  readonly error: string;
};

/**
 * Every reader and whether its readings come: silent when nothing came for the hours of the
 * setting although a whole shift passed meanwhile, so a weekend is no silence.
 */
const readerStatuses = ({
  data,
  minuteNow,
  setting,
}: WorkforceWorld): readonly ReaderStatus[] => {
  const now = instantOf(minuteNow());
  const since = instantOf(minuteNow() - setting("devices.silentHours") * 60);
  const rows = data.db
    .prepare(
      `SELECT t.id, t.version, t.name, t.direction, ${KIND} AS kind, r.active, r.watch_folder AS folder,
          r.watch_error AS error, ${LAST_PASS} AS lastPassAt, ${LAST_IMPORT} AS lastImportAt
        FROM entrycontrol_point t
        JOIN workforce_reader r ON r.point_id = t.id AND r.deleted_at IS NULL
        WHERE t.deleted_at IS NULL ORDER BY workforce_order(t.name), t.id`
    )
    .all() as (Omit<ReaderStatus, "state" | "active"> & {
    active: number;
  })[];
  const shift = data.db.prepare(
    "SELECT 1 FROM workforce_day WHERE planned_end > ? AND planned_end < ? LIMIT 1"
  );
  const stateOf = ({
    active,
    error,
    lastPassAt,
  }: (typeof rows)[number]): ReaderState => {
    if (active === 0) return "unused";
    if (error !== "") return "error";
    if (lastPassAt === null) return "waiting";
    return lastPassAt < since && shift.get(lastPassAt, now) !== undefined
      ? "silent"
      : "current";
  };
  return rows.map((row) => ({
    ...row,
    active: row.active === 1,
    state: stateOf(row),
  }));
};

/** `devices`: the readers, and whether their readings come. */
const devicesModule = (world: WorkforceWorld): OperationTable => {
  const { bridge, hooks, operations } = world;
  hooks.todayItems.push(() =>
    readerStatuses(world).flatMap<TodayItem>(({ error, id, name, state }) => {
      if (state === "error")
        return [
          {
            group: "folder",
            id,
            record: id,
            title: `${name}: dosya okunamadı`,
            text: error,
            tone: "danger",
          },
        ];
      return state === "silent"
        ? [
            {
              group: "reader",
              id,
              record: id,
              title: `${name}: kayıt gelmiyor`,
              text: "Son vardiyanın hiç okuması yok.",
              tone: "danger",
            },
          ]
        : [];
    })
  );
  return {
    ...bridge(READER, readerRecord(world)),
    ...operationTable(operations, "devices", {
      "devices.status": operation({
        input: nothing,
        run: () => readerStatuses(world),
      }),
      /** The entry screen of this computer, in a file that has no reader; once. */
      "devices.setup": operation({
        input: nothing,
        write: true,
        run: () => {
          if (readerStatuses(world).length > 0) return { added: 0 };
          world.record(READER.id).save(
            {
              id: null,
              version: null,
              values: {
                name: "Giriş ekranı",
                kind: "screen",
                direction: "both",
                active: true,
              },
            },
            null
          );
          return { added: 1 };
        },
      }),
    }),
  };
};

export type { ReaderRow, ReaderState, ReaderStatus };
export { devicesModule, readerOf, readerStatuses, readerStore };
