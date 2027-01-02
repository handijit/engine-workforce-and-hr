import {
  periodOf as daysOf,
  periodText as daysText,
  todayIso,
} from "@handijitcom/app-kit";
import type { Period, ReadOnlyNotice } from "@handijitcom/app-kit";
import {
  ContentCard,
  PeriodPicker,
  ReadOnlyProvider,
  RecordPage,
  TableCard,
  useNavigation,
  useReadOnly,
  useTabState,
  WriteButton,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  ListCount,
  ProgramRecordDialog,
  readAll,
  useEngine,
  useLoad,
  useMoreList,
} from "@handijitcom/app-kit/program-react";
import {
  CREDENTIAL_STATES,
  durationText,
  ENTITLEMENT_SOURCES,
  NOTICE_ENTITY,
  periodOf,
} from "@handijitcom/engine-workforce-and-hr";
import {
  Alert,
  Button,
  DataTable,
  DateField,
  Drawer,
  RecordLink,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type {
  Balance,
  CardRow,
  LeaveRow,
  Limit,
  PunchRow,
  StaffMonth,
  StaffRow,
} from "../answers";
import { AskFirst } from "../dialogs/action";
import { LeaveDialog } from "../dialogs/leave";
import { AssignDialog } from "../dialogs/schedules";
import {
  CardDialog,
  EmploymentDialog,
  NoticeDialog,
  ReplaceCardDialog,
} from "../dialogs/staff";
import {
  dayText,
  Fact,
  Facts,
  labelIn,
  minutesText,
  monthText,
  useRun,
} from "../kit";
import {
  DayDrawer,
  PUNCH_SOURCES,
  PUNCH_STATES,
  punchNote,
} from "../parts/day-drawer";
import { useEditableColumns } from "../parts/editable";
import { Files } from "../parts/files";
import { isHourlyDay, LeaveDrawer, leaveLength } from "../parts/leave-drawer";
import { MonthCalendar } from "../parts/month-calendar";
import type { Route, StaffPageTab } from "../routes";

const CARD_FIELDS = [
  "name",
  "code",
  "tckn",
  "birth_date",
  "department",
  "title",
  "phone",
] as const;
const TERM_FIELDS = [
  "hired_on",
  "weekly_hours",
  "leave_seniority_from",
  "night_consent",
  "note",
] as const;
const CARD_TONES = {
  active: "success",
  lost: "danger",
  passive: "neutral",
} as const;

type NoticeRow = {
  readonly id: string;
  readonly version: number;
  readonly given_on: string;
  readonly note: string | null;
};
type EntitlementRow = {
  readonly id: string;
  readonly version: number;
  readonly accrued_on: string;
  readonly days: number;
  readonly source: string;
  readonly note: string | null;
};

type Plain =
  | "print"
  | "edit"
  | "terms"
  | "card"
  | "leave"
  | "notice"
  | "schedule"
  | "leaving"
  | "returning"
  | "remove"
  | "right";
type Dialog =
  | { readonly kind: Plain }
  | { readonly kind: "replace" | "stop"; readonly card: CardRow }
  | { readonly kind: "notice-files"; readonly notice: NoticeRow };

/** What a limit says of a person, in a sentence. */
const limitText = ({ kind, limitMin, minutes, on }: Limit): string => {
  const worked = durationText(minutes);
  switch (kind) {
    case "week":
      return `${dayText(on)} haftasında ${worked} çalıştı; haftalık sınır ${durationText(limitMin)}.`;
    case "night":
      return `${dayText(on)} gecesi ${worked} çalıştı; gece sınırı 7,5 saat.`;
    case "overtime_over":
      return `Yıl içindeki fazla çalışması ${worked}; yıllık 270 saat sınırı aşıldı.`;
    case "overtime_near":
      return `Yıl içindeki fazla çalışması ${worked}; yıllık 270 saat sınırına yaklaştı.`;
  }
};

/** A person an import taken back before 2.1.3 removed, while their readings or leaves stand. */
const REMOVED: ReadOnlyNotice = {
  message: "Bu personel silinmiş; okumaları ve izinleri duruyor.",
  tooltip: "Bu personel silinmiş; kaydı yalnız okunur.",
};

/** Personel: the card, the month, the readings, the leaves, the cards and the privacy records. */
const StaffPage = ({
  id,
  period,
  tab = "summary",
}: {
  readonly id: string;
  readonly period?: string;
  readonly tab?: StaffPageTab;
}): ReactElement => {
  const { call, print, term } = useEngine();
  const { run } = useRun();
  const navigation = useNavigation<Route>();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [round, setRound] = useState(0);
  const load = useLoad(async () => {
    const [person, cards, balance, notices, limits] = await Promise.all([
      call<StaffRow>("staff.employee:get", id),
      readAll<CardRow>(call, "staff.credential:list", {
        filters: { staff: [id] },
      }),
      call<Balance | null>("leave.balance", { staff: id }),
      readAll<NoticeRow>(call, "consent.notice:list", {
        filters: { staff: [id] },
      }),
      call<readonly Limit[]>("attendance.limits", {
        day: todayIso(),
        staff: id,
      }),
    ]);
    return {
      person,
      cards,
      balance,
      notices,
      limits,
    };
  }, [id, round]);
  const { data } = load;
  const person = data?.person;
  const cards = data?.cards ?? [];
  const active = cards.filter(({ state }) => state === "active");
  const hasQr = active.some(({ kind }) => kind === "qr");
  const ask = (kind: Plain) => (): void => setDialog({ kind });
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    setRound((value) => value + 1);
  };
  const noticeColumns = useEditableColumns<NoticeRow>("consent.notice", {
    onChanged: changed,
  });
  const printQr = {
    label: "QR kartı yazdır",
    onClick: () => print({ output: "qr-card", record: id }),
  };
  const isRemoved = person !== undefined && person.deleted_at !== null;
  const readOnly = useReadOnly();
  return (
    <ReadOnlyProvider notice={isRemoved ? REMOVED : readOnly}>
      <RecordPage
        title={person?.name ?? term("staff")}
        {...(person === undefined
          ? {}
          : {
              status: person.active
                ? { label: "Çalışıyor", tone: "success" as const }
                : {
                    label: isRemoved ? "Silindi" : "Ayrıldı",
                    tone: "neutral" as const,
                  },
              meta: [
                `Sicil ${person.code}`,
                person.department_name,
                person.title,
              ]
                .filter(Boolean)
                .join(" · "),
            })}
        back={{
          label: term("staff.plural"),
          onClick: () => navigation.navigate({ view: "staff-list" }),
        }}
        {...(person === undefined
          ? {}
          : {
              nextStep: !person.active
                ? {
                    label: "Yeniden işe al",
                    isWrite: true,
                    onClick: ask("returning"),
                  }
                : active.length === 0
                  ? { label: "Kart ver", isWrite: true, onClick: ask("card") }
                  : hasQr
                    ? printQr
                    : {
                        label: "İzin yaz",
                        isWrite: true,
                        onClick: ask("leave"),
                      },
            })}
        secondaryActions={
          person?.active === true && data?.notices.length === 0
            ? [
                {
                  id: "notice",
                  label: "Aydınlatma ver",
                  isWrite: true,
                  onSelect: ask("notice"),
                },
              ]
            : []
        }
        actions={[
          {
            id: "edit",
            label: "Bilgileri düzenle",
            isWrite: true,
            onSelect: ask("edit"),
          },
          {
            id: "terms",
            label: "Çalışma koşullarını düzenle",
            isWrite: true,
            onSelect: ask("terms"),
          },
          {
            id: "schedule",
            label: "Çalışma düzeni ver",
            isWrite: true,
            onSelect: ask("schedule"),
          },
          {
            id: "leave",
            label: "İzin yaz",
            isWrite: true,
            onSelect: ask("leave"),
          },
          {
            id: "print",
            label: "Giriş çıkış dökümünü yazdır",
            onSelect: ask("print"),
          },
          ...(person?.active === true
            ? [
                {
                  id: "leaving",
                  label: "İşten çıkış",
                  isWrite: true,
                  onSelect: ask("leaving"),
                },
              ]
            : []),
          {
            id: "remove",
            label: "Sil",
            isDanger: true,
            isWrite: true,
            onSelect: ask("remove"),
          },
        ]}
        activeTabId={tab}
        onTabChange={(next) =>
          navigation.replace({
            view: "staff",
            id,
            tab: next as StaffPageTab,
            ...(period === undefined ? {} : { period }),
          })
        }
        isLoading={load.isLoading && data === null}
        error={load.error}
        onRetry={load.reload}
        testId="staff"
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content:
              data === null ? null : (
                <SummaryTab
                  person={data.person}
                  balance={data.balance}
                  limits={data.limits}
                />
              ),
          },
          {
            id: "calendar",
            label: "Aylık takvim",
            frame: "cards",
            content: <CalendarTab staff={id} round={round} opened={period} />,
          },
          {
            id: "punches",
            label: "Okumalar",
            frame: "cards",
            content: <PunchesTab staff={id} round={round} />,
          },
          {
            id: "leaves",
            label: "İzinler",
            frame: "cards",
            content: (
              <LeavesTab
                staff={id}
                round={round}
                balance={data?.balance ?? null}
                onAdd={ask("leave")}
                onAddRight={ask("right")}
                onChanged={changed}
              />
            ),
          },
          {
            id: "cards",
            label: "Kart ve QR",
            frame: "cards",
            content: (
              <TableCard
                title="Kart ve QR"
                toolbar={
                  <WriteButton
                    type="button"
                    variant={UIVariant.SECONDARY}
                    size={UISize.SMALL}
                    onClick={ask("card")}
                  >
                    Kart ver
                  </WriteButton>
                }
              >
                <DataTable<CardRow>
                  label="Kart ve QR"
                  rows={cards}
                  getRowKey={(card) => card.id}
                  emptyMessage="Henüz kartı ya da QR kodu yok."
                  columns={[
                    {
                      key: "kind",
                      label: "Tür",
                      readOnly: "final",
                      render: ({ kind }) => (kind === "qr" ? "QR" : "Kart"),
                    },
                    {
                      key: "code",
                      label: "No",
                      readOnly: "final",
                      render: ({ code }) => code,
                    },
                    {
                      key: "state",
                      label: "Durum",
                      readOnly: "computed",
                      render: ({ state }) => (
                        <StatusBadge tone={CARD_TONES[state]}>
                          {labelIn(CREDENTIAL_STATES, state)}
                        </StatusBadge>
                      ),
                    },
                    {
                      key: "given_on",
                      label: "Verildiği gün",
                      readOnly: "log",
                      render: (card) => dayText(card.given_on),
                    },
                    {
                      key: "actions",
                      srLabel: "İşlemler",
                      align: "end",
                      isPrintHidden: true,
                      render: (card) =>
                        card.state === "active" ? (
                          <div className="workforce-line">
                            {card.kind === "qr" && (
                              <WriteButton
                                type="button"
                                isWrite={false}
                                variant={UIVariant.GHOST}
                                size={UISize.XSMALL}
                                onClick={printQr.onClick}
                              >
                                Yazdır
                              </WriteButton>
                            )}
                            <WriteButton
                              type="button"
                              variant={UIVariant.GHOST}
                              size={UISize.XSMALL}
                              onClick={() =>
                                setDialog({ kind: "replace", card })
                              }
                            >
                              Yenile
                            </WriteButton>
                            <WriteButton
                              type="button"
                              variant={UIVariant.GHOST}
                              size={UISize.XSMALL}
                              onClick={() => setDialog({ kind: "stop", card })}
                            >
                              Pasif yap
                            </WriteButton>
                          </div>
                        ) : null,
                    },
                  ]}
                />
              </TableCard>
            ),
          },
          {
            id: "privacy",
            label: "KVKK",
            frame: "cards",
            content: (
              <TableCard
                title="Aydınlatma kayıtları"
                toolbar={
                  <WriteButton
                    type="button"
                    variant={UIVariant.SECONDARY}
                    size={UISize.SMALL}
                    onClick={ask("notice")}
                  >
                    Aydınlatma ver
                  </WriteButton>
                }
                footer="Mesai takibinde yalnız kart, QR ve elle kayıt kullanılır."
              >
                <DataTable<NoticeRow>
                  label="Aydınlatma kayıtları"
                  rows={data?.notices ?? []}
                  getRowKey={(notice) => notice.id}
                  emptyMessage="Aydınlatma metni henüz verilmedi."
                  onRowActivate={(notice) =>
                    setDialog({ kind: "notice-files", notice })
                  }
                  columns={noticeColumns([
                    {
                      key: "given_on",
                      label: "Verildiği gün",
                      render: (notice) => dayText(notice.given_on),
                    },
                    {
                      key: "note",
                      label: "Not",
                      render: ({ note }) => note ?? "–",
                    },
                    {
                      key: "actions",
                      srLabel: "İşlemler",
                      align: "end",
                      isPrintHidden: true,
                      render: (notice) => (
                        <Button
                          type="button"
                          variant={UIVariant.GHOST}
                          size={UISize.XSMALL}
                          onClick={(event) => {
                            event.stopPropagation();
                            setDialog({ kind: "notice-files", notice });
                          }}
                        >
                          Belgeler
                        </Button>
                      ),
                    },
                  ])}
                />
              </TableCard>
            ),
          },
        ]}
      />
      {person === undefined || dialog === null ? null : (
        <>
          {(dialog.kind === "edit" || dialog.kind === "terms") && (
            <ProgramRecordDialog
              record="employee"
              row={person}
              fields={dialog.kind === "edit" ? CARD_FIELDS : TERM_FIELDS}
              title={
                dialog.kind === "edit"
                  ? "Bilgileri düzenle"
                  : "Çalışma koşulları"
              }
              onClose={close}
              onSaved={changed}
            />
          )}
          {dialog.kind === "card" && (
            <CardDialog person={person} onClose={close} onDone={changed} />
          )}
          {dialog.kind === "replace" && (
            <ReplaceCardDialog
              person={person}
              card={dialog.card}
              onClose={close}
              onDone={changed}
            />
          )}
          {dialog.kind === "stop" && (
            <AskFirst
              title="Kart pasif yapılsın mı?"
              description={`${dialog.card.code} artık geçmez; eski okumaları durur.`}
              confirmLabel="Pasif yap"
              onClose={close}
              onConfirm={async () => {
                await run(
                  "staff.credential.stop",
                  { id: dialog.card.id },
                  { done: "Kart pasif yapıldı.", onUndone: changed }
                );
                changed();
              }}
            />
          )}
          {dialog.kind === "print" && (
            <PrintDaysDialog
              onClose={close}
              onPrint={async (params) => {
                close();
                await print({ output: "staff-month", record: id, params });
              }}
            />
          )}
          {dialog.kind === "leave" && (
            <LeaveDialog person={person} onClose={close} onDone={changed} />
          )}
          {dialog.kind === "schedule" && (
            <AssignDialog people={[person]} onClose={close} onDone={changed} />
          )}
          {dialog.kind === "notice" && (
            <NoticeDialog people={[person]} onClose={close} onDone={changed} />
          )}
          {(dialog.kind === "leaving" || dialog.kind === "returning") && (
            <EmploymentDialog
              person={person}
              isLeaving={dialog.kind === "leaving"}
              onClose={close}
              onDone={changed}
            />
          )}
          {dialog.kind === "right" && (
            <ProgramRecordDialog
              record="entitlement"
              fields={["accrued_on", "days", "source", "note"]}
              initial={{
                staff: id,
                accrued_on: todayIso(),
                source: "opening",
              }}
              title="İzin hakkı ekle"
              description="Programdan önceki kalan izni açılış bakiyesi olarak yazın."
              onClose={close}
              onSaved={changed}
            />
          )}
          {dialog.kind === "remove" && (
            <AskFirst
              title={`${person.name} silinsin mi?`}
              description="Yalnız yanlış açılan kayıt silinir. İşten ayrılan için İşten çıkış'ı kullanın."
              confirmLabel="Sil"
              onClose={close}
              onConfirm={async () => {
                await call("staff.employee:remove", {
                  id,
                  version: person.version,
                });
                navigation.replace({ view: "staff-list" });
              }}
            />
          )}
          {dialog.kind === "notice-files" && (
            <Drawer
              isOpen
              title="Aydınlatma kaydı"
              onClose={close}
              testId="notice-drawer"
            >
              <div className="workforce-stack">
                <Facts isOptional>
                  <Fact label="Verildiği gün">
                    {dayText(dialog.notice.given_on)}
                  </Fact>
                  <Fact label="Not">{dialog.notice.note}</Fact>
                </Facts>
                <Files type={NOTICE_ENTITY} id={dialog.notice.id} />
              </div>
            </Drawer>
          )}
        </>
      )}
    </ReadOnlyProvider>
  );
};

