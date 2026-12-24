import { formatDateTime, todayIso } from "@handijitcom/app-kit";
import {
  Page,
  PatternState,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  DAY_CODES,
  periodOf,
  shiftPeriod,
} from "@handijitcom/engine-workforce-and-hr";
import type { PeriodTotals } from "@handijitcom/engine-workforce-and-hr";
import {
  Alert,
  Button,
  DataTable,
  DateField,
  Menu,
  RecordLink,
  StatusTabs,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";
import { ChevronLeft, ChevronRight, ThreeDots } from "react-bootstrap-icons";

import type { Timesheet } from "../answers";
import { ReasonDialog } from "../dialogs/action";
import { DepartmentSelect } from "../fields";
import { Badge, minutesText, monthText, useRun } from "../kit";
import type { Toned } from "../kit";
import { TimesheetRules } from "../parts/timesheet-rules";
import type { Route, TimesheetTab } from "../routes";

const STATUSES: readonly Toned[] = [
  { value: "open", label: "Açık", tone: "warning" },
  { value: "calculated", label: "Hesaplandı", tone: "info" },
  { value: "approved", label: "Onaylı", tone: "success" },
  { value: "locked", label: "Kilitli", tone: "neutral" },
];

/** The program's own letters; the leave types bring theirs. */
const DAY_LETTERS = [
  { letter: DAY_CODES.worked, name: "Çalıştı" },
  { letter: DAY_CODES.weeklyOff, name: "Hafta tatili" },
  { letter: DAY_CODES.holiday, name: "Resmî tatil" },
  { letter: DAY_CODES.absent, name: "Gelmedi" },
];

type Row = Timesheet["rows"][number];

const days = (count: number): string => (count === 0 ? "–" : String(count));
const leaveDays = ({ leaves }: PeriodTotals): number =>
  Object.values(leaves).reduce((sum, count) => sum + count, 0);

const TOTALS: readonly {
  readonly key: string;
  readonly label: string;
  readonly text: (totals: PeriodTotals) => string;
}[] = [
  { key: "worked", label: "Gün", text: (each) => days(each.workedDays) },
  {
    key: "hours",
    label: "Çalışma",
    text: (each) => minutesText(each.workedMin),
  },
  {
    key: "overtime",
    label: "Fazla",
    text: (each) => minutesText(each.overtimeMin),
  },
  { key: "night", label: "Gece", text: (each) => minutesText(each.nightMin) },
  { key: "leave", label: "İzin", text: (each) => days(leaveDays(each)) },
  { key: "absent", label: "Gelmedi", text: (each) => days(each.absent) },
];

const columnsOf = (
  sheet: Timesheet,
  onOpen: (row: Row) => void
): DataTableColumn<Row>[] => [
  {
    key: "name",
    label: "Personel",
    isAlwaysVisible: true,
    isSticky: true,
    readOnly: "page",
    render: (row) => (
      <RecordLink onOpen={() => onOpen(row)}>{row.name}</RecordLink>
    ),
  },
  ...sheet.days.map((day, index): DataTableColumn<Row> => ({
    key: day,
    label: String(Number(day.slice(8))),
    isNumeric: true,
    readOnly: "computed",
    render: (row) => row.days[index] ?? "",
  })),
  ...TOTALS.map(({ key, label, text }): DataTableColumn<Row> => ({
    key,
    label,
    isNumeric: true,
    readOnly: "computed",
    render: ({ totals }) => text(totals),
  })),
];

const TABS = [
  { id: "sheet", label: "Aylık cetvel" },
  { id: "rules", label: "Kurallar" },
] as const satisfies readonly {
  readonly id: TimesheetTab;
  readonly label: string;
}[];

/** The strip stands at the same place on both tabs. */
const Tabs = ({
  onTab,
  tab,
}: {
  readonly tab: TimesheetTab;
  readonly onTab: (id: string) => void;
}): ReactElement => (
  <StatusTabs
    ariaLabel="Puantaj"
    items={TABS}
    activeId={tab}
    onChange={onTab}
  />
);

/** Puantaj: the months, and the rules their days are counted by. */
const TimesheetPage = ({
  period,
  tab = "sheet",
}: {
  readonly period?: string;
  readonly tab?: TimesheetTab;
}): ReactElement => {
  const navigation = useNavigation<Route>();
  const openTab = (id: string): void => {
    const route = {
      view: "timesheet",
      tab: id as TimesheetTab,
      ...(period === undefined ? {} : { period }),
    } as const;
    // Only opening a screen asks about the rules not saved; replacing one does not.
    if (tab === "rules") navigation.navigate(route);
    else navigation.replace(route);
  };
  return tab === "rules" ? (
    <Page
      title="Puantaj"
      subtitle="Bir günün okumalardan nasıl hesaplandığı."
      layout="scroll"
      toolbar={<Tabs tab={tab} onTab={openTab} />}
      testId="timesheet"
    >
      <TimesheetRules />
    </Page>
  ) : (
    <Sheet asked={period} onTab={openTab} />
  );
};

/** A month as a table of letters, and its next step. */
const Sheet = ({
  asked,
  onTab,
}: {
  readonly asked: string | undefined;
  readonly onTab: (id: string) => void;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const now = periodOf(todayIso());
  const last = shiftPeriod(now, -1);
  const [department, setDepartment] = useState<string | null>(null);
  // Nothing asked: last month while it waits for its approval, else this one.
  const chosen = useLoad(async () => {
    if (asked !== undefined) return asked;
    const before = await call<Timesheet>("timesheet.read", { period: last });
    return before.rows.length > 0 &&
      (before.status === "open" || before.status === "calculated")
      ? last
      : now;
  }, [asked]);
  const period = asked ?? chosen.data;
  const load = useLoad(
    () =>
      period === null
        ? Promise.resolve(null)
        : call<Timesheet>("timesheet.read", { period, department }),
    [period, department]
  );
  const show = (next: string): void =>
    navigation.replace({ view: "timesheet", period: next });
  const openMonth = ({ staff }: Row): void =>
    navigation.navigate({ view: "staff", id: staff, tab: "calendar" });
  const sheet = load.data;
  const problem = chosen.error ?? load.error;
  return (
    <Page
      title="Puantaj"
      testId="timesheet"
      {...(sheet === null
        ? {}
        : {
            subtitle: sheetHint(sheet),
            actions: <Steps sheet={sheet} onDone={load.reload} />,
          })}
      toolbar={
        <div className="workforce-line workforce-line--tools">
          <Tabs tab="sheet" onTab={onTab} />
          <Button
            type="button"
            variant={UIVariant.SECONDARY}
            size={UISize.MEDIUM}
            aria-label="Önceki ay"
            onClick={() => show(shiftPeriod(period ?? now, -1))}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <DateField
            aria-label="Ay"
            type="month"
            max={now}
            value={period ?? now}
            onChange={({ target }) => {
              if (target.value !== "") show(target.value);
            }}
          />
          <Button
            type="button"
            variant={UIVariant.SECONDARY}
            size={UISize.MEDIUM}
            aria-label="Sonraki ay"
            {...((period ?? now) >= now
              ? {
                  disabled: true,
                  disabledReason: "Gelecek ay henüz başlamadı.",
                }
              : {})}
            onClick={() => show(shiftPeriod(period ?? now, 1))}
          >
            <ChevronRight aria-hidden />
          </Button>
          <DepartmentSelect value={department} onChange={setDepartment} />
          {sheet !== null && <Badge of={STATUSES} value={sheet.status} />}
        </div>
      }
      footer={
        sheet === null ? undefined : (
          <p className="workforce-hint">
            {[...DAY_LETTERS, ...sheet.letters]
              .map(({ letter, name }) => `${letter}: ${name}`)
              .join(" · ")}
          </p>
        )
      }
    >
      <PatternState
        isLoading={sheet === null && problem === null}
        error={problem}
        onRetry={() => {
          chosen.reload();
          load.reload();
        }}
        isEmpty={sheet?.rows.length === 0}
        empty={{
          title: `${period === null ? "" : monthText(period)} için personel yok.`,
          description:
            "Bu ay çalışan personel olunca puantaj burada kendiliğinden çıkar.",
        }}
      >
        {sheet !== null && (
          <div className="workforce-sheet">
            {sheet.openIssues > 0 && (
              <Alert
                tone="danger"
                action={
                  <Button
                    type="button"
                    variant={UIVariant.SECONDARY}
                    size={UISize.XSMALL}
                    onClick={() => navigation.navigate({ view: "issues" })}
                  >
                    Düzeltmelere git
                  </Button>
                }
              >
                {`Açık sorun var: ${String(sheet.openIssues)} gün düzeltme bekliyor.`}
              </Alert>
            )}
            <DataTable<Row>
              label={`${sheet.title} puantajı`}
              rows={sheet.rows}
              getRowKey={({ staff }) => staff}
              density="compact"
              isVirtualized
              onRowActivate={openMonth}
              columns={columnsOf(sheet, openMonth)}
            />
          </div>
        )}
      </PatternState>
    </Page>
  );
};

const sheetHint = ({ approvedAt, calculatedAt, status }: Timesheet): string => {
  if (status === "open")
    return "Günler okumalardan çıkar; ay bitince hesaplayın.";
  const at = status === "calculated" ? calculatedAt : approvedAt;
  return at === null ? "" : formatDateTime(at);
};

/** Hesapla → Onayla → Dışa aktar: the month's next step is the page's main button. */
const Steps = ({
  onDone,
  sheet,
}: {
  readonly sheet: Timesheet;
  readonly onDone: () => void;
}): ReactElement => {
  const { excel, print, saveFile } = useEngine();
  const { ask, isBusy, run } = useRun();
  const [isUnlocking, setUnlocking] = useState(false);
  const { period, status } = sheet;
  const isClosed = status === "approved" || status === "locked";
  const step = async (channel: string, done: string): Promise<void> => {
    if ((await run(channel, { period }, { done })) !== undefined) onDone();
  };
  const toExcel = (): void =>
    void excel({ output: "timesheet", record: period });
  const why = !sheet.isOver
    ? "Ay bitmeden puantaj onaylanmaz."
    : sheet.openIssues > 0
      ? `${String(sheet.openIssues)} gün düzeltme bekliyor.`
      : null;
  return (
    <div className="workforce-line">
      <Menu
        label="Diğer işlemler"
        trigger={
          <Button
            type="button"
            variant={UIVariant.SECONDARY}
            size={UISize.MEDIUM}
            aria-label="Diğer işlemler"
          >
            <ThreeDots aria-hidden />
          </Button>
        }
        items={[
          ...(status === "calculated"
            ? [
                {
                  id: "again",
                  label: "Yeniden hesapla",
                  onSelect: () =>
                    void step("timesheet.calculate", "Puantaj hesaplandı."),
                },
              ]
            : []),
          ...(isClosed
            ? []
            : [{ id: "excel", label: "Excel'e aktar", onSelect: toExcel }]),
          {
            id: "csv",
            label: "CSV dosyası",
            onSelect: () =>
              void saveFile({
                channel: "timesheet.csv",
                input: { period },
                title: "Puantajı kaydet",
              }),
          },
        ]}
      />
      <Button
        type="button"
        variant={UIVariant.SECONDARY}
        onClick={() => void print({ output: "timesheet", record: period })}
      >
        Yazdır
      </Button>
      {isClosed && (
        <WriteButton
          type="button"
          variant={UIVariant.SECONDARY}
          onClick={() => setUnlocking(true)}
        >
          Kilidi aç
        </WriteButton>
      )}
      {status === "approved" && (
        <WriteButton
          type="button"
          variant={UIVariant.SECONDARY}
          isLoading={isBusy}
          onClick={() => void step("timesheet.lock", "Ay kilitlendi.")}
        >
          Kilitle
        </WriteButton>
      )}
      {status === "open" && (
        <WriteButton
          type="button"
          variant={UIVariant.PRIMARY}
          isLoading={isBusy}
          onClick={() =>
            void step("timesheet.calculate", "Puantaj hesaplandı.")
          }
        >
          Hesapla
        </WriteButton>
      )}
      {status === "calculated" && (
        <WriteButton
          type="button"
          variant={UIVariant.PRIMARY}
          isLoading={isBusy}
          {...(why === null ? {} : { disabled: true, disabledReason: why })}
          onClick={() => void step("timesheet.approve", "Puantaj onaylandı.")}
        >
          Onayla
        </WriteButton>
      )}
      {isClosed && (
        <Button type="button" variant={UIVariant.PRIMARY} onClick={toExcel}>
          Excel&apos;e aktar
        </Button>
      )}
      {isUnlocking && (
        <ReasonDialog
          title="Ayın kilidini aç"
          description={`${sheet.title} yeniden açılır; günleri değişebilir ve ay yeniden onaylanır. Neden kayda geçer.`}
          submitLabel="Kilidi aç"
          onClose={() => setUnlocking(false)}
          onSubmit={async (reason) => {
            await ask(
              "timesheet.unlock",
              { period, reason },
              { done: "Ay yeniden açıldı." }
            );
            setUnlocking(false);
            onDone();
          }}
        />
      )}
    </div>
  );
};

export { TimesheetPage };
