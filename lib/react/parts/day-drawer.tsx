import { useNavigation, WriteButton } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  dayOf,
  ISSUES,
  minuteOf,
  shiftDay,
  timeOf,
} from "@handijitcom/engine-workforce-and-hr";
import {
  Alert,
  Button,
  DataTable,
  Drawer,
  StatusBadge,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { DayRow, PunchRow, StaffDay } from "../answers";
import {
  AcceptDialog,
  ManualDialog,
  missingWay,
  OvertimeDialog,
  VoidDialog,
} from "../dialogs/attendance";
import { OverrideDialog } from "../dialogs/schedules";
import {
  clockText,
  DayBadge,
  dayText,
  Fact,
  Facts,
  labelIn,
  minutesText,
  useRun,
} from "../kit";
import type { Route } from "../routes";

const PUNCH_STATES = {
  counted: { label: "Sayıldı", tone: "success" },
  repeat: { label: "Tekrar", tone: "neutral" },
  void: { label: "Geçersiz", tone: "neutral" },
  denied: { label: "Kart geçersizdi", tone: "danger" },
} as const;
const PUNCH_SOURCES = {
  live: "Giriş ekranı",
  file: "Dosya",
  manual: "Elle",
} as const;

/** Why a reading is as it is: its own reason, or why it was taken out. */
const punchNote = ({ reason, voidReason }: PunchRow): string =>
  [reason, voidReason].filter(Boolean).join(" · ") || "–";

/** A planned shift's name and hours; "–" on a day without one. */
const shiftText = ({ plannedEnd, plannedStart, shift }: DayRow): string => {
  if (plannedStart === null || plannedEnd === null) return "–";
  const from = minuteOf(plannedStart);
  const to = minuteOf(plannedEnd);
  const next = dayOf(from) === dayOf(to) ? "" : " (ertesi gün)";
  return `${shift ?? ""} ${timeOf(from)}–${timeOf(to)}${next}`.trim();
};

type Dialog =
  | { readonly kind: "manual" | "accept" | "overtime" | "override" }
  | { readonly kind: "void"; readonly punch: PunchRow };

/** A person's one day at the right of the list: its readings, its shift, what was worked out. */
const DayDrawer = ({
  day,
  hasPersonLink = true,
  onChanged,
  onClose,
  staff,
}: {
  readonly staff: string;
  readonly day: string;
  /** Whether the way to the person's page is offered; not on that page itself. */
  readonly hasPersonLink?: boolean;
  readonly onChanged: () => void;
  readonly onClose: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const { run } = useRun();
  const navigation = useNavigation<Route>();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [round, setRound] = useState(0);
  const load = useLoad(async () => {
    const [detail, punches] = await Promise.all([
      call<StaffDay>("attendance.staff-day", { staff, day }),
      call<readonly PunchRow[]>("punches.list", {
        staff,
        from: shiftDay(day, -1),
        to: shiftDay(day, 1),
      }),
    ]);
    return {
      ...detail,
      readings: punches.filter(({ id }) => detail.punches.includes(id)),
    };
  }, [staff, day, round]);
  const { data } = load;
  const close = (): void => setDialog(null);
  const done = (): void => {
    close();
    setRound((value) => value + 1);
    onChanged();
  };
  const restore = async (id: string): Promise<void> => {
    await run(
      "punches.void.reverse",
      { id },
      { done: "Okuma yeniden sayılıyor." }
    );
    done();
  };
  const row = data?.row;
  const isOpen = data?.isClosed === false;
  return (
    <>
      <Drawer
        isOpen
        onClose={onClose}
        title={row === undefined ? dayText(day) : row.name}
        testId="day-drawer"
        footer={
          row === undefined ? null : (
            <div className="workforce-actions">
              {hasPersonLink && (
                <Button
                  type="button"
                  variant={UIVariant.GHOST}
                  onClick={() => {
                    // The list under it stays in its tab: come back to, it does not have the
                    // drawer over it.
                    onClose();
                    navigation.navigate({ view: "staff", id: staff });
                  }}
                >
                  Personeli aç
                </Button>
              )}
              {isOpen && row.open.length > 0 && (
                <WriteButton
                  type="button"
                  variant={UIVariant.SECONDARY}
                  onClick={() => setDialog({ kind: "accept" })}
                >
                  Olduğu gibi kabul et
                </WriteButton>
              )}
              {isOpen && (
                <WriteButton
                  type="button"
                  variant={UIVariant.PRIMARY}
                  onClick={() => setDialog({ kind: "manual" })}
                >
                  {missingWay(row) === "in" ? "Giriş ekle" : "Çıkış ekle"}
                </WriteButton>
              )}
            </div>
          )
        }
      >
        {load.error !== null && <Alert tone="danger">{load.error}</Alert>}
        {data === null || row === undefined ? null : (
          <div className="workforce-stack">
            <div className="workforce-line">
              <DayBadge state={row.state} />
              <span>{dayText(row.day)}</span>
              {row.open
                // A single reading is what the day's own state says.
                .filter((issue) => issue !== "single_punch")
                .map((issue) => (
                  <StatusBadge key={issue} tone="warning">
                    {labelIn(ISSUES, issue)}
                  </StatusBadge>
                ))}
            </div>
            {data.isClosed && (
              <Alert tone="info" variant="inline">
                Bu ayın puantajı onaylı; günleri değiştirmek için
                Puantaj&apos;dan kilidi açın.
              </Alert>
            )}
            {isOpen && row.open.includes("single_punch") && (
              <Alert tone="info" variant="inline">
                Günün tek okuması var; eksik saati ekleyin. Gece çalıştıysa
                günün vardiyasını gece vardiyası yapın: akşamki giriş ile
                sabahki çıkış aynı güne yazılır.
              </Alert>
            )}
            {row.note !== "" && (
              <Alert tone="info" variant="inline">
                {row.note}
              </Alert>
            )}
            <Facts>
              <Fact label="Vardiya" isWide>
                {shiftText(row)}
              </Fact>
              {data.holiday !== null && (
                <Fact label="Tatil" isWide>
                  {data.holiday}
                </Fact>
              )}
              {data.leaves.length > 0 && (
                <Fact label="İzin" isWide>
                  {data.leaves.map(({ name }) => name).join(", ")}
                </Fact>
              )}
              <Fact label="İlk giriş">{clockText(row.firstIn)}</Fact>
              <Fact label="Son çıkış">{clockText(row.lastOut)}</Fact>
              <Fact label="Çalıştı">{minutesText(row.workedMin)}</Fact>
              <Fact label="Geç">{minutesText(row.lateMin)}</Fact>
              <Fact label="Erken">{minutesText(row.earlyMin)}</Fact>
              <Fact label="Gece">{minutesText(row.nightMin)}</Fact>
              {row.overtimeMin > 0 && (
                <Fact label="Fazla çalışma" isWide>
                  {`${minutesText(row.overtimeMin)}; puantaja geçen ${minutesText(row.countedOvertimeMin)}`}
                </Fact>
              )}
            </Facts>
            {isOpen && (
              <div className="workforce-line">
                {row.overtimeMin > 0 && (
                  <WriteButton
                    type="button"
                    variant={UIVariant.SECONDARY}
                    size={UISize.SMALL}
                    onClick={() => setDialog({ kind: "overtime" })}
                  >
                    Fazla çalışmayı onayla
                  </WriteButton>
                )}
                <WriteButton
                  type="button"
                  variant={UIVariant.SECONDARY}
                  size={UISize.SMALL}
                  onClick={() => setDialog({ kind: "override" })}
                >
                  Günün vardiyasını değiştir
                </WriteButton>
              </div>
            )}
            <DataTable<PunchRow>
              label="Okumalar"
              density="compact"
              rows={data.readings}
              getRowKey={({ id }) => id}
              emptyMessage="Bu günün okuması yok."
              columns={[
                {
                  key: "time",
                  label: "Saat",
                  readOnly: "log",
                  render: (punch) =>
                    `${punch.time} ${punch.way === "in" ? "Giriş" : "Çıkış"}`,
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
                  readOnly: "log",
                  render: ({ state }) => (
                    <StatusBadge tone={PUNCH_STATES[state].tone}>
                      {PUNCH_STATES[state].label}
                    </StatusBadge>
                  ),
                },
                ...(isOpen
                  ? [
                      {
                        key: "actions",
                        srLabel: "İşlemler",
                        align: "end" as const,
                        render: (punch: PunchRow) =>
                          punch.state === "void" ? (
                            data.readings.some(
                              ({ state, time }) =>
                                state !== "void" && time === punch.time
                            ) ? null : (
                              <WriteButton
                                type="button"
                                variant={UIVariant.GHOST}
                                size={UISize.XSMALL}
                                onClick={() => restore(punch.id)}
                              >
                                Geri al
                              </WriteButton>
                            )
                          ) : (
                            <WriteButton
                              type="button"
                              variant={UIVariant.GHOST}
                              size={UISize.XSMALL}
                              onClick={() => setDialog({ kind: "void", punch })}
                            >
                              Geçersiz say
                            </WriteButton>
                          ),
                      },
                    ]
                  : []),
              ]}
            />
          </div>
        )}
      </Drawer>
      {row === undefined || dialog === null ? null : (
        <>
          {dialog.kind === "manual" && (
            <ManualDialog row={row} onClose={close} onDone={done} />
          )}
          {dialog.kind === "accept" && (
            <AcceptDialog row={row} onClose={close} onDone={done} />
          )}
          {dialog.kind === "overtime" && (
            <OvertimeDialog row={row} onClose={close} onDone={done} />
          )}
          {dialog.kind === "override" && (
            <OverrideDialog
              person={{ id: row.staff, name: row.name }}
              day={row.day}
              onClose={close}
              onDone={done}
            />
          )}
          {dialog.kind === "void" && (
            <VoidDialog punch={dialog.punch} onClose={close} onDone={done} />
          )}
        </>
      )}
    </>
  );
};

export { DayDrawer, PUNCH_SOURCES, PUNCH_STATES, punchNote };
