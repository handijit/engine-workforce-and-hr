import { formatDateTime } from "@handijitcom/app-kit";
import {
  ContentCard,
  RulesPanel,
  useNavigation,
  WholeNumberInput,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  useEngine,
  useLoad,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import {
  Alert,
  Button,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  RecordLink,
  StatusBadge,
  TableCheckbox,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AskFirst } from "../dialogs/action";
import { NoticeDialog } from "../dialogs/staff";
import { dayText, monthText, useRun } from "../kit";
import type { Named } from "../kit";
import type { Route } from "../routes";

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

/** Personel › KVKK: who was told, how long the readings are kept, and what is to be destroyed. */
const PrivacyPanel = (): ReactElement => {
  const settings = useSettingsForm<{ readonly months: string }>({
    keys: [RETENTION],
    read: (values) => ({ months: String(values[RETENTION]) }),
    write: ({ months }) => ({ [RETENTION]: Number(months) }),
    check: ({ months }): Record<string, string> =>
      months === "" ? { [RETENTION]: "Kaç ay saklanacağını yazın." } : {},
  });
  // What is over depends on the months saved: read again after each save.
  const [saves, setSaves] = useState(0);
  return (
    <div className="workforce-stack">
      <NoticeList />
      <RulesPanel
        sections={[
          {
            id: "retention",
            label: "Okumaları saklama süresi",
            isDirty: settings.isDirty,
            isSaving: settings.isSaving,
            onSave: async () => {
              await settings.save();
              setSaves((count) => count + 1);
            },
            content: (
              <FormGrid>
                <FormGridItem span={6}>
                  <Field
                    label="Saklama süresi"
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
            ),
          },
        ]}
      />
      <PurgeList key={saves} />
    </div>
  );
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
    <ContentCard title="Saklama süresi dolan okumalar">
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
                readOnly: "log",
                isAlwaysVisible: true,
                render: ({ period }) => monthText(period),
              },
              {
                key: "passes",
                label: "Okuma",
                readOnly: "log",
                isNumeric: true,
                render: (row) => row.passes.toLocaleString("tr-TR"),
              },
              {
                key: "state",
                label: "Durum",
                readOnly: "computed",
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
              type="button"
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
              readOnly: "final",
              isAlwaysVisible: true,
              render: ({ at }) => formatDateTime(at),
            },
            {
              key: "range",
              label: "Dönem",
              readOnly: "final",
              render: ({ from, to }) => `${dayText(from)} – ${dayText(to)}`,
            },
            {
              key: "count",
              label: "Okuma",
              readOnly: "log",
              isNumeric: true,
              render: (row) => row.passes.toLocaleString("tr-TR"),
            },
            {
              key: "actions",
              srLabel: "İşlemler",
              align: "end",
              render: ({ id }) => (
                <Button
                  type="button"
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
    </ContentCard>
  );
};

/** Aydınlatma kayıtları: those who were not told stand first. */
const NoticeList = (): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const load = useLoad(() => call<readonly NoticeRow[]>("consent.status"), []);
  const [people, setPeople] = useState<readonly Named[] | null>(null);
  const rows = load.data ?? [];
  const missing = rows.filter(({ givenOn }) => givenOn === null);
  return (
    <ContentCard title="Aydınlatma kayıtları">
      {load.error !== null && <Alert tone="danger">{load.error}</Alert>}
      {missing.length > 0 && (
        <Alert
          tone="warning"
          action={
            <WriteButton
              type="button"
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
          {
            key: "name",
            label: "Personel",
            isAlwaysVisible: true,
            readOnly: "page",
            render: ({ id, name }) => (
              <RecordLink
                onOpen={() => navigation.navigate({ view: "staff", id })}
              >
                {name}
              </RecordLink>
            ),
          },
          {
            key: "code",
            label: "Sicil no",
            readOnly: "page",
            render: ({ code }) => code,
          },
          {
            key: "state",
            label: "Aydınlatma",
            readOnly: "page",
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
            align: "end",
            render: ({ givenOn, id, name }) =>
              givenOn === null ? (
                <WriteButton
                  type="button"
                  variant={UIVariant.GHOST}
                  size={UISize.XSMALL}
                  aria-label={`${name}: metni ver`}
                  onClick={() => setPeople([{ id, name }])}
                >
                  Metni ver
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
    </ContentCard>
  );
};

export { PrivacyPanel };
