import { formatDateTime } from "@handijitcom/app-kit";
import {
  ContentCard,
  MoreRows,
  useNavigation,
  Wizard,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  Alert,
  Button,
  DataTable,
  FormGrid,
  Radio,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useRef, useState } from "react";

import type { PunchCount, ReaderStatus } from "../answers";
import { ChoiceField } from "../fields";
import { act, Fact, Facts, sayFailure, useDesk, useRun } from "../kit";
import type { OpenedFile } from "../kit";
import type { Route } from "../routes";

type Mapping = Readonly<Record<string, number | null>>;

/** The columns a file may have, as the user is asked for them. */
const COLUMNS = [
  { key: "code", label: "Kart no", isRequired: true },
  { key: "date", label: "Tarih ya da tarih ve saat", isRequired: true },
  { key: "time", label: "Saat", isRequired: false },
  { key: "direction", label: "Yön", isRequired: false },
] as const;
const NONE = "none";
/** The rows of the preview's lists, and how many more each press brings. */
const FIRST_ROWS = 20;
const NEXT_ROWS = 200;

const KIND_TEXT = {
  card_terminal: "Kartlı terminal",
  qr_terminal: "QR terminali",
  screen: "Giriş ekranı",
} as const;

/** Okumaları al: the reader, its file, what the file brings, and the readings taken. */
const PunchImportPage = ({
  onUndone,
}: {
  /** The readings were taken back from the message, on whichever screen it stood. */
  readonly onUndone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const load = useLoad(
    () => call<readonly ReaderStatus[]>("devices.status"),
    []
  );
  const readers = (load.data ?? []).filter(
    ({ kind, state }) => kind !== "screen" && state !== "unused"
  );
  // The wizard starts once the readers are known: with one of them the first step is answered.
  return load.data === null ? (
    <Wizard
      title="Okumaları al"
      steps={[{ id: "reader", label: "Okuyucu", render: () => null }]}
      isLoading={load.isLoading}
      error={load.error}
      onRetry={load.reload}
      reads={[load]}
      onFinish={() => undefined}
    />
  ) : (
    <PunchImportWizard readers={readers} onUndone={onUndone} />
  );
};

const PunchImportWizard = ({
  onUndone,
  readers,
}: {
  readonly onUndone: () => void;
  readonly readers: readonly ReaderStatus[];
}): ReactElement => {
  const { call } = useEngine();
  const { ask } = useRun();
  const desk = useDesk();
  const navigation = useNavigation<Route>();
  const [step, setStep] = useState(readers.length === 1 ? 1 : 0);
  const [reader, setReader] = useState<string | null>(readers[0]?.id ?? null);
  const [file, setFile] = useState<OpenedFile | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [count, setCount] = useState<PunchCount | null>(null);
  const [isPicking, setPicking] = useState(false);
  /** Counts every change of what is taken: a count of the file before it is not this one's. */
  const changes = useRef(0);
  const pick = async (): Promise<void> => {
    if (reader === null) return;
    changes.current += 1;
    setPicking(true);
    await act(async () => {
      const picked = await desk.pickFile(reader);
      if (picked === null) return;
      setFile(picked);
      setMapping(picked.mapping);
      setCount(null);
    });
    setPicking(false);
  };
  const input = { reader, token: file?.token, mapping };
  const undo = (id: string): Promise<void> =>
    act(async () => {
      const { undone } = await call<{ undone: number }>("punches.import.undo", {
        id,
      });
      toast.success(`${String(undone)} okuma geri alındı.`);
      onUndone();
    });
  return (
    <Wizard
      title="Okumaları al"
      stepIndex={step}
      onStepChange={setStep}
      isDirty={file !== null}
      finishLabel="Okumaları kaydet"
      onCancel={() => navigation.replace({ view: "attendance" })}
      onFinish={async () => {
        const taken = await ask<PunchCount & { id: string }>(
          "punches.import.commit",
          input
        );
        toast.success(
          [
            `${String(taken.added)} okuma alındı.`,
            ...(taken.unknown === 0
              ? []
              : [`${String(taken.unknown)} okumanın kartı tanınmadı.`]),
          ].join(" "),
          // A file whose readings were all there already brought nothing to take back.
          taken.added === 0
            ? {}
            : {
                action: {
                  label: "Geri al",
                  onClick: () => void undo(taken.id),
                },
              }
        );
        navigation.replace(
          taken.unknown === 0
            ? { view: "attendance" }
            : { view: "issues", tab: "unknown" }
        );
      }}
      testId="punch-import"
      steps={[
        {
          id: "reader",
          label: "Okuyucu",
          description: "Dosyayı veren okuyucuyu seçin.",
          render: () =>
            readers.length === 0 ? (
              <Alert
                tone="info"
                title="Dosya veren okuyucu yok."
                action={
                  <WriteButton
                    type="button"
                    isNew
                    isWrite={false}
                    variant={UIVariant.SECONDARY}
                    onClick={() =>
                      navigation.navigate({
                        view: "settings",
                        section: "devices",
                      })
                    }
                  >
                    Yeni okuyucu
                  </WriteButton>
                }
              >
                Kart ya da QR terminalinizi Ayarlar › Cihazlar&apos;dan ekleyin.
              </Alert>
            ) : (
              <div
                className="workforce-stack"
                role="radiogroup"
                aria-label="Okuyucu"
              >
                {readers.map(({ id, kind, lastPassAt, name }) => (
                  <Radio
                    key={id}
                    name="reader"
                    label={name}
                    hint={`${KIND_TEXT[kind]} · ${
                      lastPassAt === null
                        ? "henüz okuma alınmadı"
                        : `son okuma ${formatDateTime(lastPassAt)}`
                    }`}
                    checked={id === reader}
                    onChange={() => {
                      setReader(id);
                      setFile(null);
                      setCount(null);
                    }}
                  />
                ))}
              </div>
            ),
          validate: () => (reader === null ? "Bir okuyucu seçin." : null),
        },
        {
          id: "file",
          label: "Dosya",
          description:
            "Terminalin programından dışa aktardığınız dosyayı seçin (TXT, CSV, DAT, Excel).",
          render: () => (
            <FileStep
              file={file}
              mapping={mapping}
              isPicking={isPicking}
              onPick={() => void pick()}
              onMapping={(next) => {
                changes.current += 1;
                setMapping(next);
                setCount(null);
              }}
            />
          ),
          validate: async () => {
            if (isPicking) return "Dosya okunuyor.";
            if (file === null) return "Okuyucunun dosyasını seçin.";
            if (file.isTaken) return "Bu dosya daha önce alınmış.";
            const asked = changes.current;
            try {
              const answer = await call<PunchCount>(
                "punches.import.preview",
                input
              );
              if (asked !== changes.current)
                return "Dosya ya da sütunları değişti; yeniden ilerleyin.";
              setCount(answer);
              return null;
            } catch (error) {
              return sayFailure(error);
            }
          },
        },
        {
          id: "preview",
          label: "Önizleme",
          description: "Henüz hiçbir şey yazılmadı.",
          render: () => (count === null ? null : <PreviewStep count={count} />),
          validate: () =>
            count === null || count.added + count.duplicates === 0
              ? "Dosyada alınacak okuma yok."
              : null,
        },
      ]}
    />
  );
};

const FileStep = ({
  file,
  isPicking,
  mapping,
  onMapping,
  onPick,
}: {
  readonly file: OpenedFile | null;
  readonly mapping: Mapping;
  readonly isPicking: boolean;
  readonly onPick: () => void;
  readonly onMapping: (mapping: Mapping) => void;
}): ReactElement => (
  <div className="workforce-stack">
    <div className="workforce-line">
      <Button
        type="button"
        variant={UIVariant.SECONDARY}
        isLoading={isPicking}
        onClick={onPick}
      >
        {file === null ? "Dosya seç" : "Başka dosya seç"}
      </Button>
      {file !== null && (
        <span>{`${file.fileName} · ${String(file.rows)} satır`}</span>
      )}
    </div>
    {file?.isTaken === true && (
      <Alert tone="warning">
        Bu dosya daha önce alınmış; okumaları kayıtlarda.
      </Alert>
    )}
    {file !== null && (
      <>
        <FormGrid>
          {COLUMNS.map(({ isRequired, key, label }) => (
            <ChoiceField
              key={key}
              label={label}
              span={3}
              isRequired={isRequired}
              options={[
                ...(isRequired ? [] : [{ value: NONE, label: "Yok" }]),
                ...file.headers.map((header, index) => ({
                  value: String(index),
                  label: header === "" ? `${String(index + 1)}. sütun` : header,
                })),
              ]}
              value={
                mapping[key] == null
                  ? isRequired
                    ? null
                    : NONE
                  : String(mapping[key])
              }
              onChange={(next) =>
                onMapping({
                  ...mapping,
                  [key]: next === NONE ? null : Number(next),
                })
              }
            />
          ))}
        </FormGrid>
        <DataTable<readonly string[]>
          label="Dosyanın ilk satırları"
          density="compact"
          rows={file.sample}
          getRowKey={(_row, index) => String(index)}
          emptyMessage="Dosyada satır yok."
          columns={file.headers.map((header, index) => ({
            key: String(index),
            label: header === "" ? `${String(index + 1)}. sütun` : header,
            readOnly: "log",
            render: (row) => row[index] ?? "",
          }))}
        />
      </>
    )}
  </div>
);

/** The first rows of a long list the file brought, and the rest when asked for. */
const useFirst = <Row,>(
  all: readonly Row[]
): { readonly rows: readonly Row[]; readonly onMore: () => void } => {
  const [most, setMost] = useState(FIRST_ROWS);
  return {
    rows: all.slice(0, most),
    onMore: () => setMost((count) => count + NEXT_ROWS),
  };
};

const PreviewStep = ({
  count,
}: {
  readonly count: PunchCount;
}): ReactElement => {
  const cards = useFirst(count.unknownCodes);
  const errors = useFirst(count.errors);
  return (
    <div className="workforce-stack">
      <Facts>
        <Fact label="Dosyadaki satır">{String(count.rows)}</Fact>
        <Fact label="Alınacak okuma">{String(count.added)}</Fact>
        <Fact label="Daha önce alınmış">{String(count.duplicates)}</Fact>
        <Fact label="Okunamayan satır">{String(count.errorCount)}</Fact>
      </Facts>
      {count.closed > 0 && (
        <Alert tone="warning">
          {`${String(count.closed)} okuma puantajı onaylı bir aya ait; alınmayacak.`}
        </Alert>
      )}
      {count.unknownCodes.length > 0 && (
        <ContentCard title="Tanınmayan kartlar">
          <p>
            Bu okumalar da alınır; kartı bir personele bağlayınca onun gününe
            geçer.
          </p>
          <DataTable<PunchCount["unknownCodes"][number]>
            label="Tanınmayan kartlar"
            density="compact"
            rows={cards.rows}
            getRowKey={({ code }) => code}
            columns={[
              {
                key: "code",
                label: "Kart no",
                readOnly: "log",
                render: ({ code }) => code,
              },
              {
                key: "count",
                label: "Okuma",
                readOnly: "log",
                isNumeric: true,
                render: (row) => String(row.count),
              },
            ]}
          />
          {cards.rows.length < count.unknownCodeCount && (
            <MoreRows
              onMore={
                cards.rows.length < count.unknownCodes.length
                  ? cards.onMore
                  : undefined
              }
            >
              {`${String(count.unknownCodeCount)} karttan ilk ${String(cards.rows.length)} tanesi`}
            </MoreRows>
          )}
        </ContentCard>
      )}
      {count.errors.length > 0 && (
        <ContentCard title="Okunamayan satırlar">
          <DataTable<PunchCount["errors"][number]>
            label="Okunamayan satırlar"
            density="compact"
            rows={errors.rows}
            getRowKey={({ row }) => String(row)}
            columns={[
              {
                key: "row",
                label: "Satır",
                readOnly: "log",
                isNumeric: true,
                render: ({ row }) => String(row),
              },
              {
                key: "message",
                label: "Neden",
                readOnly: "log",
                render: (row) => row.message,
              },
            ]}
          />
          {errors.rows.length < count.errorCount && (
            <MoreRows
              onMore={
                errors.rows.length < count.errors.length
                  ? errors.onMore
                  : undefined
              }
            >
              {`${String(count.errorCount)} satırdan ilk ${String(errors.rows.length)} tanesi`}
            </MoreRows>
          )}
        </ContentCard>
      )}
    </div>
  );
};

export { PunchImportPage };
