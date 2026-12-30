import { formatDay, todayIso } from "@handijitcom/app-kit";
import {
  ListPage,
  useNavigation,
  useTabState,
} from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { shiftDay } from "@handijitcom/engine-workforce-and-hr";
import {
  Button,
  DataTable,
  DateField,
  RecordLink,
  Select,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "react-bootstrap-icons";

import type { DayRow, ReaderStatus } from "../answers";
import { DepartmentSelect } from "../fields";
import {
  clockText,
  DayBadge,
  minutesText,
  phoneText,
  useDesk,
  useSettled,
} from "../kit";
import { DayDrawer } from "../parts/day-drawer";
import { TakenFiles } from "../parts/taken-files";
import type { AttendanceTab, DayTab, Route } from "../routes";

const TABS = [
  { id: "all", label: "Tümü" },
  { id: "late", label: "Geç kalan" },
  { id: "early", label: "Erken çıkan" },
  { id: "absent", label: "Gelmeyen" },
  { id: "inside", label: "İçeride" },
] as const satisfies readonly { readonly id: DayTab; readonly label: string }[];

/** Bugün's boxes that have no tab: a choice over every day. */
const WHO = [
  { value: "all", label: "Herkes" },
  { value: "came", label: "Gelenler" },
  { value: "leave", label: "İzinliler" },
] as const;
type Who = (typeof WHO)[number]["value"];
const isWho = (tab: DayTab): tab is Who =>
  WHO.some(({ value }) => value === tab);

const EMPTY: Readonly<Record<DayTab, string>> = {
  late: "Bu gün geç kalan yok.",
  early: "Bu gün erken çıkan yok.",
  absent: "Bu gün gelmeyen yok.",
  inside: "Şu anda içeride kimse yok.",
  all: "Bu günün kaydı yok.",
  came: "Bu gün gelen yok.",
  leave: "Bu gün izinli yok.",
};

/** Giriş çıkış: a day, person by person, and the files the readings came from. */
const AttendancePage = ({
  day: asked,
  tab: opened = "all",
}: {
  readonly tab?: AttendanceTab;
  readonly day?: string;
}): ReactElement => {
  const { call, print } = useEngine();
  const desk = useDesk();
  const navigation = useNavigation<Route>();
  // The list under the files stays where it was left.
  const [last, setLast] = useTabState<DayTab>("last", "all");
  const tab = opened === "files" ? last : opened;
  const today = todayIso();
  const day = asked === undefined || asked === "today" ? today : asked;
  const [search, setSearch] = useTabState("search", "");
  const settled = useSettled(search.trim());
  const [department, setDepartment] = useTabState<string | null>(
    "department",
    null
  );
  const [open, setOpen] = useState<DayRow | null>(null);
  const load = useLoad(
    () =>
      call<{ counts: Record<DayTab, number>; rows: readonly DayRow[] }>(
        "attendance.day",
        { day, department, view: tab, search: settled }
      ),
    [day, department, tab, settled]
  );
  const readers = useLoad(
    () => call<readonly ReaderStatus[]>("devices.status"),
    []
  );
  const hasFiles = (readers.data ?? []).some(
    ({ kind, state }) => kind !== "screen" && state !== "unused"
  );
  const show = (next: {
    readonly tab?: AttendanceTab;
    readonly day?: string;
  }): void => navigation.replace({ view: "attendance", tab, day, ...next });
  const rows = load.data?.rows ?? [];
  // An empty "Gelenler" says so itself; one with people in it says that others are left out.
  const isNarrowed =
    settled !== "" ||
    department !== null ||
    (tab !== "all" && isWho(tab) && rows.length > 0);
  const primaryAction = hasFiles
    ? {
        label: "Okumaları al",
        onClick: () => navigation.navigate({ view: "punch-import" }),
      }
    : { label: "Giriş ekranını aç", onClick: desk.openEntryScreen };
  const tabs = {
    items: [
      ...TABS.map(({ id, label }) => ({
        id,
        label,
        // "Kimler" narrows the first list: its count is of who is in it.
        count: load.data?.counts[id === "all" && isWho(tab) ? tab : id] ?? null,
      })),
      { id: "files", label: "Alınan dosyalar" },
    ],
    activeId: opened === "files" ? opened : isWho(tab) ? "all" : tab,
    onChange: (id: string) => {
      setLast(tab);
      show({ tab: id as AttendanceTab });
    },
  };
  if (opened === "files")
    return (
      <ListPage
        title="Giriş çıkış"
        subtitle="Okuyucuların dosyaları"
        primaryAction={primaryAction}
        tabs={tabs}
        panel={<TakenFiles />}
        testId="attendance"
      />
    );
  return (
    <>
      <ListPage
        title="Giriş çıkış"
        subtitle={formatDay(day)}
        primaryAction={primaryAction}
        actions={
          <div className="workforce-line workforce-line--tools">
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              size={UISize.MEDIUM}
              aria-label="Önceki gün"
              onClick={() => show({ day: shiftDay(day, -1) })}
            >
              <ChevronLeft aria-hidden />
            </Button>
            <DateField
              aria-label="Gün"
              value={day}
              max={today}
              onChange={({ target }) => {
                if (target.value !== "") show({ day: target.value });
              }}
            />
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              size={UISize.MEDIUM}
              aria-label="Sonraki gün"
              {...(day >= today
                ? { disabled: true, disabledReason: "Yarının kaydı yok." }
                : {})}
              onClick={() => show({ day: shiftDay(day, 1) })}
            >
              <ChevronRight aria-hidden />
            </Button>
            <DepartmentSelect value={department} onChange={setDepartment} />
            {isWho(tab) && (
              <Select<Who>
                label="Kimler"
                options={[...WHO]}
                value={tab}
                onChange={(next) => show({ tab: next })}
              />
            )}
          </div>
        }
        tabs={tabs}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Ad, sicil no ya da kart no",
        }}
        moreActions={[
          {
            id: "print",
            label: "Günlük listeyi yazdır",
            onSelect: () =>
              print({
                output: "day-list",
                record: day,
                params: { department },
              }),
          },
        ]}
        footer={{
          count: `${String(rows.length)} personel`,
          hint: "Personelin adına tıklayınca o günün okumaları açılır.",
        }}
        isLoading={load.isLoading && load.data === null}
        error={load.error}
        onRetry={load.reload}
        isEmpty={rows.length === 0}
        isFiltered={isNarrowed}
        onClearFilter={() => {
          setSearch("");
          setDepartment(null);
          if (isWho(tab)) show({ tab: "all" });
        }}
        empty={{ title: EMPTY[tab] }}
        testId="attendance"
      >
        <DataTable<DayRow>
          label="Giriş çıkış"
          rows={rows}
          getRowKey={({ staff }) => staff}
          onRowActivate={setOpen}
          columns={[
            {
              key: "name",
              label: "Personel",
              isAlwaysVisible: true,
              readOnly: "page",
              render: (row) => (
                <RecordLink onOpen={() => setOpen(row)}>{row.name}</RecordLink>
              ),
            },
            {
              key: "state",
              label: "Durum",
              readOnly: "computed",
              render: ({ state }) => <DayBadge state={state} />,
            },
            {
              key: "in",
              label: "Giriş",
              readOnly: "computed",
              isNumeric: true,
              render: ({ firstIn }) => clockText(firstIn),
            },
            {
              key: "out",
              label: "Çıkış",
              readOnly: "computed",
              isNumeric: true,
              render: ({ lastOut }) => clockText(lastOut),
            },
            {
              key: "worked",
              label: "Çalıştı",
              readOnly: "computed",
              isNumeric: true,
              render: ({ workedMin }) => minutesText(workedMin),
            },
            {
              key: "late",
              label: "Geç",
              readOnly: "computed",
              isNumeric: true,
              render: ({ lateMin }) => minutesText(lateMin),
            },
            {
              key: "early",
              label: "Erken çıkış",
              readOnly: "computed",
              isNumeric: true,
              render: ({ earlyMin }) => minutesText(earlyMin),
            },
            {
              key: "overtime",
              label: "Fazla",
              readOnly: "computed",
              isNumeric: true,
              render: ({ countedOvertimeMin }) =>
                minutesText(countedOvertimeMin),
            },
            {
              key: "shift",
              label: "Vardiya",
              readOnly: "computed",
              render: ({ shift }) => shift ?? "–",
            },
            {
              key: "department",
              label: "Departman",
              readOnly: "page",
              render: ({ department: unit }) => unit ?? "–",
            },
            {
              key: "phone",
              label: "Telefon",
              readOnly: "page",
              render: ({ phone }) => phoneText(phone),
            },
            {
              key: "code",
              label: "Sicil no",
              readOnly: "page",
              render: ({ code }) => code,
            },
            {
              key: "note",
              label: "Not",
              readOnly: "page",
              render: ({ note }) => (note === "" ? "–" : note),
            },
          ]}
        />
      </ListPage>
      {open !== null && (
        <DayDrawer
          staff={open.staff}
          day={open.day}
          onClose={() => setOpen(null)}
          onChanged={load.reload}
        />
      )}
    </>
  );
};

export { AttendancePage };
