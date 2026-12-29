import { todayIso } from "@handijitcom/app-kit";
import {
  ListPage,
  useNavigation,
  useTabState,
} from "@handijitcom/app-kit/react";
import {
  ListCount,
  loadTiles,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  periodDays,
  periodOf,
  shiftDay,
} from "@handijitcom/engine-workforce-and-hr";
import { DataTable, RecordLink, Select, StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { BalanceRow, LeaveRow } from "../answers";
import { LeaveDialog } from "../dialogs/leave";
import { DepartmentSelect } from "../fields";
import { dayText, useNamed, useSettled, useTabPage } from "../kit";
import type { Named, Page } from "../kit";
import { useEditableColumns } from "../parts/editable";
import { isHourlyDay, LeaveDrawer, leaveLength } from "../parts/leave-drawer";
import type { LeavesTab, Route } from "../routes";
import { LeaveTypes } from "./small-lists";

type ListTab = Exclude<LeavesTab, "types">;

const TABS = [
  { id: "month", label: "Bu ay" },
  { id: "next", label: "Gelecek" },
  { id: "balances", label: "Bakiyeler" },
  { id: "all", label: "Tümü" },
] as const satisfies readonly {
  readonly id: ListTab;
  readonly label: string;
}[];

const EMPTY: Readonly<Record<ListTab, string>> = {
  month: "Bu ay izinli yok.",
  next: "Gelecek aylara yazılmış izin yok.",
  balances: "Henüz personel yok.",
  all: "Henüz izin yok.",
};

const EVERY = "every";
const LAST_DAY = "9999-12-31";

/** The days a tab's leaves touch; none is every leave. */
const rangeOf = (tab: ListTab): Readonly<Record<string, unknown>> => {
  const month = periodDays(periodOf(todayIso()));
  if (tab === "month") return { range: month };
  return tab === "next"
    ? { range: { from: shiftDay(month.to, 1), to: LAST_DAY } }
    : {};
};

/** İzinler: who is away and when, and what is left to everybody; the leave types. */
const LeavesPage = ({
  tab: open = "month",
}: {
  readonly tab?: LeavesTab;
}): ReactElement => {
  // The lists under the leave types stay where they were left.
  const [last, setLast] = useTabState<ListTab>("last", "month");
  const tab = open === "types" ? last : open;
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const types = useNamed("leave.type");
  const [search, setSearch] = useTabState("search", "");
  const settled = useSettled(search.trim());
  const [type, setType] = useState<string | null>(null);
  const [department, setDepartment] = useTabState<string | null>(
    "department",
    null
  );
  const [shown, setShown] = useState<string | null>(null);
  const [writing, setWriting] = useState<Named | "anybody" | null>(null);
  const isBalances = tab === "balances";
  const questionOf = (id: ListTab): readonly [string, object] =>
    id === "balances"
      ? ["leave.balances", { department }]
      : [
          "leave.leave:list",
          {
            filters: {
              ...rangeOf(id),
              ...(type === null ? {} : { type: [type] }),
            },
          },
        ];
  const [channel, question] = questionOf(tab);
  const page = useTabPage<unknown>(tab, channel, {
    ...question,
    ...(settled === "" ? {} : { search: settled }),
  });
  const counts = useLoad(
    () =>
      loadTiles(
        Object.fromEntries(
          TABS.map(({ id }) => [
            id,
            async () => {
              const [from, asked] = questionOf(id);
              return (await call<Page<unknown>>(from, { ...asked, limit: 1 }))
                .total;
            },
          ])
        ) as Record<ListTab, () => Promise<number>>
      ),
    [type, department]
  );
  const reload = (): void => {
    page.reload();
    counts.reload();
  };
  const editable = useEditableColumns<LeaveRow>("leave.leave", {
    onChanged: reload,
    onOpen: ({ id }) => setShown(id),
    isClosed: isHourlyDay,
  });
  const loaded = page.data;
  const write = {
    label: "İzin yaz",
    isNew: true,
    onClick: () => setWriting("anybody"),
  };
  const tabs = [
    ...TABS.map(({ id, label }) => ({
      id,
      label,
      count: counts.data?.[id] ?? null,
    })),
    { id: "types", label: "İzin türleri" },
  ];
  const openTab = (id: string): void => {
    setSearch("");
    setLast(tab);
    navigation.replace({ view: "leaves", tab: id as LeavesTab });
  };
  if (open === "types")
    return (
      <ListPage
        title="İzinler"
        tabs={{ items: tabs, activeId: open, onChange: openTab }}
        panel={<LeaveTypes />}
        testId="leaves"
      />
    );
  return (
    <>
      <ListPage
        title="İzinler"
        primaryAction={write}
        actions={
          isBalances ? (
            <DepartmentSelect value={department} onChange={setDepartment} />
          ) : (
            <Select
              label="İzin türü"
              options={[
                { value: EVERY, label: "Bütün izin türleri" },
                ...types.map(({ id, name }) => ({ value: id, label: name })),
              ]}
              value={type ?? EVERY}
              onChange={(next) => setType(next === EVERY ? null : next)}
            />
          )
        }
        tabs={{ items: tabs, activeId: tab, onChange: openTab }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Personelin adı",
        }}
        footer={{
          count: <ListCount list={page} />,
          hint: isBalances
            ? "Satıra tıklayınca o personele izin yazılır."
            : "Personelin adına tıklayınca izin açılır.",
        }}
        isLoading={page.isLoading}
        error={page.error}
        onRetry={page.reload}
        isEmpty={loaded?.rows.length === 0}
        isFiltered={settled !== "" || (isBalances ? department : type) !== null}
        onClearFilter={() => {
          setSearch("");
          setType(null);
          setDepartment(null);
        }}
        empty={{
          title: EMPTY[tab],
          ...(isBalances ? {} : { action: write }),
        }}
        testId="leaves"
      >
        {isBalances ? (
          <DataTable<BalanceRow>
            label="Yıllık izin bakiyeleri"
            rows={(loaded?.rows ?? []) as readonly BalanceRow[]}
            getRowKey={({ staff }) => staff}
            onRowActivate={({ name, staff }) => setWriting({ id: staff, name })}
            columns={[
              {
                key: "name",
                label: "Personel",
                isAlwaysVisible: true,
                readOnly: "page",
                render: ({ name, staff }) => (
                  <RecordLink
                    onOpen={() =>
                      navigation.navigate({ view: "staff", id: staff })
                    }
                  >
                    {name}
                  </RecordLink>
                ),
              },
              {
                key: "left",
                label: "Kalan",
                readOnly: "computed",
                isNumeric: true,
                render: ({ left }) =>
                  left < 0 ? (
                    <StatusBadge tone="danger">{String(left)}</StatusBadge>
                  ) : (
                    String(left)
                  ),
              },
              {
                key: "right",
                label: "Hak edilen",
                readOnly: "computed",
                isNumeric: true,
                render: ({ right }) => String(right),
              },
              {
                key: "used",
                label: "Kullanılan",
                readOnly: "computed",
                isNumeric: true,
                render: ({ used }) => String(used),
              },
              {
                key: "next",
                label: "Sıradaki hak",
                readOnly: "computed",
                render: ({ next }) =>
                  `${dayText(next.accruedOn)}: ${String(next.days)} gün`,
              },
              {
                key: "department",
                label: "Departman",
                readOnly: "page",
                render: (row) => row.department ?? "–",
              },
              {
                key: "seniority",
                label: "Kıdem başlangıcı",
                readOnly: "page",
                render: ({ seniorityFrom }) => dayText(seniorityFrom),
              },
              {
                key: "code",
                label: "Sicil no",
                readOnly: "page",
                render: ({ code }) => code,
              },
            ]}
          />
        ) : (
          <DataTable<LeaveRow>
            label="İzinler"
            rows={(loaded?.rows ?? []) as readonly LeaveRow[]}
            getRowKey={({ id }) => id}
            onRowActivate={({ id }) => setShown(id)}
            columns={editable([
              {
                key: "staff",
                label: "Personel",
                isAlwaysVisible: true,
                render: (row) => row.staff_name,
              },
              {
                key: "type",
                label: "İzin türü",
                render: (row) => row.type_name,
              },
              {
                key: "starts_on",
                label: "Başlangıç",
                render: (row) => dayText(row.starts_on),
              },
              {
                key: "ends_on",
                label: "Bitiş",
                render: (row) => dayText(row.ends_on),
              },
              {
                key: "length",
                label: "Süre",
                readOnly: "computed",
                render: leaveLength,
              },
              {
                key: "document",
                label: "Belge",
                readOnly: "page",
                render: (row) =>
                  row.lacks_document ? (
                    <StatusBadge tone="warning">Belge bekliyor</StatusBadge>
                  ) : (
                    "–"
                  ),
              },
              {
                key: "department",
                label: "Departman",
                readOnly: "page",
                render: (row) => row.department_name ?? "–",
              },
              { key: "note", label: "Not", render: ({ note }) => note ?? "–" },
            ])}
          />
        )}
      </ListPage>
      {shown !== null && (
        <LeaveDrawer
          id={shown}
          onClose={() => setShown(null)}
          onChanged={reload}
        />
      )}
      {writing !== null && (
        <LeaveDialog
          person={writing === "anybody" ? null : writing}
          onClose={() => setWriting(null)}
          onDone={() => {
            setWriting(null);
            reload();
          }}
        />
      )}
    </>
  );
};

export { LeavesPage };
