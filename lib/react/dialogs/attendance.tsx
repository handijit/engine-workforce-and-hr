import {
  dayOf,
  durationText,
  ISSUES,
  minuteOf,
  shiftDay,
  timeOf,
} from "@handijitcom/engine-workforce-and-hr";
import type { ReactElement } from "react";
import { useState } from "react";
import { WholeNumberInput } from "@handijitcom/app-kit/react";
import { Field, FormGridItem } from "@handijitcom/ui";

import type { DayRow } from "../answers";
import { MomentField, SegmentField, StaffField, TextField } from "../fields";
import { dayText, labelIn, useRun } from "../kit";
import type { Named } from "../kit";
import {
  ActionDialog,
  ReasonDialog,
  reasonProblem,
  useChanged,
} from "./action";

type Way = "in" | "out";
const WAYS = [
  { value: "in", label: "Giriş" },
  { value: "out", label: "Çıkış" },
] as const;

type DayDialogProps = {
  readonly row: DayRow;
  readonly onClose: () => void;
  readonly onDone: () => void;
};

/** What a day lacks: the way out of a day somebody came to, else the way in. */
const missingWay = ({ firstIn }: Pick<DayRow, "firstIn">): Way =>
  firstIn === null ? "in" : "out";

/** The day a forgotten reading most likely belongs to: a night's way out is the morning after. */
const likelyDay = ({ day, plannedEnd }: DayRow, way: Way): string =>
  way === "out" && plannedEnd !== null ? dayOf(minuteOf(plannedEnd)) : day;

/** Elle okuma: the reading a person forgot, with its reason. */
const ManualDialog = ({
  onClose,
  onDone,
  row,
}: DayDialogProps): ReactElement => {
  const { ask } = useRun();
  const [way, setWay] = useState<Way>(missingWay(row));
  const [day, setDay] = useState(likelyDay(row, missingWay(row)));
  const [time, setTime] = useState("");
  const [reason, setReason] = useState("");
  const planned = way === "in" ? row.plannedStart : row.plannedEnd;
  const isChanged = useChanged(way, day, time, reason);
  return (
    <ActionDialog
      title={way === "in" ? "Giriş ekle" : "Çıkış ekle"}
      description={`${row.name} · ${dayText(row.day)}`}
      submitLabel="Kaydet"
      isDirty={isChanged}
      fields={["day", "time", "way", "reason"]}
      onClose={onClose}
      check={() => ({
        day: day === "" ? "Günü seçin." : undefined,
        time: time === "" ? "Saati yazın." : undefined,
        reason: reasonProblem(reason),
      })}
      onSubmit={async () => {
        await ask(
          "punches.manual.add",
          { staff: row.staff, day, time, way, reason },
          { done: "Okuma eklendi." }
        );
        onDone();
      }}
      testId="manual-punch"
    >
      {(problem) => (
        <>
          <MomentField
            label="Saat"
            type="time"
            isRequired
            error={problem("time")}
            value={time}
            onChange={setTime}
            {...(planned === null
              ? {}
              : {
                  hint: `Vardiyanın ${way === "in" ? "başlangıcı" : "bitişi"} ${timeOf(minuteOf(planned))}.`,
                })}
          />
          <SegmentField<Way>
            label="Yön"
            options={WAYS}
            value={way}
            error={problem("way")}
            onChange={(next) => {
              setWay(next);
              setDay(likelyDay(row, next));
            }}
          />
          <MomentField
            label="Gün"
            isRequired
            error={problem("day")}
            min={row.day}
            max={shiftDay(row.day, 1)}
            value={day}
            onChange={setDay}
          />
          <TextField
            label="Neden"
            isRequired
            error={problem("reason")}
            value={reason}
            onChange={setReason}
          />
        </>
      )}
    </ActionDialog>
  );
};

