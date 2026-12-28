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
import {
  ChoiceField,
  MomentField,
  ReasonField,
  SegmentField,
  StaffField,
  TextField,
} from "../fields";
import { dayText, labelIn, useRun } from "../kit";
import type { Named } from "../kit";
import { ActionDialog, ReasonDialog, reasonProblem } from "./action";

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

/** Why a reading is written by hand, most of the time. */
const FORGOTTEN = [
  "Kartını unuttu",
  "Okuyucu bozuktu",
  "Dış görevdeydi",
] as const;
const LEFT_OUT = ["Yanlışlıkla okutuldu", "Kartı başkası okuttu"];
const AS_IT_IS = ["Saati bilinmiyor", "Süresi önemli değil"];

/**
 * What a day lacks: the way out of a day somebody came to, else the way in. Somebody first read
 * after the shift had ended was not read on the way in.
 */
const missingWay = ({
  firstIn,
  lastOut,
  plannedEnd,
}: Pick<DayRow, "firstIn" | "lastOut" | "plannedEnd">): Way =>
  firstIn === null ||
  (lastOut === null && plannedEnd !== null && firstIn > plannedEnd)
    ? "in"
    : "out";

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
  // The day follows the way only until it is chosen by hand.
  const [chosenDay, setDay] = useState<string | null>(null);
  const day = chosenDay ?? likelyDay(row, way);
  const [time, setTime] = useState("");
  const [reason, setReason] = useState<string>(FORGOTTEN[0]);
  const planned = way === "in" ? row.plannedStart : row.plannedEnd;
  return (
    <ActionDialog
      title={way === "in" ? "Giriş ekle" : "Çıkış ekle"}
      description={`${row.name} · ${dayText(row.day)}`}
      submitLabel="Kaydet"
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
            onChange={setWay}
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
          <ReasonField
            choices={FORGOTTEN}
            error={problem("reason")}
            value={reason}
            onChange={setReason}
          />
        </>
      )}
    </ActionDialog>
  );
};

/** The moment the reading a day lacks was due by its shift; null when that says nothing. */
const dueMoment = (row: DayRow): number | null => {
  const way = missingWay(row);
  const due = way === "in" ? row.plannedStart : row.plannedEnd;
  const read = row.firstIn ?? row.lastOut;
  if (due === null || read === null) return null;
  return (way === "in" ? due < read : due > read) ? minuteOf(due) : null;
};

/**
 * Olduğu gibi kabul: the day stays as it was worked out, and says why. A day with one reading has
 * no hours, so the hour its shift says is offered first.
 */
const AcceptDialog = ({
  onClose,
  onDone,
  row,
}: DayDialogProps): ReactElement => {
  const { ask } = useRun();
  const [reason, setReason] = useState("");
  const [choice, setChoice] = useState<"write" | "leave" | null>(null);
  const way = missingWay(row);
  const due = row.open.includes("single_punch") ? dueMoment(row) : null;
  const isWriting = due !== null && choice === "write";
  return (
    <ActionDialog
      title="Günü olduğu gibi kabul et"
      description={`${row.name} · ${dayText(row.day)} · ${row.open
        .map((issue) => labelIn(ISSUES, issue))
        .join(", ")}. Gün düzeltme listesinden çıkar.`}
      submitLabel={isWriting ? "Saati yaz" : "Kabul et"}
      fields={["reason"]}
      onClose={onClose}
      check={() => ({
        choice: due !== null && choice === null ? "Birini seçin." : undefined,
        reason: reasonProblem(reason),
      })}
      onSubmit={async () => {
        if (due !== null && choice === "write")
          await ask(
            "punches.manual.add",
            {
              staff: row.staff,
              day: dayOf(due),
              time: timeOf(due),
              way,
              reason,
            },
            { done: "Okuma eklendi." }
          );
        else
          await ask(
            "attendance.issues.accept",
            { staff: row.staff, day: row.day, issues: row.open, reason },
            { done: "Gün olduğu gibi kabul edildi.", onUndone: onDone }
          );
        onDone();
      }}
    >
      {(problem) => (
        <>
          {due !== null && (
            <ChoiceField<"write" | "leave">
              label={way === "in" ? "Eksik giriş" : "Eksik çıkış"}
              isRequired
              error={problem("choice")}
              options={[
                {
                  value: "write",
                  label: `${way === "in" ? "Giriş" : "Çıkış"} ${timeOf(due)} yazılsın`,
                },
                {
                  value: "leave",
                  label: "Saatsiz kalsın: gün sayılır, çalışma süresi yazılmaz",
                },
              ]}
              value={choice}
              onChange={(next) => {
                setChoice(next);
                setReason("");
              }}
            />
          )}
          <ReasonField
            choices={isWriting ? FORGOTTEN : AS_IT_IS}
            error={problem("reason")}
            value={reason}
            onChange={setReason}
          />
        </>
      )}
    </ActionDialog>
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
      choices={LEFT_OUT}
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
  why,
}: {
  readonly code: string;
  /** Why the card's holder has none of its readings; empty for a card nobody holds. */
  readonly why: string;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { ask } = useRun();
  const [person, setPerson] = useState<Named | null>(null);
  return (
    <ActionDialog
      title="Kartı personele bağla"
      description={`Kart no ${code}. ${why === "" ? "" : `${why}. `}Bekleyen okumaları seçtiğiniz personelin günlerine geçer.`}
      submitLabel="Bağla"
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