const SummaryTab = ({
  balance,
  limits,
  person,
}: {
  readonly person: StaffRow;
  readonly balance: Balance | null;
  readonly limits: readonly Limit[];
}): ReactElement => (
  <>
    {limits.length > 0 && (
      <Alert tone="warning" title="Çalışma süresi sınırları">
        {limits.map((limit) => (
          <div key={`${limit.kind}-${limit.on}`}>{limitText(limit)}</div>
        ))}
      </Alert>
    )}
    <ContentCard title="Çalışma">
      <Facts isOptional>
        <Fact label="Çalışma düzeni">{person.schedule_name ?? "Yok"}</Fact>
        <Fact label="Kart / QR">{person.method ?? "Yok"}</Fact>
        <Fact label="Haftalık çalışma">
          {`${String(person.weekly_hours)} saat`}
        </Fact>
        <Fact label="İşe giriş">{dayText(person.hired_on)}</Fact>
        <Fact label="Kıdem başlangıcı">
          {dayText(person.leave_seniority_from ?? person.hired_on)}
        </Fact>
        <Fact label="İşten çıkış">
          {person.left_on === null ? null : dayText(person.left_on)}
        </Fact>
      </Facts>
    </ContentCard>
    {balance !== null && (
      <ContentCard title="Yıllık izin">
        <BalanceFacts balance={balance} />
      </ContentCard>
    )}
    <ContentCard title="Kişi bilgileri">
      <Facts>
        <Fact label="T.C. kimlik no">{person.tckn}</Fact>
        <Fact label="Doğum tarihi">{dayText(person.birth_date)}</Fact>
        <Fact label="Telefon">{person.phone}</Fact>
        <Fact label="Not" isWide>
          {person.note}
        </Fact>
      </Facts>
    </ContentCard>
  </>
);