/** Olduğu gibi kabul: the day stays as it was worked out, and says why. */
const AcceptDialog = ({
  onClose,
  onDone,
  row,
}: DayDialogProps): ReactElement => {
  const { ask } = useRun();
  return (
    <ReasonDialog
      title="Günü olduğu gibi kabul et"
      description={`${row.name} · ${dayText(row.day)} · ${row.open
        .map((issue) => labelIn(ISSUES, issue))
        .join(", ")}. Gün düzeltme listesinden çıkar; süresi değişmez.`}
      submitLabel="Kabul et"
      onClose={onClose}
      onSubmit={async (reason) => {
        await ask(
          "attendance.issues.accept",
          { staff: row.staff, day: row.day, issues: row.open, reason },
          { done: "Gün olduğu gibi kabul edildi.", onUndone: onDone }
        );
        onDone();
      }}
    />
  );
};

/** Okumayı geçersiz say: the reading stays, it no longer counts. */
const VoidDialog = ({
  onClose,
  onDone,
  punch,
}: {
  readonly punch: { readonly id: string; readonly time: string };
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { ask } = useRun();
  return (
    <ReasonDialog
      title="Okumayı geçersiz say"
      description={`Saat ${punch.time} okuması çalışma süresine katılmaz; kayıtta nedeniyle birlikte durur.`}
      submitLabel="Geçersiz say"
      onClose={onClose}
      onSubmit={async (reason) => {
        await ask(
          "punches.void",
          { id: punch.id, reason },
          { done: "Okuma geçersiz sayıldı." }
        );
        onDone();
      }}
    />
  );
};

/** Fazla çalışma: how much of what was worked out counts. */
const OvertimeDialog = ({
  onClose,
  onDone,
  row,
}: DayDialogProps): ReactElement => {
  const { ask } = useRun();
  const [minutes, setMinutes] = useState(
    String(row.approvedMin ?? row.overtimeMin)
  );
  const [note, setNote] = useState("");
  return (
    <ActionDialog
      title="Fazla çalışmayı onayla"
      description={`${row.name} · ${dayText(row.day)} · hesaplanan ${durationText(row.overtimeMin)}`}
      submitLabel="Onayla"
      fields={["minutes", "note"]}
      onClose={onClose}
      check={() => ({
        minutes: minutes === "" ? "Dakikayı yazın." : undefined,
      })}
      onSubmit={async () => {
        await ask(
          "attendance.overtime.approve",
          { staff: row.staff, day: row.day, minutes: Number(minutes), note },
          { done: "Fazla çalışma onaylandı.", onUndone: onDone }
        );
        onDone();
      }}
    >
      {(problem) => (
        <>
          <FormGridItem span={12}>
            <Field
              label="Puantaja geçecek süre"
              hint="Hiç geçmeyecekse 0 yazın."
              isRequired
              {...(problem("minutes") === undefined
                ? {}
                : { error: problem("minutes") as string })}
            >
              {(props) => (
                <WholeNumberInput
                  {...props}
                  unit="dakika"
                  value={minutes}
                  onChange={setMinutes}
                />
              )}
            </Field>
          </FormGridItem>
          <TextField
            label="Not"
            error={problem("note")}
            value={note}
            onChange={setNote}
          />
        </>
      )}
    </ActionDialog>
  );
};

/** Kartı personele bağla: the card is theirs from now on, and so are its readings. */
const AssignCardDialog = ({
  code,
  onClose,
  onDone,
}: {
  readonly code: string;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { ask } = useRun();
  const [person, setPerson] = useState<Named | null>(null);
  return (
    <ActionDialog
      title="Kartı personele bağla"
      description={`Kart no ${code}. Bekleyen okumaları seçtiğiniz personelin günlerine geçer.`}
      submitLabel="Bağla"
      isDirty={person !== null}
      fields={["staff"]}
      onClose={onClose}
      check={() => ({
        staff: person === null ? "Personeli seçin." : undefined,
      })}
      onSubmit={async () => {
        const { assigned } = await ask<{ assigned: number }>(
          "punches.unknown.assign",
          { code, staff: person?.id },
          { done: `Kart ${person?.name ?? ""} adına bağlandı.` }
        );
        onDone();
        return assigned;
      }}
    >
      {(problem) => (
        <StaffField
          isRequired
          error={problem("staff")}
          value={person}
          onChange={setPerson}
        />
      )}
    </ActionDialog>
  );
};

export {
  AcceptDialog,
  AssignCardDialog,
  ManualDialog,
  missingWay,
  OvertimeDialog,
  VoidDialog,
};
