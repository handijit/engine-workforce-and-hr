import { formatDateTime } from "@handijitcom/app-kit";
import { ListPage, useNavigation } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { ISSUES } from "@handijitcom/engine-workforce-and-hr";
import { DataTable, StatusBadge } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { DayRow, UnknownCard } from "../answers";
import { AssignCardDialog } from "../dialogs/attendance";
import { DepartmentSelect } from "../fields";
import { clockText, dayText, labelIn } from "../kit";
import { DayDrawer } from "../parts/day-drawer";
import type { IssuesTab, Route } from "../routes";

const TABS = [
  { id: "single_punch", label: "Tek okuma" },
  { id: "off_shift", label: "Vardiya dışı" },
  { id: "unknown", label: "Tanınmayan kart" },
  { id: "all", label: "Tümü" },
] as const satisfies readonly {
  readonly id: IssuesTab;
  readonly label: string;
}[];

/** What waits: a day of somebody's, or a card nobody holds. */
type Waiting =
  | { readonly kind: "day"; readonly row: DayRow }
  | { readonly kind: "card"; readonly card: UnknownCard };

const MOST = 500;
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
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState<string | null>(null);
  const [open, setOpen] = useState<Waiting | null>(null);
  const load = useLoad(async () => {
    const [days, cards] = await Promise.all([
      call<{
        counts: Readonly<Record<string, number>>;
        rows: readonly DayRow[];
      }>("attendance.issues", {
        issue: tab === "single_punch" || tab === "off_shift" ? tab : null,
        department,
        limit: MOST,
      }),
      call<readonly UnknownCard[]>("punches.unknown.list"),
    ]);
    return { days, cards };
  }, [tab, department]);
  const { data } = load;
  const cards = data?.cards ?? [];
  // A card belongs to no department.
  const shownCards = department === null ? cards : [];
  const counts: Readonly<Record<IssuesTab, number>> = {
    single_punch: data?.days.counts["single_punch"] ?? 0,
    off_shift: data?.days.counts["off_shift"] ?? 0,
    unknown: cards.length,
    all: (data?.days.counts["all"] ?? 0) + shownCards.length,
  };
  const rows: readonly Waiting[] = [
    ...(tab === "unknown"
      ? []
      : (data?.days.rows ?? []).map((row) => ({ kind: "day", row }) as const)),
    ...(tab === "unknown" || tab === "all"
      ? (tab === "unknown" ? cards : shownCards).map(
          (card) => ({ kind: "card", card }) as const
        )
      : []),
  ].filter((each) => fold(nameOf(each)).includes(fold(search.trim())));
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
            count: data === null ? null : counts[id],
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
          count:
            counts[tab] > MOST
              ? `${String(counts[tab])} kayıt; ilk ${String(MOST)} gösteriliyor`
              : `${String(rows.length)} kayıt`,
          hint: "Satıra tıklayıp düzeltin ya da olduğu gibi kabul edin.",
        }}
        isLoading={load.isLoading && data === null}
        error={load.error}
        onRetry={load.reload}
        isEmpty={rows.length === 0}
        isFiltered={search !== "" || department !== null}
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
              render: nameOf,
            },
            {
              key: "day",
              label: "Gün",
              render: (each) =>
                each.kind === "day"
                  ? dayText(each.row.day)
                  : formatDateTime(each.card.lastAt),
            },
            {
              key: "where",
              label: "Departman ya da okuyucu",
              render: (each) =>
                each.kind === "day"
                  ? (each.row.department ?? "–")
                  : each.card.readers,
            },
            {
              key: "punches",
              label: "Okumalar",
              render: (each) =>
                each.kind === "day"
                  ? `${clockText(each.row.firstIn)} / ${clockText(each.row.lastOut)}`
                  : `${String(each.card.count)} okuma`,
            },
            {
              key: "issue",
              label: "Sorun",
              render: (each) => (
                <StatusBadge tone="warning">
                  {each.kind === "day"
                    ? each.row.open
                        .map((issue) => labelIn(ISSUES, issue))
                        .join(", ")
                    : "Tanınmayan kart"}
                </StatusBadge>
              ),
            },
          ]}
        />
      </ListPage>
      {open?.kind === "day" && (
        <DayDrawer
          staff={open.row.staff}
          day={open.row.day}
          onClose={() => setOpen(null)}
          onChanged={load.reload}
        />
      )}
      {open?.kind === "card" && (
        <AssignCardDialog
          code={open.card.code}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            load.reload();
          }}
        />
      )}
    </>
  );
};

export { IssuesPage };