const BalanceFacts = ({
  balance: { left, next, right, used },
}: {
  readonly balance: Balance;
}): ReactElement => (
  <Facts>
    <Fact label="Hak edilen">{`${String(right)} gün`}</Fact>
    <Fact label="Kullanılan">{`${String(used)} gün`}</Fact>
    <Fact label="Kalan">{`${String(left)} gün`}</Fact>
    <Fact label="Sonraki hak">
      {`${dayText(next.accruedOn)}, ${String(next.days)} gün`}
    </Fact>
  </Facts>
);

/** Which days of the person are printed: this month, or whatever is chosen, every day too. */
const PrintDaysDialog = ({
  onClose,
  onPrint,
}: {
  readonly onClose: () => void;
  readonly onPrint: (days: Period) => Promise<void>;
}): ReactElement => {
  const [days, setDays] = useState<Period>(() => daysOf("month", todayIso()));
  return (
    <WriteFormDialog
      isOpen
      isWrite={false}
      title="Giriş çıkış dökümünü yazdır"
      submitLabel="Yazdır"
      onClose={onClose}
      onSubmit={() => onPrint(days)}
      testId="print-days"
    >
      <PeriodPicker value={days} onChange={setDays} />
    </WriteFormDialog>
  );
};

/** The month a tab shows. */
const MonthField = ({
  onChange,
  value,
}: {
  readonly value: string;
  readonly onChange: (period: string) => void;
}): ReactElement => (
  <DateField
    type="month"
    size="sm"
    aria-label="Ay"
    value={value}
    onChange={({ target }) => {
      if (target.value !== "") onChange(target.value);
    }}
  />
);

