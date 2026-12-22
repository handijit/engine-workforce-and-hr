import { formatDateTime } from "@handijitcom/app-kit";
import { WholeNumberInput, WriteButton } from "@handijitcom/app-kit/react";
import {
  ProgramRecordDialog,
  RecordListSettings,
  useEngine,
  useLoad,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import type { SettingsSectionState } from "@handijitcom/app-kit/program-react";
import { READER_KINDS } from "@handijitcom/engine-workforce-and-hr";
import {
  Alert,
  Button,
  Checkbox,
  DataTable,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  StatusBadge,
  TableCheckbox,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { ReaderStatus } from "../answers";
import { AskFirst } from "../dialogs/action";
import { NoticeDialog } from "../dialogs/staff";
import {
  act,
  Badge,
  dayText,
  labelIn,
  monthText,
  useDesk,
  useRun,
} from "../kit";
import type { Named, Toned } from "../kit";

const used = <
  Row extends { readonly active: boolean },
>(): DataTableColumn<Row> => ({
  key: "active",
  label: "Kullanımda",
  render: (row) => (row.active ? "Evet" : "Hayır"),
});
const nameColumn = <Row extends Named>(): DataTableColumn<Row> => ({
  key: "name",
  label: "Ad",
  isAlwaysVisible: true,
  render: ({ name }) => name,
});

const READER_STATES: readonly Toned[] = [
  { value: "waiting", label: "Kayıt bekleniyor", tone: "warning" },
  { value: "current", label: "Güncel", tone: "success" },
  { value: "silent", label: "Kayıt gelmiyor", tone: "danger" },
  { value: "error", label: "Kayıt gelmiyor", tone: "danger" },
  { value: "unused", label: "Kullanılmıyor", tone: "neutral" },
];

type TakenFile = {
  readonly id: string;
  readonly fileName: string;
  readonly at: string;
  readonly reader: string;
  readonly added: number;
};

/** Okuyucular: the terminals, their watched folders and the files taken from them. */
const ReaderSettings = (): ReactElement => {
  const { call } = useEngine();
  const { ask, isBusy, run } = useRun();
  const desk = useDesk();
  const readers = useLoad(
    () => call<readonly ReaderStatus[]>("devices.status"),
    []
  );
  const files = useLoad(
    () => call<readonly TakenFile[]>("punches.import.list"),
    []
  );
  const [editing, setEditing] = useState<Readonly<
    Record<string, unknown>
  > | null>(null);
  const [isAdding, setAdding] = useState(false);
  const [undoing, setUndoing] = useState<TakenFile | null>(null);
  const reload = (): void => {
    readers.reload();
    files.reload();
  };
  const edit = (id: string): Promise<void> =>
    act(async () =>
      setEditing(
        await call<Readonly<Record<string, unknown>>>("devices.point:get", id)
      )
    );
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
            variant={UIVariant.SECONDARY}
            onClick={() => void check()}
          >
            Klasörlere şimdi bak
          </WriteButton>
        )}
        <WriteButton
          variant={UIVariant.SECONDARY}
          onClick={() => setAdding(true)}
        >
          Okuyucu ekle
        </WriteButton>
      </div>
      <DataTable<ReaderStatus>
        label="Okuyucular"
        rows={rows}
        isLoading={readers.data === null && readers.error === null}
        emptyMessage="Henüz okuyucu yok."
        getRowKey={({ id }) => id}
        columns={[
          nameColumn<ReaderStatus>(),
          {
            key: "kind",
            label: "Tür",
            render: ({ kind }) => labelIn(READER_KINDS, kind),
          },
          {
            key: "state",
            label: "Durum",
            render: ({ state }) => <Badge of={READER_STATES} value={state} />,
          },
          {
            key: "last",
            label: "Son okuma",
            render: ({ lastPassAt }) =>
              lastPassAt === null ? "–" : formatDateTime(lastPassAt),
          },
          {
            key: "folder",
            label: "İzlenen klasör",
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
            render: ({ folder, id, kind, name }) => (
              <div className="workforce-line">
                {kind !== "screen" && (
                  <WriteButton
                    variant={UIVariant.GHOST}
                    size={UISize.XSMALL}
                    isLoading={isBusy}
                    aria-label={`${name}: ${folder === "" ? "klasör izle" : "izlemeyi bırak"}`}
                    onClick={() => void (folder === "" ? watch(id) : leave(id))}
                  >
                    {folder === "" ? "Klasör izle" : "İzlemeyi bırak"}
                  </WriteButton>
                )}
                <WriteButton
                  variant={UIVariant.GHOST}
                  size={UISize.XSMALL}
                  aria-label={`${name}: değiştir`}
                  onClick={() => void edit(id)}
                >
                  Değiştir
                </WriteButton>
              </div>
            ),
          },
        ]}
      />
      {(files.data?.length ?? 0) > 0 && (
        <>
          <h3 className="workforce-heading">Son alınan dosyalar</h3>
          <DataTable<TakenFile>
            label="Son alınan dosyalar"
            rows={files.data ?? []}
            getRowKey={({ id }) => id}
            columns={[
              {
                key: "file",
                label: "Dosya",
                isAlwaysVisible: true,
                render: ({ fileName }) => fileName,
              },
              { key: "reader", label: "Okuyucu", render: (row) => row.reader },
              {
                key: "at",
                label: "Alındı",
                render: ({ at }) => formatDateTime(at),
              },
              {
                key: "added",
                label: "Okuma",
                isNumeric: true,
                render: ({ added }) => added.toLocaleString("tr-TR"),
              },
              {
                key: "actions",
                srLabel: "İşlemler",
                render: (row) => (
                  <WriteButton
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
        </>
      )}
      {(isAdding || editing !== null) && (
        <ProgramRecordDialog
          record="point"
          row={editing as never}
          fields={["name", "kind", "direction", "active"]}
          title={editing === null ? "Okuyucu ekle" : "Okuyucuyu değiştir"}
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
            reload();
          }}
        />
      )}
    </div>
  );
};

type ShiftRow = Named & {
  readonly code: string;
  readonly starts_at: string;
  readonly ends_at: string;
  readonly break_min: number;
  readonly active: boolean;
};

const ShiftSettings = (): ReactElement => (
  <RecordListSettings<ShiftRow>
    record="shift_type"
    label="Vardiya türleri"
    addLabel="Vardiya türü ekle"
    emptyMessage="Henüz vardiya türü yok."
    columns={[
      nameColumn<ShiftRow>(),
      { key: "code", label: "Kod", render: ({ code }) => code },
      {
        key: "hours",
        label: "Saatler",
        render: (row) => `${row.starts_at}–${row.ends_at}`,
      },
      {
        key: "break",
        label: "Mola",
        isNumeric: true,
        render: (row) => `${String(row.break_min)} dk`,
      },
      used<ShiftRow>(),
    ]}
  />
);

type LeaveTypeRow = Named & {
  readonly day_code: string;
  readonly paid: boolean;
  readonly annual: boolean;
  readonly needs_document: boolean;
  readonly active: boolean;
};

const LeaveTypeSettings = (): ReactElement => (
  <RecordListSettings<LeaveTypeRow>
    record="leave_type"
    label="İzin türleri"
    addLabel="İzin türü ekle"
    emptyMessage="Henüz izin türü yok."
    columns={[
      nameColumn<LeaveTypeRow>(),
      {
        key: "letter",
        label: "Puantaj kodu",
        render: (row) => row.day_code,
      },
      {
        key: "paid",
        label: "Ücretli",
        render: ({ paid }) => (paid ? "Evet" : "Hayır"),
      },
      {
        key: "document",
        label: "Belge ister",
        render: (row) => (row.needs_document ? "Evet" : "Hayır"),
      },
      used<LeaveTypeRow>(),
    ]}
  />
);

const DepartmentSettings = (): ReactElement => (
  <RecordListSettings<Named & { readonly active: boolean }>
    record="department"
    label="Departmanlar"
    addLabel="Departman ekle"
    emptyMessage="Henüz departman yok."
    columns={[nameColumn(), used()]}
  />
);

const RULES = {
  dedup: "punches.dedupMinutes",
  silent: "devices.silentHours",
  nightStart: "attendance.nightStart",
  nightEnd: "attendance.nightEnd",
  overtime: "attendance.overtimeNeedsApproval",
} as const;
type RulesForm = {
  readonly dedup: string;
  readonly silent: string;
  readonly nightStart: string;
  readonly nightEnd: string;
  readonly overtime: boolean;
};

/** Hesap kuralları: what makes a day of its readings; the tolerances are the shift's own. */
const useRuleSettings = (): SettingsSectionState => {
  const settings = useSettingsForm<RulesForm>({
    keys: Object.values(RULES),
    read: (values) => ({
      dedup: String(values[RULES.dedup]),
      silent: String(values[RULES.silent]),
      nightStart: String(values[RULES.nightStart]),
      nightEnd: String(values[RULES.nightEnd]),
      overtime: values[RULES.overtime] === true,
    }),
    write: (form) => ({
      [RULES.dedup]: Number(form.dedup),
      [RULES.silent]: Number(form.silent),
      [RULES.nightStart]: form.nightStart,
      [RULES.nightEnd]: form.nightEnd,
      [RULES.overtime]: form.overtime,
    }),
    check: (form) =>
      Object.fromEntries(
        (["dedup", "silent", "nightStart", "nightEnd"] as const)
          .filter((field) => form[field] === "")
          .map((field) => [RULES[field], "Boş bırakılmaz."])
      ),
  });
  const { errors, form } = settings;
  const change = (patch: Partial<RulesForm>): void => {
    if (form !== null) settings.setForm({ ...form, ...patch });
  };
  const number = (
    field: "dedup" | "silent",
    label: string,
    unit: string,
    hint: string
  ): ReactElement => (
    <FormGridItem span={6}>
      <Field label={label} hint={hint} error={errors[RULES[field]]}>
        {(props) => (
          <WholeNumberInput
            {...props}
            unit={unit}
            value={form?.[field] ?? ""}
            onChange={(next) => change({ [field]: next })}
          />
        )}
      </Field>
    </FormGridItem>
  );
  const time = (
    field: "nightStart" | "nightEnd",
    label: string,
    hint: string
  ): ReactElement => (
    <FormGridItem span={6}>
      <Field label={label} hint={hint} error={errors[RULES[field]]}>
        {(props) => (
          <DateField
            {...props}
            type="time"
            value={form?.[field] ?? ""}
            onChange={({ target }) => change({ [field]: target.value })}
          />
        )}
      </Field>
    </FormGridItem>
  );
  return {
    isDirty: settings.isDirty,
    isSaving: settings.isSaving,
    onSave: settings.save,
    content: (
      <FormGrid>
        {number(
          "dedup",
          "Peş peşe okutma",
          "dakika",
          "Aynı kart bu süre içinde yeniden okunursa tek okuma sayılır."
        )}
        {number(
          "silent",
          "Okuyucudan kayıt gelmeyince uyar",
          "saat",
          "Bugün ekranında uyarı çıkar."
        )}
        {time(
          "nightStart",
          "Gece başlangıcı",
          "Gece çalışması toplamı bu saatten sayılır."
        )}
        {time("nightEnd", "Gece bitişi", "Ertesi sabahın saati.")}
        <FormGridItem span={12}>
          <Checkbox
            label="Fazla çalışma ancak ben onaylayınca sayılsın"
            hint="Kapalıyken hesaplanan bütün fazla çalışma puantaja girer."
            checked={form?.overtime ?? false}
            onChange={({ target }) => change({ overtime: target.checked })}
          />
        </FormGridItem>
      </FormGrid>
    ),
  };
};

type NoticeRow = Named & {
  readonly code: string;
  readonly givenOn: string | null;
};
type Retention = {
  readonly months: readonly {
    readonly period: string;
    readonly title: string;
    readonly passes: number;
    readonly canPurge: boolean;
  }[];
  readonly purges: readonly {
    readonly id: string;
    readonly at: string;
    readonly from: string;
    readonly to: string;
    readonly passes: number;
  }[];
};
const RETENTION = "consent.retentionMonths";

/** KVKK: who was told, how long the readings are kept, and what is to be destroyed. */
const usePrivacySettings = (): SettingsSectionState => {
  const settings = useSettingsForm<{ readonly months: string }>({
    keys: [RETENTION],
    read: (values) => ({ months: String(values[RETENTION]) }),
    write: ({ months }) => ({ [RETENTION]: Number(months) }),
    check: ({ months }): Record<string, string> =>
      months === "" ? { [RETENTION]: "Kaç ay saklanacağını yazın." } : {},
  });
  // What is over depends on the months saved: read again after each save.
  const [saves, setSaves] = useState(0);
  return {
    isDirty: settings.isDirty,
    isSaving: settings.isSaving,
    onSave: async () => {
      await settings.save();
      setSaves((count) => count + 1);
    },
    content: (
      <div className="workforce-stack">
        <FormGrid>
          <FormGridItem span={6}>
            <Field
              label="Okumaları saklama süresi"
              hint="Süresi dolan aylar aşağıda listelenir; siz imha etmeden silinmez."
              error={settings.errors[RETENTION]}
            >
              {(props) => (
                <WholeNumberInput
                  {...props}
                  unit="ay"
                  value={settings.form?.months ?? ""}
                  onChange={(months) => settings.setForm({ months })}
                />
              )}
            </Field>
          </FormGridItem>
        </FormGrid>
        <PurgeList key={saves} />
        <NoticeList />
      </div>
    ),
  };
};

/** The months whose readings are past their time, and the records of those destroyed. */
const PurgeList = (): ReactElement => {
  const { call, print } = useEngine();
  const { ask } = useRun();
  const load = useLoad(() => call<Retention>("consent.retention.list"), []);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [isAsking, setAsking] = useState(false);
  const months = load.data?.months ?? [];
  const purges = load.data?.purges ?? [];
  const passes = months
    .filter(({ period }) => chosen.includes(period))
    .reduce((sum, month) => sum + month.passes, 0);
  return (
    <>
      <h3 className="workforce-heading">Saklama süresi dolan okumalar</h3>
      {load.error !== null && <Alert tone="danger">{load.error}</Alert>}
      {months.length === 0 ? (
        <p className="workforce-hint">Süresi dolan okuma yok.</p>
      ) : (
        <>
          <DataTable<Retention["months"][number]>
            label="Saklama süresi dolan aylar"
            rows={months}
            getRowKey={({ period }) => period}
            columns={[
              {
                key: "check",
                srLabel: "Seç",
                render: ({ canPurge, period }) => (
                  <TableCheckbox
                    label={`${monthText(period)} seç`}
                    disabled={!canPurge}
                    checked={chosen.includes(period)}
                    onChange={({ target }) =>
                      setChosen(
                        target.checked
                          ? [...chosen, period]
                          : chosen.filter((each) => each !== period)
                      )
                    }
                  />
                ),
              },
              {
                key: "month",
                label: "Ay",
                isAlwaysVisible: true,
                render: ({ period }) => monthText(period),
              },
              {
                key: "passes",
                label: "Okuma",
                isNumeric: true,
                render: (row) => row.passes.toLocaleString("tr-TR"),
              },
              {
                key: "state",
                label: "Durum",
                render: ({ canPurge }) =>
                  canPurge ? (
                    "İmha edilebilir"
                  ) : (
                    <StatusBadge tone="warning">
                      Puantajı onaylanmamış
                    </StatusBadge>
                  ),
              },
            ]}
          />
          <div className="workforce-actions">
            <WriteButton
              variant={UIVariant.SECONDARY}
              {...(chosen.length === 0
                ? { disabled: true, disabledReason: "Önce ay seçin." }
                : {})}
              onClick={() => setAsking(true)}
            >
              Seçilenleri imha et
            </WriteButton>
          </div>
        </>
      )}
      {purges.length > 0 && (
        <DataTable<Retention["purges"][number]>
          label="İmha tutanakları"
          rows={purges}
          getRowKey={({ id }) => id}
          columns={[
            {
              key: "at",
              label: "İmha tarihi",
              isAlwaysVisible: true,
              render: ({ at }) => formatDateTime(at),
            },
            {
              key: "range",
              label: "Dönem",
              render: ({ from, to }) => `${dayText(from)} – ${dayText(to)}`,
            },
            {
              key: "count",
              label: "Okuma",
              isNumeric: true,
              render: (row) => row.passes.toLocaleString("tr-TR"),
            },
            {
              key: "actions",
              srLabel: "İşlemler",
              render: ({ id }) => (
                <Button
                  variant={UIVariant.GHOST}
                  size={UISize.XSMALL}
                  onClick={() =>
                    void print({ output: "purge-report", record: id })
                  }
                >
                  Tutanağı yazdır
                </Button>
              ),
            },
          ]}
        />
      )}
      {isAsking && (
        <AskFirst
          title="Okumalar imha edilsin mi?"
          description={`${passes.toLocaleString("tr-TR")} okuma kalıcı olarak silinir ve geri getirilemez. Onaylı puantajlar kalır, imha tutanağı yazılır.`}
          confirmLabel="İmha et"
          onClose={() => setAsking(false)}
          onConfirm={async () => {
            await ask(
              "consent.retention.purge",
              { periods: chosen },
              { done: "Okumalar imha edildi; tutanağı listede." }
            );
            setAsking(false);
            setChosen([]);
            load.reload();
          }}
        />
      )}
    </>
  );
};

/** Aydınlatma kayıtları: those who were not told stand first. */
const NoticeList = (): ReactElement => {
  const { call } = useEngine();
  const load = useLoad(() => call<readonly NoticeRow[]>("consent.status"), []);
  const [people, setPeople] = useState<readonly Named[] | null>(null);
  const rows = load.data ?? [];
  const missing = rows.filter(({ givenOn }) => givenOn === null);
  return (
    <>
      <h3 className="workforce-heading">Aydınlatma kayıtları</h3>
      {load.error !== null && <Alert tone="danger">{load.error}</Alert>}
      {missing.length > 0 && (
        <Alert
          tone="warning"
          action={
            <WriteButton
              variant={UIVariant.SECONDARY}
              size={UISize.XSMALL}
              onClick={() => setPeople(missing)}
            >
              Hepsine ver
            </WriteButton>
          }
        >
          {`${String(missing.length)} personele aydınlatma metni verilmedi.`}
        </Alert>
      )}
      <DataTable<NoticeRow>
        label="Aydınlatma kayıtları"
        rows={rows}
        isVirtualized
        isLoading={load.data === null && load.error === null}
        emptyMessage="Henüz personel yok."
        getRowKey={({ id }) => id}
        columns={[
          { ...nameColumn<NoticeRow>(), label: "Personel" },
          { key: "code", label: "Sicil no", render: ({ code }) => code },
          {
            key: "state",
            label: "Aydınlatma",
            render: ({ givenOn }) =>
              givenOn === null ? (
                <StatusBadge tone="warning">Verilmedi</StatusBadge>
              ) : (
                <StatusBadge tone="success">{`Verildi, ${dayText(givenOn)}`}</StatusBadge>
              ),
          },
          {
            key: "actions",
            srLabel: "İşlemler",
            render: ({ givenOn, id, name }) =>
              givenOn === null ? (
                <WriteButton
                  variant={UIVariant.GHOST}
                  size={UISize.XSMALL}
                  aria-label={`${name}: aydınlatma ver`}
                  onClick={() => setPeople([{ id, name }])}
                >
                  Ver
                </WriteButton>
              ) : null,
          },
        ]}
      />
      {people !== null && (
        <NoticeDialog
          people={people}
          onClose={() => setPeople(null)}
          onDone={() => {
            setPeople(null);
            load.reload();
          }}
        />
      )}
    </>
  );
};

export {
  DepartmentSettings,
  LeaveTypeSettings,
  ReaderSettings,
  ShiftSettings,
  usePrivacySettings,
  useRuleSettings,
};
