import { todayIso } from "@handijitcom/app-kit";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { LEAVE_UNITS } from "@handijitcom/engine-workforce-and-hr";
import { Alert } from "@handijitcom/ui";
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
import { LIST_LIMIT, useRun } from "../kit";
import type { Named, Page } from "../kit";
import { ActionDialog } from "./action";

type LeaveType = Named & { readonly annual: boolean };
type Count = {
  readonly days: number;
  readonly overlap: string | null;
  readonly left: number | null;
  readonly after: number | null;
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
  const [unit, setUnit] = useState<"day" | "hour">(leave?.unit ?? "day");
  const [fromTime, setFromTime] = useState(leave?.from_time ?? "");
  const [toTime, setToTime] = useState(leave?.to_time ?? "");
  const [note, setNote] = useState(leave?.note ?? "");
  const [isTouched, setTouched] = useState(false);
  const touch =
    <Value,>(set: (value: Value) => void) =>
    (value: Value): void => {
      setTouched(true);
      set(value);
    };
  const types = useLoad(
    () =>
      call<Page<LeaveType>>("leave.type:list", {
        filters: { active: true },
        limit: LIST_LIMIT,
      }),
    []
  );
  const rows = types.data?.rows ?? [];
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
  return (
    <ActionDialog
      title={leave === null ? "İzin yaz" : "İzni değiştir"}
      submitLabel="Kaydet"
      isDirty={isTouched}
      fields={FIELDS}
      onClose={onClose}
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
            onChange={touch(setPerson)}
          />
          <ChoiceField
            label="İzin türü"
            span={6}
            isRequired
            error={problem("type")}
            options={optionsOf(rows)}
            value={type}
            onChange={touch(setType)}
          />
          <SegmentField<"day" | "hour">
            label="Süre"
            options={LEAVE_UNITS}
            value={unit}
            onChange={touch(setUnit)}
          />
          <MomentField
            label={isHour ? "Gün" : "Başlangıç"}
            span={isHour ? 12 : 6}
            isRequired
            error={problem("starts_on") ?? count.data?.overlap ?? undefined}
            value={from}
            onChange={(next) => {
              touch(setFrom)(next);
              if (to < next) setTo(next);
            }}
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
                onChange={touch(setFromTime)}
              />
              <MomentField
                label="Saat sonu"
                type="time"
                span={6}
                isRequired
                error={problem("to_time")}
                value={toTime}
                onChange={touch(setToTime)}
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
              onChange={touch(setTo)}
            />
          )}
          <TextField
            label="Not"
            maxLength={500}
            error={problem("note")}
            value={note}
            onChange={touch(setNote)}
          />
          {(count.data?.after ?? 0) < 0 && (
            <Alert tone="warning" variant="inline">
              Yıllık izin bakiyesi eksiye düşer.
            </Alert>
          )}
        </>
      )}
    </ActionDialog>
  );
};

export { LeaveDialog };
