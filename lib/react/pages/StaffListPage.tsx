import { todayIso } from "@handijitcom/app-kit";
import { ListPage, useNavigation } from "@handijitcom/app-kit/react";
import {
  ListCount,
  loadTiles,
  ProgramRecordDialog,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { DataTable } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { StaffRow } from "../answers";
import { DepartmentSelect } from "../fields";
import { dayText, useNamed, useNew, useSettled, useTabPage } from "../kit";
import type { Page } from "../kit";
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
  const [last, setLast] = useState<ListTab>("active");
  const tab = isPanel ? last : open;
  const { call, lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useState("");
  const settled = useSettled(search.trim());
  const [department, setDepartment] = useState<string | null>(null);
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
  const add = {
    label: `Yeni ${lower("staff")}`,
    onClick: () => setAdding(true),
  };
  useNew(isPanel ? null : add.onClick);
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
          count: <ListCount list={page} noun={lower("staff")} />,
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
          onRowActivate={({ id }) => navigation.navigate({ view: "staff", id })}
          columns={[
            {
              key: "code",
              label: "Sicil no",
              render: ({ code }) => code,
            },
            {
              key: "name",
              label: "Ad soyad",
              isAlwaysVisible: true,
              render: ({ name }) => name,
            },
            {
              key: "department",
              label: "Departman",
              render: (row) => row.department_name ?? "–",
            },
            {
              key: "method",
              label: "Kart / QR",
              render: ({ method }) => method ?? "Yok",
            },
            {
              key: "schedule",
              label: "Çalışma düzeni",
              render: (row) => row.schedule_name ?? "Yok",
            },
            tab === "left"
              ? {
                  key: "left",
                  label: "İşten çıkış",
                  render: (row: StaffRow) => dayText(row.left_on),
                }
              : {
                  key: "balance",
                  label: "Kalan izin (gün)",
                  isNumeric: true,
                  render: (row: StaffRow) =>
                    row.leave_balance === null
                      ? "–"
                      : String(row.leave_balance),
                },
          ]}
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
          onSaved={({ id }) => {
            setAdding(false);
            navigation.navigate({ view: "staff", id: String(id) });
          }}
        />
      )}
    </>
  );
};

export { StaffListPage };
