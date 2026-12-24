import { formatDateTime } from "@handijitcom/app-kit";
import { WholeNumberInput, WriteButton } from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  useEngine,
  useLoad,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import type { SettingsSectionState } from "@handijitcom/app-kit/program-react";
import { READER_KINDS } from "@handijitcom/engine-workforce-and-hr";
import {
  Alert,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { ReaderStatus } from "../answers";
import { act, Badge, labelIn, READER_STATES, useDesk, useRun } from "../kit";
import { useEditableColumns } from "../parts/editable";

/** Okuyucular: the terminals, and their watched folders. */
const Readers = (): ReactElement => {
  const { call } = useEngine();
  const { isBusy, run } = useRun();
  const desk = useDesk();
  const readers = useLoad(
    () => call<readonly ReaderStatus[]>("devices.status"),
    []
  );
  const [editing, setEditing] = useState<Readonly<
    Record<string, unknown>
  > | null>(null);
  const [isAdding, setAdding] = useState(false);
  const { reload } = readers;
  const edit = (id: string): Promise<void> =>
    act(async () =>
      setEditing(
        await call<Readonly<Record<string, unknown>>>("devices.point:get", id)
      )
    );
  const editable = useEditableColumns<ReaderStatus>("devices.point", {
    onChanged: reload,
    onOpen: ({ id }) => void edit(id),
  });
  const watch = (id: string): Promise<void> =>
    act(async () => {
      if ((await desk.pickFolder(id)) === null) return;
      toast.success("Klasör izleniyor; yeni dosyalar kendiliğinden alınır.");
      reload();
    });
  const leave = async (id: string): Promise<void> => {
    await run(
      "punches.folder.watch",
      { reader: id, folder: null },
      { done: "Klasör artık izlenmiyor." }
    );
    reload();
  };
  const check = (): Promise<void> =>
    act(async () => {
      const count = await desk.checkFolders();
      toast.success(
        count === 0 ? "Yeni dosya yok." : `${String(count)} dosya alındı.`
      );
      reload();
    });
  const rows = readers.data ?? [];
  return (
    <div className="workforce-stack">
      {readers.error !== null && <Alert tone="danger">{readers.error}</Alert>}
      <div className="workforce-actions">
        {rows.some(({ folder }) => folder !== "") && (
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() => void check()}
          >
            Klasörlere şimdi bak
          </WriteButton>
        )}
        <WriteButton
          type="button"
          variant={UIVariant.SECONDARY}
          isNew
          onClick={() => setAdding(true)}
        >
          Yeni okuyucu
        </WriteButton>
      </div>
      <DataTable<ReaderStatus>
        label="Okuyucular"
        rows={rows}
        isLoading={readers.data === null && readers.error === null}
        emptyMessage="Henüz okuyucu yok."
        getRowKey={({ id }) => id}
        onRowActivate={({ id }) => void edit(id)}
        columns={editable([
          {
            key: "name",
            label: "Ad",
            isAlwaysVisible: true,
            render: ({ name }) => name,
          },
          {
            key: "kind",
            label: "Tür",
            render: ({ kind }) => labelIn(READER_KINDS, kind),
          },
          {
            key: "state",
            label: "Durum",
            readOnly: "computed",
            render: ({ state }) => <Badge of={READER_STATES} value={state} />,
          },
          {
            key: "last",
            label: "Son okuma",
            readOnly: "computed",
            render: ({ lastPassAt }) =>
              lastPassAt === null ? "–" : formatDateTime(lastPassAt),
          },
          {
            key: "folder",
            label: "İzlenen klasör",
            readOnly: "page",
            render: ({ error, folder }) =>
              folder === "" ? (
                "–"
              ) : (
                <span className="workforce-path">
                  {error === "" ? folder : `${folder}: ${error}`}
                </span>
              ),
          },
          {
            key: "actions",
            srLabel: "İşlemler",
            align: "end",
            render: ({ folder, id, kind, name }) =>
              kind === "screen" ? null : (
                <WriteButton
                  type="button"
                  variant={UIVariant.GHOST}
                  size={UISize.XSMALL}
                  className="workforce-row-act"
                  isLoading={isBusy}
                  aria-label={`${name}: ${folder === "" ? "klasör izle" : "izlemeyi bırak"}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    void (folder === "" ? watch(id) : leave(id));
                  }}
                >
                  {folder === "" ? "Klasör izle" : "İzlemeyi bırak"}
                </WriteButton>
              ),
          },
        ])}
      />
      {(isAdding || editing !== null) && (
        <ProgramRecordDialog
          record="point"
          row={editing as never}
          fields={["name", "kind", "direction", "active"]}
          title={editing === null ? "Yeni okuyucu" : "Okuyucuyu değiştir"}
          onClose={() => {
            setAdding(false);
            setEditing(null);
          }}
          onSaved={() => {
            setAdding(false);
            setEditing(null);
            reload();
          }}
        />
      )}
    </div>
  );
};

const SILENT = "devices.silentHours";

/** Ayarlar › Cihazlar: the readers, and when one that says nothing is told of. */
const useDeviceSettings = (): SettingsSectionState => {
  const settings = useSettingsForm<{ readonly hours: string }>({
    keys: [SILENT],
    read: (values) => ({ hours: String(values[SILENT]) }),
    write: ({ hours }) => ({ [SILENT]: Number(hours) }),
    check: ({ hours }): Record<string, string> =>
      hours === "" ? { [SILENT]: "Boş bırakılmaz." } : {},
  });
  return {
    isDirty: settings.isDirty,
    isSaving: settings.isSaving,
    onSave: settings.save,
    content: (
      <div className="workforce-stack">
        <Readers />
        <FormGrid>
          <FormGridItem span={6}>
            <Field
              label="Okuyucudan kayıt gelmeyince uyar"
              hint="Bugün ekranında uyarı çıkar."
              error={settings.errors[SILENT]}
            >
              {(props) => (
                <WholeNumberInput
                  {...props}
                  unit="saat"
                  value={settings.form?.hours ?? ""}
                  onChange={(hours) => settings.setForm({ hours })}
                />
              )}
            </Field>
          </FormGridItem>
        </FormGrid>
      </div>
    ),
  };
};

export { useDeviceSettings };
