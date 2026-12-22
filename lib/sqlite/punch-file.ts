import type {
  CellValue,
  ColumnMapping,
  ImportField,
  Sheet,
} from "@handijitcom/data";
import { detectHeaderRow, headersOf, suggestMapping } from "@handijitcom/data";
import { readSpreadsheet } from "@handijitcom/data/sheet";
import { canonicalJson } from "@handijitcom/data";
import { sha256Hex } from "@handijitcom/data/sqlite";
import {
  cellDirection,
  cellInstant,
  PASS_IMPORT_FIELDS,
} from "@handijitcom/domain-entry-control";
import type { PointDirection } from "@handijitcom/domain-entry-control";
import {
  dayOf,
  minuteOf,
  workforceError,
} from "@handijitcom/engine-workforce-and-hr";

const ZONE = "Europe/Istanbul";
/** Extensions the reader knows as text; a terminal's `attlog.dat` is one too. */
const TEXT_FILE = /\.(csv|tsv|txt|xlsx|xls)$/i;
const SAMPLE_ROWS = 30;

/** The columns a terminal's file may have. The reader is chosen beside the file, never read. */
const PUNCH_FIELDS: readonly ImportField[] = PASS_IMPORT_FIELDS.filter(
  ({ key }) => key !== "point"
);

/** A terminal's file, read: its table with a header row above it. */
type PunchFile = {
  readonly fileName: string;
  /** Of the file's content: the same file under another name is the same. */
  readonly hash: string;
  readonly headers: readonly string[];
  /** The rows under the header. */
  readonly rows: readonly (readonly CellValue[])[];
  /** The line the first row is on in the file, counted from 1. */
  readonly firstLine: number;
  /** The columns found by their headers, or by what is in them when the file has none. */
  readonly mapping: ColumnMapping;
};

/** A cell as the wizard shows it. */
const shownCell = (cell: CellValue): string =>
  cell instanceof Date
    ? cell.toISOString().slice(0, 16).replace("T", " ")
    : String(cell ?? "").trim();

const isMoment = (date: CellValue, time: CellValue): boolean =>
  cellInstant(date, time, ZONE) !== null;

/** The columns of a file without headers, told by its first row; no date is no such file. */
const guessColumns = (row: readonly CellValue[]): ColumnMapping | null => {
  const date = row.findIndex(
    (cell) =>
      shownCell(cell).length > 5 &&
      (isMoment(cell, null) || isMoment(cell, "00:00"))
  );
  if (date < 0) return null;
  const isWhole = isMoment(row[date] as CellValue, null);
  const time = isWhole
    ? -1
    : row.findIndex(
        (cell, index) =>
          index !== date &&
          shownCell(cell).includes(":") &&
          isMoment(row[date] as CellValue, cell)
      );
  const code = row.findIndex(
    (cell, index) => index !== date && index !== time && shownCell(cell) !== ""
  );
  return {
    ...Object.fromEntries(PUNCH_FIELDS.map(({ key }) => [key, null])),
    code: code < 0 ? null : code,
    date,
    time: time < 0 ? null : time,
  };
};

/** Whether a mapping finds a moment where it looks for one, in one of the first rows. */
const findsMoments = (
  { rows }: Pick<PunchFile, "rows">,
  { date, time }: ColumnMapping
): boolean =>
  typeof date === "number" &&
  rows
    .slice(0, SAMPLE_ROWS)
    .some((row) =>
      isMoment(
        row[date] ?? null,
        typeof time === "number" ? (row[time] ?? null) : null
      )
    );

const letterOf = (index: number): string =>
  `Sütun ${String.fromCharCode(65 + (index % 26))}`;

/** Reads a terminal's file whole, from its bytes. */
const readPunchFile = (fileName: string, bytes: Uint8Array): PunchFile => {
  const result = readSpreadsheet(
    bytes,
    TEXT_FILE.test(fileName) ? fileName : `${fileName}.txt`
  );
  if (!result.ok) throw workforceError("INVALID", result.message, "file");
  const rows =
    (result.sheets as Sheet[]).find((sheet) => sheet.rows.length > 0)?.rows ??
    [];
  const first = rows.findIndex((row) =>
    row.some((cell) => shownCell(cell) !== "")
  );
  if (first < 0) throw workforceError("INVALID", "Dosya boş.", "file");
  const hash = sha256Hex(canonicalJson(rows.map((row) => row.map(shownCell))));
  const guessed = guessColumns(rows[first] as CellValue[]);
  if (guessed !== null)
    return {
      fileName,
      hash,
      headers: (rows[first] as CellValue[]).map((_cell, index) =>
        letterOf(index)
      ),
      rows: rows.slice(first),
      firstLine: first + 1,
      mapping: guessed,
    };
  const sample = rows.slice(0, SAMPLE_ROWS).map((row) => row.map(shownCell));
  const headerRow = detectHeaderRow(sample, PUNCH_FIELDS);
  const headers = headersOf(sample, headerRow);
  return {
    fileName,
    hash,
    headers,
    rows: rows.slice(headerRow + 1),
    firstLine: headerRow + 2,
    mapping: suggestMapping(headers, PUNCH_FIELDS),
  };
};

/** A row's cells by field, for entry-control's import. */
type PunchCells = {
  readonly code: CellValue;
  readonly date: CellValue;
  readonly time: CellValue;
  readonly direction: CellValue;
  readonly result: CellValue;
};

/**
 * A file's rows as the import reads them, empty lines left out. The way a row says is taken only
 * from a reader of both ways and only when it is a way: terminals write their own numbers there.
 */
const punchRows = (
  { firstLine, rows }: Pick<PunchFile, "firstLine" | "rows">,
  mapping: ColumnMapping,
  direction: PointDirection
): readonly { readonly line: number; readonly cells: PunchCells }[] => {
  const at = (row: readonly CellValue[], field: string): CellValue => {
    const column = mapping[field];
    return typeof column === "number" ? (row[column] ?? null) : null;
  };
  return rows.flatMap((row, index) => {
    if (row.every((cell) => shownCell(cell) === "")) return [];
    const way = at(row, "direction");
    return [
      {
        line: firstLine + index,
        cells: {
          code: at(row, "code"),
          date: at(row, "date"),
          time: at(row, "time"),
          direction:
            direction === "both" && cellDirection(way) !== undefined
              ? way
              : null,
          result: at(row, "result"),
        },
      },
    ];
  });
};

/** The day a row was read on; null when its moment cannot be read. */
const rowDay = ({ date, time }: PunchCells): string | null => {
  const instant = cellInstant(date, time, ZONE);
  return instant === null ? null : dayOf(minuteOf(instant));
};

export type { PunchCells, PunchFile };
export {
  findsMoments,
  PUNCH_FIELDS,
  punchRows,
  readPunchFile,
  rowDay,
  shownCell,
};
