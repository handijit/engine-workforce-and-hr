import { formatDateTime } from "@handijitcom/app-kit";
import {
  PatternState,
  TableCard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { ListCount, useMoreList } from "@handijitcom/app-kit/program-react";
import { DataTable, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AskFirst } from "../dialogs/action";
import { useRun } from "../kit";

type TakenFile = {
  readonly id: string;
  readonly fileName: string;
  readonly at: string;
  readonly reader: string;
  readonly added: number;
};

/** Giriş çıkış › Alınan dosyalar: what came from the terminals, each file's readings taken back. */
const TakenFiles = (): ReactElement => {
  const { ask } = useRun();
  const files = useMoreList<TakenFile>("punches.import.list");
  const [undoing, setUndoing] = useState<TakenFile | null>(null);
  return (
    <>
      <TableCard
        footer={files.more !== undefined && <ListCount list={files} />}
      >
        <PatternState
          isLoading={files.data === null}
          error={files.error}
          onRetry={files.reload}
        >
          <DataTable<TakenFile>
            label="Alınan dosyalar"
            rows={files.data?.rows ?? []}
            emptyMessage="Henüz alınan dosya yok."
            getRowKey={({ id }) => id}
            columns={[
              {
                key: "file",
                label: "Dosya",
                readOnly: "log",
                isAlwaysVisible: true,
                render: ({ fileName }) => fileName,
              },
              {
                key: "reader",
                label: "Okuyucu",
                readOnly: "log",
                render: (row) => row.reader,
              },
              {
                key: "at",
                label: "Alındı",
                readOnly: "log",
                render: ({ at }) => formatDateTime(at),
              },
              {
                key: "added",
                label: "Okuma",
                readOnly: "log",
                isNumeric: true,
                render: ({ added }) => added.toLocaleString("tr-TR"),
              },
              {
                key: "actions",
                srLabel: "İşlemler",
                align: "end",
                render: (row) => (
                  <WriteButton
                    type="button"
                    variant={UIVariant.GHOST}
                    size={UISize.XSMALL}
                    aria-label={`${row.fileName}: geri al`}
                    onClick={() => setUndoing(row)}
                  >
                    Geri al
                  </WriteButton>
                ),
              },
            ]}
          />
        </PatternState>
      </TableCard>
      {undoing !== null && (
        <AskFirst
          title="Dosyanın okumaları geri alınsın mı?"
          description={`${undoing.fileName} ile gelen ${undoing.added.toLocaleString("tr-TR")} okuma sayılmaz olur, günler yeniden hesaplanır.`}
          confirmLabel="Geri al"
          onClose={() => setUndoing(null)}
          onConfirm={async () => {
            await ask(
              "punches.import.undo",
              { id: undoing.id },
              { done: "Dosyanın okumaları geri alındı." }
            );
            setUndoing(null);
            files.reload();
          }}
        />
      )}
    </>
  );
};

export { TakenFiles };
