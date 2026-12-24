import {
  useEngine,
  useProgramRecordCells,
} from "@handijitcom/app-kit/program-react";
import { RecordLink } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";

type ListedRow = { readonly id: string };

type EditableOptions<Row> = {
  /** A cell was saved: the list is read again. */
  readonly onChanged: () => void | Promise<void>;
  /** The record's name opens it; not needed where the table does not show the name. */
  readonly onOpen?: (row: Row) => void;
  /** A value of a row the program does not let change: its cell is only read. */
  readonly isClosed?: (row: Row, key: string) => boolean;
};

/**
 * A record's list edited in its cells (TASARIM section 6): a column whose key is a field of the
 * record takes the field's cell, one that says its own `edit` or `readOnly` keeps it, and the
 * record's name is the link that opens it.
 */
const useEditableColumns = <Row extends ListedRow>(
  record: string,
  { isClosed, onChanged, onOpen }: EditableOptions<Row>
): ((columns: readonly DataTableColumn<Row>[]) => DataTableColumn<Row>[]) => {
  const { recordOf } = useEngine();
  const title = recordOf(record)?.title;
  const cells = useProgramRecordCells<Row & Readonly<Record<string, unknown>>>(
    record,
    { onChanged }
  );
  const fieldCell = (key: string): Partial<DataTableColumn<Row>> => {
    const cell = cells(key) as Pick<DataTableColumn<Row>, "edit" | "readOnly">;
    const { edit } = cell;
    if (edit === undefined || isClosed === undefined) return cell;
    return {
      edit: {
        draw: (slot) =>
          isClosed(slot.row, key) ? slot.render(slot.row) : edit.draw(slot),
      },
    };
  };
  return (columns) =>
    columns.map((column) => {
      if (column.key === title && onOpen !== undefined)
        return {
          ...column,
          readOnly: "page",
          render: (row, index) => (
            <RecordLink onOpen={() => onOpen(row)}>
              {column.render?.(row, index)}
            </RecordLink>
          ),
        };
      return column.edit === undefined && column.readOnly === undefined
        ? { ...column, ...fieldCell(column.key) }
        : column;
    });
};

export { useEditableColumns };