const CalendarTab = ({
  opened = periodOf(todayIso()),
  round,
  staff,
}: {
  readonly opened?: string | undefined;
  readonly staff: string;
  readonly round: number;
}): ReactElement => {
  const { call } = useEngine();
  const [period, setPeriod] = useTabState("month", opened);
  const [open, setOpen] = useState<string | null>(null);
  const load = useLoad(
    async () => ({
      ...(await call<StaffMonth>("attendance.month", { staff, period })),
      period,
    }),
    [staff, period, round]
  );
  const totals = load.data?.totals;
  return (
    <>
      <ContentCard
        title={monthText(period)}
        actions={<MonthField value={period} onChange={setPeriod} />}
      >
        {load.error !== null && <Alert tone="danger">{load.error}</Alert>}
        {load.data !== null && (
          <>
            {load.data.empty.length > 0 && (
              <p>Boş günde kayıt yok; okuma eklemek için güne basın.</p>
            )}
            <MonthCalendar
              period={load.data.period}
              month={load.data}
              onOpen={setOpen}
            />
          </>
        )}
      </ContentCard>
      {totals !== undefined && (
        <ContentCard title="Ayın toplamı">
          <Facts>
            <Fact label="Çalıştığı gün">{String(totals.workedDays)}</Fact>
            <Fact label="Çalışma">{minutesText(totals.workedMin)}</Fact>
            <Fact label="Fazla çalışma">{minutesText(totals.overtimeMin)}</Fact>
            <Fact label="Tatilde çalışma">
              {minutesText(totals.holidayWorkMin)}
            </Fact>
            <Fact label="Gece">{minutesText(totals.nightMin)}</Fact>
            <Fact label="Geç kalma">{minutesText(totals.lateMin)}</Fact>
            <Fact label="Devamsız gün">{String(totals.absent)}</Fact>
            <Fact label="İzinli gün">
              {String(
                Object.values(totals.leaves).reduce(
                  (sum, days) => sum + days,
                  0
                )
              )}
            </Fact>
          </Facts>
        </ContentCard>
      )}
      {open !== null && (
        <DayDrawer
          staff={staff}
          day={open}
          hasPersonLink={false}
          onClose={() => setOpen(null)}
          onChanged={load.reload}
        />
      )}
    </>
  );
};

