import { todayIso } from "@handijitcom/app-kit";
import {
  ListPage,
  useNavigation,
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  ListCount,
  loadTiles,
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { HOLIDAY_KINDS } from "@handijitcom/engine-workforce-and-hr";
import {
  Button,
  DataTable,
  StatusBadge,
  TableCheckbox,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { StaffRow } from "../answers";
import { AskFirst } from "../dialogs/action";
import {
  AssignDialog,
  HolidaysDialog,
  OverrideDialog,
} from "../dialogs/schedules";
import { DepartmentSelect } from "../fields";
import {
  dayText,
  labelIn,
  useNamed,
  useRun,
  useSettled,
  useTabPage,
} from "../kit";
import type { Named, Page } from "../kit";
import { useEditableColumns } from "../parts/editable";
import { useScheduleCell } from "../parts/schedule-cell";
import type { Route, SchedulesTab } from "../routes";
import { ShiftTypes } from "./small-lists";

type Listed = { readonly id: string; readonly version: number };
type ScheduleRow = Listed &
  Named & { readonly cycle_days: number; readonly staff_count: number };
type OverrideRow = Listed & {
  readonly day: string;
  readonly staff: string;
  readonly staff_name: string;
  readonly shift_type_name: string | null;
  readonly reason: string | null;
};
type HolidayRow = Listed &
  Named & {
    readonly day: string;
    readonly kind: string;
    readonly half_from: string | null;
  };

type ListTab = Exclude<SchedulesTab, "shifts">;

const TABS = [
  { id: "patterns", label: "Düzenler", channel: "shifts.schedule" },
  { id: "people", label: "Kim hangi düzende", channel: "staff.employee" },
  {
    id: "overrides",
    label: "Tek gün değişiklikleri",
    channel: "shifts.day-override",
  },
  { id: "holidays", label: "Tatiller", channel: "shifts.holiday" },
] as const satisfies readonly {
  readonly id: ListTab;
  readonly label: string;
  readonly channel: string;
}[];

const SEARCH: Readonly<Record<ListTab, string>> = {
  patterns: "Düzenin adı",
  people: "Ad, sicil no ya da kart no",
  overrides: "Personelin adı",
  holidays: "Tatilin adı",
};

type Dialog =
  | { readonly kind: "assign"; readonly people: readonly Named[] }
  | { readonly kind: "override" | "suggest" }
  | { readonly kind: "holiday"; readonly row: HolidayRow | null }
  | {
      readonly kind: "remove";
      readonly channel: string;
      readonly row: Listed;
      readonly title: string;
    };

/** Çalışma düzeni: the patterns, who follows which, single days, the holidays, the shift types. */
const SchedulesPage = ({
  tab: open = "patterns",
  year: asked,
}: {
  readonly tab?: SchedulesTab;
  /** Opens with that year's official holidays, ready to add. */
  readonly year?: number;
}): ReactElement => {
  // The lists under the shift types stay where they were left.
  const [last, setLast] = useTabState<ListTab>("last", "patterns");
  const tab = open === "shifts" ? last : open;
  const { call, term } = useEngine();
  const { ask } = useRun();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState("search", "");
  const settled = useSettled(search.trim());
  const [department, setDepartment] = useTabState<string | null>(
    "department",
    null
  );
  const [chosen, setChosen] = useState<ReadonlyMap<string, Named>>(new Map());
  const [dialog, setDialog] = useState<Dialog | null>(
    asked === undefined ? null : { kind: "suggest" }
  );
  const year = Number(todayIso().slice(0, 4));
  const { channel } = TABS.find(
    ({ id }) => id === tab
  ) as (typeof TABS)[number];
  const page = useTabPage<Listed>(tab, `${channel}:list`, {
    ...(settled === "" ? {} : { search: settled }),
    ...(tab === "people"
      ? {
          filters: {
            active: true,
            ...(department === null ? {} : { department: [department] }),
          },
        }
      : {}),
  });
  const counts = useLoad(
    () =>
      loadTiles(
        Object.fromEntries(
          TABS.map((each) => [
            each.id,
            async () =>
              (
                await call<Page<unknown>>(`${each.channel}:list`, {
                  ...(each.id === "people"
                    ? { filters: { active: true } }
                    : {}),
                  limit: 1,
                })
              ).total,
          ])
        ) as Record<ListTab, () => Promise<number>>
      ),
    []
  );
  const { reload } = page;
  const openPattern = ({ id }: ScheduleRow): void =>
    navigation.navigate({ view: "schedule", id });
  const patternColumns = useEditableColumns<ScheduleRow>("shifts.schedule", {
    onChanged: reload,
    onOpen: openPattern,
  });
  const peopleColumns = useEditableColumns<StaffRow>("staff.employee", {
    onChanged: reload,
    onOpen: ({ id }) => navigation.navigate({ view: "staff", id }),
  });
  const scheduleCell = useScheduleCell(useNamed("shifts.schedule"), reload);
  const overrideColumns = useEditableColumns<OverrideRow>(
    "shifts.day-override",
    {
      onChanged: reload,
      onOpen: ({ staff }) => navigation.navigate({ view: "staff", id: staff }),
    }
  );
  const holidayColumns = useEditableColumns<HolidayRow>("shifts.holiday", {
    onChanged: reload,
    onOpen: (row) => setDialog({ kind: "holiday", row }),
    // Only a half day has the hour it begins at.
    isClosed: ({ kind }, key) => key === "half_from" && kind !== "half_day",
  });
  const close = (): void => {
    setDialog(null);
    // Coming back to the page later does not open the year again.
    if (asked !== undefined) navigation.replace({ view: "schedules", tab });
  };
  const changed = (): void => {
    close();
    setChosen(new Map());
    page.reload();
    counts.reload();
  };
  const actions = {
    patterns: {
      label: "Yeni düzen",
      onClick: () => navigation.navigate({ view: "schedule", id: null }),
    },
    people: {
      label:
        chosen.size === 0
          ? "Seçilenlere düzen ver"
          : `${String(chosen.size)} personele düzen ver`,
      onClick: () =>
        setDialog({ kind: "assign", people: [...chosen.values()] }),
    },
    overrides: {
      label: "Değişiklik yaz",
      isNew: true,
      onClick: () => setDialog({ kind: "override" }),
    },
    holidays: {
      label: "Resmî tatilleri ekle",
      onClick: () => setDialog({ kind: "suggest" }),
    },
  } as const;
  const empty = {
    patterns: {
      title: "Henüz çalışma düzeni yok.",
      description:
        "Haftanın ya da dönüşün her gününe bir vardiya ya da tatil seçin.",
      action: actions.patterns,
    },
    people: {
      title: "Henüz personel yok.",
      description: "Personeli ekleyince düzenini burada verirsiniz.",
    },
    overrides: {
      title: "Tek gün değişikliği yok.",
      description:
        "Bir personelin bir günü düzeninden farklıysa burada yazılır.",
      action: actions.overrides,
    },
    holidays: {
      title: "Henüz tatil yok.",
      description: "Yılın resmî tatilleri hazır gelir; seçip ekleyin.",
      action: actions.holidays,
    },
  }[tab];
  const remove = (row: Listed, title: string): ReactElement => (
    <WriteButton
      type="button"
      variant={UIVariant.GHOST}
      size={UISize.XSMALL}
      onClick={(event) => {
        event.stopPropagation();
        setDialog({ kind: "remove", channel, row, title });
      }}
    >
      Sil
    </WriteButton>
  );
  const loaded = page.data;
  const rowsOf = <Row,>(): readonly Row[] =>
    (loaded?.rows ?? []) as unknown as readonly Row[];
  // The box over the column is about the people listed; who was chosen in another search stays.
  const people = tab === "people" ? rowsOf<StaffRow>() : [];
  const listed = people.filter(({ id }) => chosen.has(id)).length;
  const isAllChosen = people.length > 0 && listed === people.length;
  const unlisted = chosen.size - listed;
  const isWhole =
    settled === "" && department === null && page.more === undefined;
  const tabs = [
    ...TABS.map(({ id, label }) => ({
      id,
      label,
      count: counts.data?.[id] ?? null,
    })),
    { id: "shifts", label: "Vardiya türleri" },
  ];
  const openTab = (id: string): void => {
    setSearch("");
    setLast(tab);
    navigation.replace({ view: "schedules", tab: id as SchedulesTab });
  };
  if (open === "shifts")
    return (
      <ListPage
        title={term("schedule")}
        tabs={{ items: tabs, activeId: open, onChange: openTab }}
        panel={<ShiftTypes />}
        testId="schedules"
      />
    );
  return (
    <>
      <ListPage
        title={term("schedule")}
        // Nobody chosen: the page has no main action yet, the line under the list says why.
        {...(tab === "people" && chosen.size === 0
          ? {}
          : { primaryAction: actions[tab] })}
        actions={
          tab === "people" ? (
            <DepartmentSelect value={department} onChange={setDepartment} />
          ) : tab === "holidays" ? (
            <WriteButton
              type="button"
              variant={UIVariant.SECONDARY}
              isNew
              onClick={() => setDialog({ kind: "holiday", row: null })}
            >
              Yeni tatil
            </WriteButton>
          ) : undefined
        }
        tabs={{ items: tabs, activeId: tab, onChange: openTab }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: SEARCH[tab],
        }}
        footer={{
          count: <ListCount list={page} />,
          ...(tab === "people"
            ? {
                hint:
                  chosen.size === 0
                    ? "Personeli işaretleyip hepsine birden düzen verin."
                    : `${String(chosen.size)} personel seçili${unlisted === 0 ? "" : `, ${String(unlisted)} tanesi şu an listede görünmüyor`}.`,
              }
            : {}),
        }}
        isLoading={page.isLoading}
        error={page.error}
        onRetry={page.reload}
        isEmpty={loaded?.rows.length === 0}
        isFiltered={settled !== "" || (tab === "people" && department !== null)}
        onClearFilter={() => {
          setSearch("");
          setDepartment(null);
        }}
        empty={empty}
        testId="schedules"
      >
        {tab === "patterns" && (
          <DataTable<ScheduleRow>
            label="Çalışma düzenleri"
            rows={rowsOf<ScheduleRow>()}
            getRowKey={({ id }) => id}
            onRowActivate={openPattern}
            columns={patternColumns([
              {
                key: "name",
                label: "Düzen",
                isAlwaysVisible: true,
                render: ({ name }) => name,
              },
              {
                key: "cycle_days",
                label: "Tekrar",
                // Another length asks for its days: the pattern's page.
                readOnly: "page",
                render: (row) =>
                  row.cycle_days === 7
                    ? "Her hafta"
                    : `${String(row.cycle_days)} günde bir`,
              },
              {
                key: "staff_count",
                label: "Personel",
                isNumeric: true,
                render: (row) => String(row.staff_count),
              },
              {
                key: "actions",
                srLabel: "İşlemler",
                align: "end",
                isPrintHidden: true,
                render: (row) => remove(row, `${row.name} silinsin mi?`),
              },
            ])}
          />
        )}
        {tab === "people" && (
          <DataTable<StaffRow>
            label="Kim hangi düzende"
            rows={rowsOf<StaffRow>()}
            getRowKey={({ id }) => id}
            columns={peopleColumns([
              {
                key: "check",
                title: "Seç",
                label: (
                  <TableCheckbox
                    label={
                      isWhole ? "Hepsini seç" : "Listedekilerin hepsini seç"
                    }
                    checked={isAllChosen}
                    disabled={people.length === 0}
                    isIndeterminate={!isAllChosen && listed > 0}
                    onChange={() => {
                      const next = new Map(chosen);
                      for (const { id, name } of people)
                        if (isAllChosen) next.delete(id);
                        else next.set(id, { id, name });
                      setChosen(next);
                    }}
                  />
                ),
                isPrintHidden: true,
                render: ({ id, name }) => (
                  <TableCheckbox
                    label={`${name} seç`}
                    checked={chosen.has(id)}
                    onChange={({ target }) => {
                      const next = new Map(chosen);
                      if (target.checked) next.set(id, { id, name });
                      else next.delete(id);
                      setChosen(next);
                    }}
                  />
                ),
              },
              {
                key: "name",
                label: "Personel",
                isAlwaysVisible: true,
                render: ({ name }) => name,
              },
              {
                key: "department",
                label: "Departman",
                render: (row) => row.department_name ?? "–",
              },
              {
                key: "schedule",
                label: "Çalışma düzeni",
                render: (row) =>
                  row.schedule_name ?? (
                    <StatusBadge tone="warning">Düzen yok</StatusBadge>
                  ),
                edit: scheduleCell,
              },
              {
                key: "actions",
                srLabel: "İşlemler",
                align: "end",
                isPrintHidden: true,
                render: ({ id, name }) => (
                  <WriteButton
                    type="button"
                    variant={UIVariant.GHOST}
                    size={UISize.XSMALL}
                    onClick={() =>
                      setDialog({ kind: "assign", people: [{ id, name }] })
                    }
                  >
                    Düzen ver
                  </WriteButton>
                ),
              },
            ])}
          />
        )}
        {tab === "overrides" && (
          <DataTable<OverrideRow>
            label="Tek gün değişiklikleri"
            rows={rowsOf<OverrideRow>()}
            getRowKey={({ id }) => id}
            columns={overrideColumns([
              { key: "day", label: "Gün", render: ({ day }) => dayText(day) },
              {
                key: "staff",
                label: "Personel",
                isAlwaysVisible: true,
                render: (row) => row.staff_name,
              },
              {
                key: "shift_type",
                label: "O günün vardiyası",
                render: (row) => row.shift_type_name ?? "Tatil",
              },
              {
                key: "reason",
                label: "Neden",
                render: ({ reason }) => reason ?? "–",
              },
              {
                key: "actions",
                srLabel: "İşlemler",
                align: "end",
                isPrintHidden: true,
                render: (row) =>
                  remove(
                    row,
                    `${row.staff_name}, ${dayText(row.day)} değişikliği silinsin mi?`
                  ),
              },
            ])}
          />
        )}
        {tab === "holidays" && (
          <DataTable<HolidayRow>
            label="Tatiller"
            rows={rowsOf<HolidayRow>()}
            getRowKey={({ id }) => id}
            onRowActivate={(row) => setDialog({ kind: "holiday", row })}
            columns={holidayColumns([
              { key: "day", label: "Gün", render: ({ day }) => dayText(day) },
              {
                key: "name",
                label: "Ad",
                isAlwaysVisible: true,
                render: ({ name }) => name,
              },
              {
                key: "kind",
                label: "Tür",
                render: ({ kind }) => labelIn(HOLIDAY_KINDS, kind),
              },
              {
                key: "half_from",
                label: "Tatil başlangıcı",
                render: (row) => row.half_from ?? "–",
              },
              {
                key: "actions",
                srLabel: "İşlemler",
                align: "end",
                isPrintHidden: true,
                render: (row) => remove(row, `${row.name} silinsin mi?`),
              },
            ])}
          />
        )}
      </ListPage>
      {dialog?.kind === "assign" && (
        <AssignDialog people={dialog.people} onClose={close} onDone={changed} />
      )}
      {dialog?.kind === "override" && (
        <OverrideDialog onClose={close} onDone={changed} />
      )}
      {dialog?.kind === "suggest" && (
        <SuggestYear
          year={year}
          {...(asked === undefined ? {} : { asked })}
          onClose={close}
          onDone={changed}
        />
      )}
      {dialog?.kind === "holiday" && (
        <ProgramRecordDialog
          record="holiday"
          row={dialog.row}
          fields={["day", "name", "kind", "half_from"]}
          title={dialog.row === null ? "Yeni tatil" : "Tatili değiştir"}
          onClose={close}
          onSaved={changed}
        />
      )}
      {dialog?.kind === "remove" && (
        <AskFirst
          title={dialog.title}
          description="Etkilenen günler yeniden hesaplanır."
          confirmLabel="Sil"
          onClose={close}
          onConfirm={async () => {
            await ask(
              `${dialog.channel}:remove`,
              { id: dialog.row.id, version: dialog.row.version },
              { done: "Silindi." }
            );
            changed();
          }}
        />
      )}
    </>
  );
};

/** In December the days asked about are those of the year to come. */
const SuggestYear = ({
  asked: given = null,
  onClose,
  onDone,
  year,
}: {
  /** The year to show; none picks this year, or in December the first one that is missing. */
  readonly asked?: number | null;
  readonly year: number;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const isDecember = todayIso().slice(5, 7) === "12";
  const [asked, setAsked] = useState<number | null>(
    given ?? (isDecember ? null : year)
  );
  const { call } = useEngine();
  const kept = useLoad(
    () =>
      isDecember
        ? call<readonly { isKept: boolean }[]>("shifts.holidays.suggest", {
            year,
          })
        : Promise.resolve([]),
    [year]
  );
  const shown =
    asked ??
    (kept.data === null
      ? null
      : kept.data.some(({ isKept }) => !isKept)
        ? year
        : year + 1);
  return (
    <>
      {shown === null ? null : (
        <HolidaysDialog
          key={shown}
          year={shown}
          onClose={onClose}
          onDone={onDone}
          other={
            <Button
              type="button"
              variant={UIVariant.GHOST}
              size={UISize.SMALL}
              onClick={() => setAsked(shown === year ? year + 1 : year)}
            >
              {`${String(shown === year ? year + 1 : year)} yılını göster`}
            </Button>
          }
        />
      )}
    </>
  );
};

export { SchedulesPage };
