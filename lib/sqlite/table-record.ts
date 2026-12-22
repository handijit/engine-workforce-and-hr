import { createStore } from "@handijitcom/data/sqlite";
import type { Row } from "@handijitcom/data";
import type { DataContext } from "@handijitcom/data/sqlite";
import type {
  FilterValue,
  RecordService,
  RecordServiceRow,
} from "@handijitcom/engine-kit";
import {
  allOf,
  fieldOf,
  inClause,
  readPage,
  searchClause,
} from "@handijitcom/engine-kit/sqlite";
import type { Clause } from "@handijitcom/engine-kit/sqlite";

import { WORKFORCE_TABLE } from "./schema";
import type { WorkforceTableName } from "./schema";

/** A save as a table record's own part sees it. */
type TableChange = {
  /** A field after the save: the value given, else the stored one, else null. */
  readonly value: (field: string) => unknown;
  readonly previous: RecordServiceRow | null;
};

/** A record read from one of the engine's tables (`t`), whose rules a definition cannot say. */
type TableViewSpec = {
  /** The table read, by its whole name. */
  readonly from: string;
  /** The record's fields as columns, beside the common ones. */
  readonly select: string;
  /** Joins after `<table> t`. */
  readonly joins?: string;
  /** What every row of the record passes. */
  readonly where?: string;
  readonly booleans?: readonly string[];
  /** The fields read beside the row (its child rows). */
  readonly read?: (row: RecordServiceRow) => Readonly<Record<string, unknown>>;
  readonly sorts?: Readonly<Record<string, string>>;
  /** A filter's column, or its clause. */
  readonly filters?: Readonly<
    Record<string, string | ((value: FilterValue) => Clause)>
  >;
  /** The folded search column, or an expression over `workforce_fold`. */
  readonly search: string;
  /** The order after the one asked for. */
  readonly name: string;
};

/** The same, written from its form. */
type TableRecordSpec = Omit<TableViewSpec, "from"> & {
  readonly table: WorkforceTableName;
  /** The row's columns after a save. */
  readonly write: (change: TableChange) => Row;
  /** Writes what stands beside the row, in the save's transaction. */
  readonly saved?: (id: string, change: TableChange) => void;
  /** Puts right what rested on the row, in the removal's transaction. */
  readonly removed?: (row: RecordServiceRow) => void;
  /** Throws when the record is in use. */
  readonly canRemove?: (row: RecordServiceRow) => void;
};

/** Yes or no as a filter's clause; empty when it is not set. */
const flagClause = (column: string, value: FilterValue): Clause =>
  typeof value === "boolean"
    ? { sql: `${column} = ${value ? 1 : 0}`, params: [] }
    : inClause(column, value);

/** How a record of one of the engine's tables is listed and read. */
const tableView = (
  data: DataContext,
  {
    from: source,
    select,
    joins = "",
    where = "",
    booleans = [],
    read = () => ({}),
    sorts = {},
    filters = {},
    name,
    search: searched,
  }: TableViewSpec
): Pick<RecordService, "get" | "list"> => {
  const from = `${source} t ${joins}`;
  const columns = `t.id AS id, t.version AS version, t.created_at AS created_at,
    t.updated_at AS updated_at, t.deleted_at AS deleted_at, ${select}`;
  const live = allOf([
    { sql: "t.deleted_at IS NULL", params: [] },
    { sql: where, params: [] },
  ]);
  const asRow = (raw: RecordServiceRow): RecordServiceRow => {
    const row = {
      ...raw,
      ...Object.fromEntries(booleans.map((field) => [field, raw[field] === 1])),
    };
    return { ...row, ...read(row) };
  };
  const get = (id: string): RecordServiceRow | null => {
    const raw = data.db
      .prepare(`SELECT ${columns} FROM ${from} WHERE ${live.sql} AND t.id = ?`)
      .get(id) as RecordServiceRow | undefined;
    return raw === undefined ? null : asRow(raw);
  };
  return {
    list: ({ search, filters: asked, sort, offset, limit }) => {
      const direction = sort.direction === "desc" ? "DESC" : "ASC";
      const sorted = sorts[sort.field];
      const page = readPage<RecordServiceRow>(data.db, {
        select: columns,
        from,
        where: allOf([
          live,
          searchClause(searched, search),
          ...Object.entries(asked).map(([id, value]) => {
            const filter = filters[id] as NonNullable<
              TableViewSpec["filters"]
            >[string];
            return typeof filter === "string"
              ? flagClause(filter, value)
              : filter(value);
          }),
        ]),
        orderBy:
          sorted === undefined
            ? `${name.replace(/^([^,]+)/, `$1 ${direction}`)}, t.id`
            : `${sorted} ${direction}, ${name}, t.id`,
        offset,
        limit,
      });
      return { rows: page.rows.map(asRow), total: page.total };
    },
    get,
  };
};

/** The record service of one of the engine's tables. */
const tableRecord = (
  data: DataContext,
  {
    table,
    write,
    saved = () => undefined,
    removed = () => undefined,
    canRemove = () => undefined,
    ...view
  }: TableRecordSpec
): Required<Omit<RecordService, "undoInsert" | "restore">> => {
  const store = createStore(data, WORKFORCE_TABLE[table]);
  const { get, list } = tableView(data, {
    ...view,
    from: `workforce_${table}`,
  });
  return {
    list,
    get,
    save: ({ id, version, values }, previous) => {
      const change = { value: fieldOf(values, previous), previous };
      const row = write(change);
      const savedId = (
        id === null
          ? store.insert(row)
          : store.update(id, version as number, row)
      ).id as string;
      saved(savedId, change);
      return savedId;
    },
    remove: ({ id, version }, previous) => {
      canRemove(previous);
      store.remove(id, version);
      removed(previous);
    },
  };
};

export type { TableChange, TableRecordSpec };
export { tableRecord, tableView };
