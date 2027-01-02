import { todayIso } from "@handijitcom/app-kit";
import {
  readAll,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { LEAVE_UNITS } from "@handijitcom/engine-workforce-and-hr";
import { useDayRange, WriteButton } from "@handijitcom/app-kit/react";
import { Alert, FormGridItem, UISize, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { LeaveRow } from "../answers";
import {
  ChoiceField,
  MomentField,
  optionsOf,
  SegmentField,
  StaffField,
  TextField,
} from "../fields";
import { act, useRun } from "../kit";
import type { Named } from "../kit";
import { ActionDialog } from "./action";
import { useAddHolidays } from "./schedules";

type LeaveType = Named & { readonly annual: boolean };
type Count = {
  readonly days: number;
  readonly overlap: string | null;
  readonly left: number | null;
  readonly after: number | null;
  readonly holidaysMissing: readonly number[];
};
const FIELDS = [
  "staff",
  "type",
  "starts_on",
  "ends_on",
  "unit",
  "from_time",
  "to_time",
  "note",
] as const;

/** What the leave takes, said while it is written. */
const countSentence = (
  { after, days, left }: Count,
  isHour: boolean
): string => {
  const length = isHour ? "Saatlik izin" : `${String(days)} iş günü`;
  return left === null || after === null
    ? `${length}.`
    : `${length}. Kalan yıllık izin ${String(left)} gün, bu izinden sonra ${String(after)} gün.`;
};

/** İzin yaz: who, which leave and when; the days it takes and what is left stand in sight. */
const LeaveDialog = ({
  leave = null,
  onClose,
  onDone,
  person: given = null,
}: {
  /** The leave to change; none writes a new one. */
  readonly leave?: LeaveRow | null;
  readonly person?: Named | null;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const { ask } = useRun();
  const [person, setPerson] = useState<Named | null>(
    leave === null ? given : { id: leave.staff, name: leave.staff_name }
  );
  const [chosen, setType] = useState<string | null>(leave?.type ?? null);
  const [from, setFrom] = useState(leave?.starts_on ?? todayIso());
  const [to, setTo] = useState(leave?.ends_on ?? todayIso());
  const days = useDayRange({ start: from, end: to }, ({ start, end }) => {
    setFrom(start);
    setTo(end);
  });
  const [unit, setUnit] = useState<"day" | "hour">(leave?.unit ?? "day");
  const [fromTime, setFromTime] = useState(leave?.from_time ?? "");
  const [toTime, setToTime] = useState(leave?.to_time ?? "");
  const [note, setNote] = useState(leave?.note ?? "");
  const addHolidays = useAddHolidays();
  // The lists behind count their days again once holidays were added.
  const [hasAdded, setAdded] = useState(false);
  const types = useLoad(
    () =>
      readAll<LeaveType>(call, "leave.type:list", {
        filters: { active: true },
      }),
    []
  );
  const rows = types.data ?? [];
  // Yearly leave is what is written most.
  const type = chosen ?? rows.find(({ annual }) => annual)?.id ?? null;
  const isHour = unit === "hour";
  const lastDay = isHour ? from : to;
  const isReady =
    person !== null &&
    from !== "" &&
    lastDay !== "" &&
    from <= lastDay &&
    (!isHour || (fromTime !== "" && toTime !== ""));
  const count = useLoad(
    () =>
      isReady
        ? call<Count>("leave.count", {
            staff: person.id,
            type,
            from,
            to: lastDay,
            unit,
            fromTime: isHour ? fromTime : null,
            toTime: isHour ? toTime : null,
            ...(leave === null ? {} : { except: leave.id }),
          })
        : Promise.resolve(null),
    [person?.id, type, from, lastDay, unit, fromTime, toTime]
  );
  const missing = count.data?.holidaysMissing ?? [];
  return (
    <ActionDialog
      title={leave === null ? "İzin yaz" : "İzni değiştir"}
      submitLabel="Kaydet"
      fields={FIELDS}
      onClose={hasAdded ? onDone : onClose}
      check={() => ({
        staff: person === null ? "Personeli seçin." : undefined,
        type: type === null ? "İzin türünü seçin." : undefined,
        starts_on: from === "" ? "Başlangıcı seçin." : undefined,
        ends_on: lastDay === "" ? "Bitişi seçin." : undefined,
        to_time:
          isHour && (fromTime === "" || toTime === "")
            ? "İznin saatlerini yazın."
            : undefined,
      })}
      onSubmit={async () => {
        await ask(
          "leave.leave:save",
          {
            ...(leave === null ? {} : { id: leave.id, version: leave.version }),
            staff: person?.id,
            type,
            starts_on: from,
            ends_on: lastDay,
            unit,
            from_time: isHour ? fromTime : null,
            to_time: isHour ? toTime : null,
            note: note === "" ? null : note,
          },
          { done: "İzin kaydedildi." }
        );
        onDone();
      }}
      footerNote={
        count.data === null ? null : countSentence(count.data, isHour)
      }
      testId="leave-dialog"
    >
      {(problem) => (
        <>
          <StaffField
            span={6}
            isRequired
            error={problem("staff")}
            value={person}
            onChange={setPerson}
          />
          <ChoiceField
            label="İzin türü"
            span={6}
            isRequired
            error={problem("type")}
            options={optionsOf(rows)}
            value={type}
            onChange={setType}
          />
          <SegmentField<"day" | "hour">
            label="Süre"
            options={LEAVE_UNITS}
            value={unit}
            onChange={setUnit}
          />
          <MomentField
            label={isHour ? "Gün" : "Başlangıç"}
            span={isHour ? 12 : 6}
            isRequired
            error={problem("starts_on") ?? count.data?.overlap ?? undefined}
            value={from}
            onChange={days.setStart}
          />
          {isHour ? (
            <>
              <MomentField
                label="Saat başı"
                type="time"
                span={6}
                isRequired
                error={problem("from_time")}
                value={fromTime}
                onChange={setFromTime}
              />
              <MomentField
                label="Saat sonu"
                type="time"
                span={6}
                isRequired
                error={problem("to_time")}
                value={toTime}
                onChange={setToTime}
              />
            </>
          ) : (
            <MomentField
              label="Bitiş"
              span={6}
              isRequired
              error={problem("ends_on")}
              min={from}
              value={to}
              onChange={days.setEnd}
            />
          )}
          <TextField
            label="Not"
            maxLength={500}
            error={problem("note")}
            value={note}
            onChange={setNote}
          />
          {missing.length > 0 && (
            <FormGridItem span={12}>
              <Alert
                tone="warning"
                variant="inline"
                action={
                  <WriteButton
                    type="button"
                    variant={UIVariant.SECONDARY}
                    size={UISize.XSMALL}
                    onClick={() =>
                      act(async () => {
                        for (const year of missing)
                          await addHolidays(year, count.reload);
                        setAdded(true);
                        count.reload();
                      })
                    }
                  >
                    Tatilleri ekle
                  </WriteButton>
                }
              >
                {`${missing.join(" ve ")} resmî tatilleri eklenmedi; tatil günleri de izin sayılır.`}
              </Alert>
            </FormGridItem>
          )}
          {(count.data?.after ?? 0) < 0 && (
            <FormGridItem span={12}>
              <Alert tone="warning" variant="inline">
                Yıllık izin bakiyesi eksiye düşer.
              </Alert>
            </FormGridItem>
          )}
        </>
      )}
    </ActionDialog>
  );
};

export { LeaveDialog };