const PunchesTab = ({
  round,
  staff,
}: {
  readonly staff: string;
  readonly round: number;
}): ReactElement => {
  const { call } = useEngine();
  const [days, setDays] = useState<Period>(() => daysOf("month", todayIso()));
  /** The day a reading was opened with. */
  const [open, setOpen] = useState<string | null>(null);
  const load = useLoad(
    () =>
      call<readonly PunchRow[]>("punches.list", {
        staff,
        ...days,
      }),
    [staff, days.from, days.to, round]
  );
  return (
    <>
      <TableCard
        title={`Okumalar · ${daysText(days)}`}
        toolbar={
          // The readings of a person are not paged: they are asked for between two days.
          <PeriodPicker value={days} onChange={setDays} hasEveryDay={false} />
        }
        footer={`${String(load.data?.length ?? 0)} okuma. Okuma eklemek ya da düzeltmek için Aylık takvim'de günü açın.`}
      >
        <DataTable<PunchRow>
          label="Okumalar"
          density="compact"
          rows={load.data ?? []}
          getRowKey={(punch) => punch.id}
          onRowActivate={(punch) => setOpen(punch.day)}
          isLoading={load.isLoading && load.data === null}
          error={load.error}
          emptyMessage="Bu günlerde okuma yok."
          columns={[
            {
              key: "day",
              label: "Gün",
              readOnly: "log",
              render: ({ day }) => dayText(day),
            },
            {
              key: "time",
              label: "Saat",
              readOnly: "log",
              render: ({ time }) => time,
            },
            {
              key: "way",
              label: "Yön",
              readOnly: "log",
              render: ({ way }) => (way === "in" ? "Giriş" : "Çıkış"),
            },
            {
              key: "reader",
              label: "Okuyucu",
              readOnly: "log",
              render: ({ reader, source }) =>
                source === "manual" ? PUNCH_SOURCES.manual : reader,
            },
            {
              key: "state",
              label: "Durum",
              readOnly: "computed",
              render: ({ state }) => (
                <StatusBadge tone={PUNCH_STATES[state].tone}>
                  {PUNCH_STATES[state].label}
                </StatusBadge>
              ),
            },
            { key: "note", label: "Neden", readOnly: "log", render: punchNote },
          ]}
        />
      </TableCard>
      {open !== null && (
        <DayDrawer
          staff={staff}
          day={open}
          hasPersonLink={false}
          onClose={() => setOpen(null)}
          onChanged={load.reload}
        />
      )}
    </>
  );
};

