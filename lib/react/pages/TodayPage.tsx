import { COMPANY_CHANNELS } from "@handijitcom/engine-kit";
import { formatDay } from "@handijitcom/app-kit";
import {
  ContentCard,
  HomePage,
  StartChecklist,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type { HomeTile } from "@handijitcom/app-kit/react";
import {
  loadTiles,
  useEngine,
  useLoad,
  useSeen,
} from "@handijitcom/app-kit/program-react";
import { Button, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";

import type { Today } from "../answers";
import { Badge, READER_STATES, useDesk } from "../kit";
import type { Page } from "../kit";
import type { DayTab, Route } from "../routes";

/** How many waiting lines Bugün draws; the most pressing stand first. */
const WAITING = 8;

const BADGES = {
  danger: { label: "Sorun", tone: "danger" },
  warning: { label: "Bekliyor", tone: "warning" },
  info: { label: "Yapılacak", tone: "info" },
} as const;

/** Where a waiting line opens. */
const routeOf = (group: string, record: string): Route => {
  switch (group) {
    case "issues":
      return { view: "issues" };
    case "unknown":
      return { view: "issues", tab: "unknown" };
    case "limit":
      return { view: "staff", id: record };
    case "period":
      return { view: "timesheet", period: record };
    case "holidays":
      return { view: "schedules", tab: "holidays", year: Number(record) };
    case "retention":
      return { view: "staff-list", tab: "privacy" };
    default:
      return { view: "settings", section: "devices" };
  }
};

/** Bugün: who came and who did not, and what waits for somebody. */
const TodayPage = (): ReactElement => {
  const { call } = useEngine();
  const desk = useDesk();
  const navigation = useNavigation<Route>();
  const checklistSeen = useSeen("checklist");
  const load = useLoad(
    () =>
      loadTiles({
        today: () => call<Today>("dashboard.today"),
        staff: () =>
          call<Page<unknown>>("staff.employee:list", {
            filters: { active: true },
            limit: 1,
          }),
        holidays: () =>
          call<Page<unknown>>("shifts.holiday:list", { limit: 1 }),
        company: () =>
          call<{ address: string | null; phone: string | null }>(
            COMPANY_CHANNELS.get
          ),
      }),
    []
  );
  const { data } = load;
  const readers = data?.today?.readers ?? [];
  const items = data?.today?.items ?? [];
  const hasFiles = readers.some(
    ({ kind, state }) => kind !== "screen" && state !== "unused"
  );
  const tile = (
    tab: DayTab,
    label: string,
    tone: NonNullable<HomeTile["tone"]>
  ): HomeTile => ({
    id: tab,
    label,
    tone,
    count: data?.today?.counts[tab] ?? 0,
    onOpen: () => navigation.navigate({ view: "attendance", tab }),
  });
  const checklist = [
    {
      id: "company",
      label: "Firma bilgilerinizi girin",
      hint: "Puantaj cetvelinde ve aydınlatma metninde adınız ve adresiniz yazar.",
      isDone: data?.company?.address != null,
      onSelect: () =>
        navigation.navigate({ view: "settings", section: "company" }),
    },
    {
      id: "reader",
      label: "Okuyucunuzu tanıtın",
      hint: "Kart ya da QR terminaliniz varsa ekleyin; yoksa giriş ekranı hazırdır.",
      isDone: hasFiles || readers.some(({ lastPassAt }) => lastPassAt !== null),
      onSelect: () =>
        navigation.navigate({ view: "settings", section: "devices" }),
    },
    {
      id: "staff",
      label: "Personelinizi ekleyin",
      hint: "Tek tek ya da Excel listesinden.",
      isDone: (data?.staff?.total ?? 0) > 0,
      onSelect: () => navigation.navigate({ view: "staff-list" }),
    },
    {
      id: "holidays",
      label: "Resmî tatilleri ekleyin",
      hint: "Yılın günleri hazır gelir; onaylamanız yeter.",
      isDone: (data?.holidays?.total ?? 0) > 0,
      onSelect: () =>
        navigation.navigate({ view: "schedules", tab: "holidays" }),
    },
  ];
  const isStarting =
    data !== null &&
    checklistSeen.isSeen === false &&
    checklist.some((item) => !item.isDone);
  return (
    <HomePage
      {...(data?.today == null ? {} : { subtitle: formatDay(data.today.day) })}
      primaryAction={
        hasFiles
          ? {
              label: "Okumaları al",
              onClick: () => navigation.navigate({ view: "punch-import" }),
            }
          : { label: "Giriş ekranını aç", onClick: desk.openEntryScreen }
      }
      tiles={[
        tile("came", "Gelen", "success"),
        tile("absent", "Gelmeyen", "danger"),
        tile("late", "Geç kalan", "danger"),
        tile("leave", "İzinli", "neutral"),
      ]}
      nextUp={items.slice(0, WAITING).map((item) => ({
        id: item.id,
        title: item.title,
        meta: item.text,
        status: BADGES[item.tone],
        onOpen: () => navigation.navigate(routeOf(item.group, item.record)),
      }))}
      nextUpTitle={
        items.length > WAITING
          ? `Bekleyenler (${String(items.length)}, ilk ${String(WAITING)})`
          : "Bekleyenler"
      }
      emptyNextUp={{
        text: "Bekleyen iş yok.",
        tip: "Düzeltilecek günler, tanınmayan kartlar ve onay bekleyen puantaj burada görünür.",
      }}
      aside={
        <ContentCard
          title="Okuyucular"
          actions={
            // Without files it is the page's main action already.
            hasFiles ? (
              <Button
                type="button"
                variant={UIVariant.SECONDARY}
                size={UISize.SMALL}
                onClick={desk.openEntryScreen}
              >
                Giriş ekranı (F9)
              </Button>
            ) : undefined
          }
        >
          <ul className="workforce-readers">
            {readers.map(({ id, name, state }) => (
              <li key={id}>
                <span>{name}</span>
                <Badge of={READER_STATES} value={state} />
              </li>
            ))}
          </ul>
        </ContentCard>
      }
      {...(isStarting
        ? {
            checklist: (
              <StartChecklist
                items={checklist}
                onDismiss={() => void checklistSeen.markSeen()}
              />
            ),
          }
        : {})}
      isLoading={load.isLoading && data === null}
      error={load.error}
      onRetry={load.reload}
      testId="today"
    />
  );
};

export { TodayPage };
