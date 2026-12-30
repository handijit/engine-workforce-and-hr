import { formatDateTime } from "@handijitcom/app-kit";
import {
  ListPage,
  useNavigation,
  useTabState,
} from "@handijitcom/app-kit/react";
import {
  ListCount,
  useEngine,
  useLoad,
  useMoreList,
} from "@handijitcom/app-kit/program-react";
import { ISSUES } from "@handijitcom/engine-workforce-and-hr";
import { DataTable, RecordLink, StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { DayRow, UnknownCard } from "../answers";
import { AssignCardDialog } from "../dialogs/attendance";
import { DepartmentSelect } from "../fields";
import { clockText, dayText, labelIn, phoneText, useSettled } from "../kit";
import { DayDrawer } from "../parts/day-drawer";
import type { IssuesTab, Route } from "../routes";

const TABS = [
  { id: "all", label: "Tümü" },
  { id: "single_punch", label: "Tek okuma" },
  { id: "off_shift", label: "Vardiya dışı" },
  { id: "unknown", label: "Tanınmayan kart" },
] as const satisfies readonly {
  readonly id: IssuesTab;
  readonly label: string;
}[];

/** What waits: a day of somebody's, or a card nobody holds. */
type Waiting =
  | { readonly kind: "day"; readonly row: DayRow }
  | { readonly kind: "card"; readonly card: UnknownCard };

const fold = (text: string): string => text.toLocaleLowerCase("tr");
const nameOf = (each: Waiting): string =>
  each.kind === "day" ? each.row.name : `Kart ${each.card.code}`;

/** Düzeltmeler: the days a reading is missing from, and the cards nobody holds. */
const IssuesPage = ({
  tab = "all",
}: {
  readonly tab?: IssuesTab;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState("search", "");
  const [department, setDepartment] = useTabState<string | null>(
    "department",
    null
  );
  const [open, setOpen] = useState<Waiting | null>(null);
  const settled = useSettled(search.trim());
  const days = useMoreList<
    DayRow,
    { readonly counts: Readonly<Record<string, number>> }
  >("attendance.issues", {
    issue: tab === "single_punch" || tab === "off_shift" ? tab : null,
    department,
    search: settled,
  });
  const unknown = useLoad(
    () => call<readonly UnknownCard[]>("punches.unknown.list"),
    []
  );
  const reload = (): void => {
    days.reload();
    unknown.reload();
  };
  const isRead = days.data !== null && unknown.data !== null;
  const cards = (unknown.data ?? []).filter((card) =>
    fold(`Kart ${card.code}`).includes(fold(settled))
  );
  // A card belongs to no department.
  const shownCards = department === null ? cards : [];
  const dayCounts = days.data?.counts ?? {};
  const counts: Readonly<Record<IssuesTab, number>> = {
    single_punch: dayCounts["single_punch"] ?? 0,
    off_shift: dayCounts["off_shift"] ?? 0,
    unknown: cards.length,
    all: (dayCounts["all"] ?? 0) + shownCards.length,
  };
  const rows: readonly Waiting[] = [
    ...(tab === "unknown"
      ? []
      : (days.data?.rows ?? []).map((row) => ({ kind: "day", row }) as const)),
    ...(tab === "unknown" || tab === "all"
      ? (tab === "unknown" ? cards : shownCards).map(
          (card) => ({ kind: "card", card }) as const
        )
      : []),
  ];
  return (
    <>
      <ListPage
        title="Düzeltmeler"
        actions={
          tab === "unknown" ? undefined : (
            <DepartmentSelect value={department} onChange={setDepartment} />
          )
        }
        tabs={{
          items: TABS.map(({ id, label }) => ({
            id,
            label,
            count: isRead ? counts[id] : null,
          })),
          activeId: tab,
          onChange: (id) =>
            navigation.replace({ view: "issues", tab: id as IssuesTab }),
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Personel ya da kart no",
        }}
        footer={{
          count: (
            <ListCount
              list={{
                data: isRead ? { rows, total: counts[tab] } : null,
                ...(tab === "unknown" || days.more === undefined
                  ? {}
                  : { more: days.more }),
              }}
            />
          ),
          hint: "Adına tıklayıp düzeltin ya da olduğu gibi kabul edin.",
        }}
        isLoading={!isRead && days.error === null && unknown.error === null}
        error={days.error ?? unknown.error}
        onRetry={reload}
        isEmpty={rows.length === 0}
        isFiltered={search !== "" || (tab !== "unknown" && department !== null)}
        onClearFilter={() => {
          setSearch("");
          setDepartment(null);
        }}
        empty={{
          title: "Düzeltilecek kayıt yok.",
          description:
            "Tek okumalı günler, vardiya dışı okumalar ve tanınmayan kartlar burada görünür.",
        }}
        testId="issues"
      >
        <DataTable<Waiting>
          label="Düzeltmeler"
          rows={rows}
          getRowKey={(each) =>
            each.kind === "day"
              ? `${each.row.staff}-${each.row.day}`
              : each.card.code
          }
          onRowActivate={setOpen}
          columns={[
            {
              key: "name",
              label: "Personel ya da kart",
              isAlwaysVisible: true,
              readOnly: "page",
              render: (each) => (
                <RecordLink onOpen={() => setOpen(each)}>
                  {nameOf(each)}
                </RecordLink>
              ),
            },
            {
              key: "issue",
              label: "Sorun",
              readOnly: "computed",
              render: (each) => (
                <StatusBadge tone="warning">
                  {each.kind === "day"
                    ? each.row.open
                        .map((issue) => labelIn(ISSUES, issue))
                        .join(", ")
                    : each.card.why === ""
                      ? "Tanınmayan kart"
                      : each.card.why}
                </StatusBadge>
              ),
            },
            {
              key: "day",
              label: "Gün",
              readOnly: "log",
              render: (each) =>
                each.kind === "day"
                  ? dayText(each.row.day)
                  : formatDateTime(each.card.lastAt),
            },
            {
              key: "where",
              label: "Departman ya da okuyucu",
              readOnly: "log",
              render: (each) =>
                each.kind === "day"
                  ? (each.row.department ?? "–")
                  : each.card.readers,
            },
            {
              key: "punches",
              label: "Okumalar",
              readOnly: "log",
              render: (each) =>
                each.kind === "day"
                  ? `${clockText(each.row.firstIn)} / ${clockText(each.row.lastOut)}`
                  : `${String(each.card.count)} okuma`,
            },
            {
              key: "shift",
              label: "Vardiya",
              readOnly: "log",
              render: (each) =>
                each.kind === "day" ? (each.row.shift ?? "–") : "–",
            },
            {
              key: "phone",
              label: "Telefon",
              readOnly: "log",
              render: (each) =>
                each.kind === "day" ? phoneText(each.row.phone) : "–",
            },
          ]}
        />
      </ListPage>
      {open?.kind === "day" && (
        <DayDrawer
          staff={open.row.staff}
          day={open.row.day}
          onClose={() => setOpen(null)}
          onChanged={reload}
        />
      )}
      {open?.kind === "card" && (
        <AssignCardDialog
          code={open.card.code}
          why={open.card.why}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            reload();
          }}
        />
      )}
    </>
  );
};

export { IssuesPage };