const LeavesTab = ({
  balance,
  onAdd,
  onAddRight,
  onChanged,
  round,
  staff,
}: {
  readonly staff: string;
  readonly round: number;
  readonly balance: Balance | null;
  readonly onAdd: () => void;
  readonly onAddRight: () => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const [open, setOpen] = useState<string | null>(null);
  const query = { filters: { staff: [staff] } };
  const leaves = useMoreList<LeaveRow>("leave.leave:list", query, [round]);
  const rights = useMoreList<EntitlementRow>("leave.entitlement:list", query, [
    round,
  ]);
  const changed = (): void => {
    leaves.reload();
    rights.reload();
    onChanged();
  };
  const leaveColumns = useEditableColumns<LeaveRow>("leave.leave", {
    onChanged: changed,
    isClosed: isHourlyDay,
  });
  const rightColumns = useEditableColumns<EntitlementRow>("leave.entitlement", {
    onChanged: changed,
    // The program writes the legal right; a row by hand corrects it.
    isClosed: ({ source }) => source === "legal",
  });
  return (
    <>
      {balance !== null && (
        <ContentCard title="Yıllık izin">
          <BalanceFacts balance={balance} />
        </ContentCard>
      )}
      <TableCard
        title="İzinler"
        toolbar={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            size={UISize.SMALL}
            onClick={onAdd}
          >
            İzin yaz
          </WriteButton>
        }
        footer={leaves.more !== undefined && <ListCount list={leaves} />}
      >
        <DataTable<LeaveRow>
          label="İzinler"
          rows={leaves.data?.rows ?? []}
          getRowKey={({ id }) => id}
          error={leaves.error}
          emptyMessage="Henüz izin yazılmadı."
          onRowActivate={({ id }) => setOpen(id)}
          columns={leaveColumns([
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
              render: (row) => (
                <RecordLink onOpen={() => setOpen(row.id)}>
                  {leaveLength(row)}
                </RecordLink>
              ),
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
            { key: "note", label: "Not", render: ({ note }) => note ?? "–" },
          ])}
        />
      </TableCard>
      <TableCard
        title="Yıllık izin hakları"
        toolbar={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            size={UISize.SMALL}
            onClick={onAddRight}
          >
            Hak ekle
          </WriteButton>
        }
        footer={
          <>
            Yasal hakkı program her yıl kendisi yazar; farkı elle bir satırla
            düzeltin.
            {rights.more !== undefined && <ListCount list={rights} />}
          </>
        }
      >
        <DataTable<EntitlementRow>
          label="Yıllık izin hakları"
          rows={rights.data?.rows ?? []}
          getRowKey={({ id }) => id}
          emptyMessage="Henüz izin hakkı yok."
          columns={rightColumns([
            {
              key: "accrued_on",
              label: "Hak günü",
              render: (row) => dayText(row.accrued_on),
            },
            {
              key: "days",
              label: "Gün",
              isNumeric: true,
              render: ({ days }) => String(days),
            },
            {
              key: "source",
              label: "Nasıl yazıldı",
              render: ({ source }) => labelIn(ENTITLEMENT_SOURCES, source),
            },
            { key: "note", label: "Not", render: ({ note }) => note ?? "–" },
          ])}
        />
      </TableCard>
      {open !== null && (
        <LeaveDrawer
          id={open}
          onClose={() => setOpen(null)}
          onChanged={changed}
        />
      )}
    </>
  );
};

export { StaffPage };
