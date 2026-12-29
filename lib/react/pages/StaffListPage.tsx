import { todayIso } from "@handijitcom/app-kit";
import {
  ListPage,
  useNavigation,
  useTabState,
} from "@handijitcom/app-kit/react";
import {
  ListCount,
  loadTiles,
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { STAFF_STATE } from "@handijitcom/engine-workforce-and-hr";
import { DataTable, StatusBadge, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { StaffRow } from "../answers";
import { DepartmentSelect } from "../fields";
import { dayText, phoneText, useNamed, useSettled, useTabPage } from "../kit";
import type { Page } from "../kit";
import { useEditableColumns } from "../parts/editable";
import { useScheduleCell } from "../parts/schedule-cell";
import type { Route, StaffTab } from "../routes";
import { PrivacyPanel } from "./privacy-panel";
import { Departments } from "./small-lists";

type ListTab = Exclude<StaffTab, "departments" | "privacy">;

const TABS = [
  { id: "active", label: "Çalışanlar", filters: { active: true } },
  { id: "left", label: "Ayrılanlar", filters: { active: false } },
  { id: "all", label: "Tümü", filters: {} },
] as const satisfies readonly {
  readonly id: ListTab;
  readonly label: string;
  readonly filters: object;
}[];

/** What a new person is asked for; the rest of the card waits on its page. */
const NEW_FIELDS = [
  "name",
  "department",
  "hired_on",
  "card_code",
  "schedule",
  "phone",
  "birth_date",
] as const;

/** Personel: who works here and who left, the departments, and the KVKK records. */
const StaffListPage = ({
  tab: open = "active",
}: {
  readonly tab?: StaffTab;
}): ReactElement => {
  const isPanel = open === "departments" || open === "privacy";
  // The lists under the other tabs stay where they were left.
  const [last, setLast] = useTabState<ListTab>("last", "active");
  const tab = isPanel ? last : open;
  const { call, lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState("search", "");
  const settled = useSettled(search.trim());
  const [department, setDepartment] = useTabState<string | null>(
    "department",
    null
  );
  const [isAdding, setAdding] = useState(false);
  const schedules = useNamed("shifts.schedule");
  const queryOf = (filters: object) => ({
    ...(settled === "" ? {} : { search: settled }),
    filters: {
      ...filters,
      ...(department === null ? {} : { department: [department] }),
    },
  });
  const counts = useLoad(
    () =>
      loadTiles(
        Object.fromEntries(
          TABS.map(({ filters, id }) => [
            id,
            async () =>
              (
                await call<Page<StaffRow>>("staff.employee:list", {
                  ...queryOf(filters),
                  limit: 1,
                })
              ).total,
          ])
        ) as Record<ListTab, () => Promise<number>>
      ),
    [settled, department]
  );
  const { filters } = TABS.find(
    ({ id }) => id === tab
  ) as (typeof TABS)[number];
  const page = useTabPage<StaffRow>(
    tab,
    "staff.employee:list",
    queryOf(filters)
  );
  const openPerson = ({ id }: StaffRow): void =>
    navigation.navigate({ view: "staff", id });
  const editable = useEditableColumns<StaffRow>("staff.employee", {
    onChanged: page.reload,
    onOpen: openPerson,
  });
  const scheduleCell = useScheduleCell(schedules, page.reload);
  /** Says what was most likely not meant; the page of the person opens either way. */
  const tellUnusual = async (
    id: string,
    name: string,
    hiredOn: string
  ): Promise<void> => {
    if (hiredOn > todayIso())
      toast.warning(
        `${name} işe ${dayText(hiredOn)} günü başlıyor; kartı o güne kadar geçmez.`
      );
    const { rows } = await call<Page<StaffRow>>("staff.employee:list", {
      search: name,
      limit: 20,
    });
    const twin = rows.find((row) => row.id !== id && row.name === name);
    if (twin !== undefined)
      toast.warning(
        `${name} adında bir personel daha var (sicil ${twin.code}). Aynı kişiyse yeni kaydı silin.`
      );
  };
  const add = {
    label: `Yeni ${lower("staff")}`,
    onClick: () => setAdding(true),
  };
  const tabs = [
    ...TABS.map(({ id, label }) => ({
      id,
      label,
      count: counts.data?.[id] ?? null,
    })),
    { id: "departments", label: "Departmanlar" },
    { id: "privacy", label: "KVKK" },
  ];
  const openTab = (id: string): void => {
    setLast(tab);
    navigation.replace({ view: "staff-list", tab: id as StaffTab });
  };
  if (isPanel)
    return (
      <ListPage
        title={term("staff.plural")}
        tabs={{ items: tabs, activeId: open, onChange: openTab }}
        panel={open === "departments" ? <Departments /> : <PrivacyPanel />}
        testId="staff-list"
      />
    );
  return (
    <>
      <ListPage
        title={term("staff.plural")}
        primaryAction={add}
        actions={
          <DepartmentSelect value={department} onChange={setDepartment} />
        }
        tabs={{ items: tabs, activeId: tab, onChange: openTab }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Ad, telefon, sicil, T.C. kimlik ya da kart no",
        }}
        footer={{
          count: <ListCount list={page} />,
        }}
        isLoading={page.isLoading}
        error={page.error}
        onRetry={page.reload}
        isEmpty={page.data?.rows.length === 0}
        isFiltered={settled !== "" || department !== null}
        onClearFilter={() => {
          setSearch("");
          setDepartment(null);
        }}
        empty={
          tab === "left"
            ? {
                title: "İşten ayrılan yok.",
                description: "Ayrılanların kayıtları burada durur.",
              }
            : {
                title: `Henüz ${lower("staff")} yok.`,
                description:
                  "Tek tek ekleyin ya da Ayarlar › İçe ve dışa aktarma'dan Excel listenizi alın.",
                action: add,
              }
        }
        testId="staff-list"
      >
        <DataTable<StaffRow>
          label={term("staff.plural")}
          rows={page.data?.rows ?? []}
          getRowKey={({ id }) => id}
          onRowActivate={openPerson}
          columns={editable([
            {
              key: "name",
              label: "Ad soyad",
              isAlwaysVisible: true,
              render: ({ name }) => name,
            },
            ...(tab === "all"
              ? [
                  {
                    key: "active",
                    label: "Durum",
                    readOnly: "page" as const,
                    render: ({ active }: StaffRow) => (
                      <StatusBadge tone={active ? "success" : "neutral"}>
                        {active ? STAFF_STATE.active : STAFF_STATE.left}
                      </StatusBadge>
                    ),
                  },
                ]
              : []),
            {
              key: "department",
              label: "Departman",
              render: (row) => row.department_name ?? "–",
            },
            { key: "title", label: "Görev", render: (row) => row.title ?? "–" },
            {
              key: "phone",
              label: "Telefon",
              render: ({ phone }) => phoneText(phone),
            },
            ...(tab === "left"
              ? []
              : [
                  {
                    key: "schedule",
                    label: "Çalışma düzeni",
                    render: (row: StaffRow) => row.schedule_name ?? "Yok",
                    edit: scheduleCell,
                  },
                  {
                    key: "leave_balance",
                    label: "Kalan izin (gün)",
                    isNumeric: true,
                    render: (row: StaffRow) =>
                      row.leave_balance === null
                        ? "–"
                        : String(row.leave_balance),
                  },
                  {
                    key: "method",
                    label: "Kart / QR",
                    render: ({ method }: StaffRow) => method ?? "Yok",
                  },
                ]),
            {
              key: "hired_on",
              label: "İşe giriş",
              render: (row) => dayText(row.hired_on),
            },
            ...(tab === "active"
              ? []
              : [
                  {
                    key: "left_on",
                    label: "İşten çıkış",
                    render: (row: StaffRow) => dayText(row.left_on),
                  },
                ]),
            { key: "code", label: "Sicil no", render: ({ code }) => code },
          ])}
        />
      </ListPage>
      {isAdding && (
        <ProgramRecordDialog
          record="employee"
          fields={NEW_FIELDS}
          initial={{
            hired_on: todayIso(),
            // With one pattern there is nothing to choose.
            ...(schedules.length === 1 ? { schedule: schedules[0]?.id } : {}),
          }}
          title={`Yeni ${lower("staff")}`}
          onClose={() => setAdding(false)}
          onSaved={({ hired_on, id, name }) => {
            setAdding(false);
            void tellUnusual(String(id), String(name), String(hired_on));
            navigation.navigate({ view: "staff", id: String(id) });
          }}
        />
      )}
    </>
  );
};

export { StaffListPage };
