import { formatDay, todayIso } from "@handijitcom/app-kit";
import { ListPage, useNavigation } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { shiftDay } from "@handijitcom/engine-workforce-and-hr";
import {
  Button,
  DataTable,
  DateField,
  Select,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "react-bootstrap-icons";

import type { DayRow, ReaderStatus } from "../answers";
import { DepartmentSelect } from "../fields";
import { clockText, DayBadge, minutesText, useDesk, useSettled } from "../kit";
import { DayDrawer } from "../parts/day-drawer";
import type { DayTab, Route } from "../routes";

const TABS = [
  { id: "late", label: "Geç kalan" },
  { id: "early", label: "Erken çıkan" },
  { id: "absent", label: "Gelmeyen" },
  { id: "inside", label: "İçeride" },
  { id: "all", label: "Tümü" },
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

/** Giriş çıkış: a day, person by person. */
const AttendancePage = ({
  day: asked,
  tab = "all",
}: {
  readonly tab?: DayTab;
  readonly day?: string;
}): ReactElement => {
  const { call, print } = useEngine();
  const desk = useDesk();
  const navigation = useNavigation<Route>();
  const today = todayIso();
  const day = asked ?? today;
  const [search, setSearch] = useState("");
  const settled = useSettled(search.trim());
  const [department, setDepartment] = useState<string | null>(null);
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
  const show = (next: { readonly tab?: DayTab; readonly day?: string }): void =>
    navigation.replace({ view: "attendance", tab, day, ...next });
  const rows = load.data?.rows ?? [];
  const isNarrowed = settled !== "" || department !== null;
  return (
    <>
      <ListPage
        title="Giriş çıkış"
        subtitle={formatDay(day)}
        primaryAction={
          hasFiles
            ? {
                label: "Okumaları al",
                onClick: () => navigation.navigate({ view: "punch-import" }),
              }
            : { label: "Giriş ekranını aç", onClick: desk.openEntryScreen }
        }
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
        tabs={{
          items: TABS.map(({ id, label }) => ({
            id,
            label,
            count: load.data?.counts[id] ?? null,
          })),
          activeId: isWho(tab) ? "all" : tab,
          onChange: (id) => show({ tab: id as DayTab }),
        }}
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
              void print({
                output: "day-list",
                record: day,
                params: { department },
              }),
          },
        ]}
        footer={{
          count: `${String(rows.length)} personel`,
          hint: "Satıra tıklayınca o günün okumaları açılır.",
        }}
        isLoading={load.isLoading && load.data === null}
        error={load.error}
        onRetry={load.reload}
        isEmpty={rows.length === 0}
        isFiltered={isNarrowed}
        onClearFilter={() => {
          setSearch("");
          setDepartment(null);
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
              render: ({ name }) => name,
            },
            {
              key: "department",
              label: "Departman",
              render: ({ department: unit }) => unit ?? "–",
            },
            {
              key: "shift",
              label: "Vardiya",
              render: ({ shift }) => shift ?? "–",
            },
            {
              key: "in",
              label: "Giriş",
              isNumeric: true,
              render: ({ firstIn }) => clockText(firstIn),
            },
            {
              key: "out",
              label: "Çıkış",
              isNumeric: true,
              render: ({ lastOut }) => clockText(lastOut),
            },
            {
              key: "worked",
              label: "Çalıştı",
              isNumeric: true,
              render: ({ workedMin }) => minutesText(workedMin),
            },
            {
              key: "late",
              label: "Geç",
              isNumeric: true,
              render: ({ lateMin }) => minutesText(lateMin),
            },
            {
              key: "state",
              label: "Durum",
              render: ({ state }) => <DayBadge state={state} />,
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
