import { formatDay, todayIso } from "@handijitcom/app-kit";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { HOLIDAY_KINDS } from "@handijitcom/engine-workforce-and-hr";
import {
  Alert,
  Checkbox,
  DateRange,
  Field,
  FormGridItem,
} from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";

import {
  ChoiceField,
  MomentField,
  optionsOf,
  StaffField,
  TextField,
} from "../fields";
import { labelIn, useNamed, useRun } from "../kit";
import type { Named } from "../kit";
import { ActionDialog } from "./action";

type Shared = {
  readonly onClose: () => void;
  readonly onDone: () => void;
};

/** Düzene ata: a pattern for several people from a day on. */
const AssignDialog = ({
  onClose,
  onDone,
  people,
}: Shared & { readonly people: readonly Named[] }): ReactElement => {
  const { ask } = useRun();
  const schedules = useNamed("shifts.schedule");
  const [schedule, setSchedule] = useState<string | null>(null);
  const [startsOn, setStartsOn] = useState(todayIso());
  const [endsOn, setEndsOn] = useState("");
  return (
    <ActionDialog
      title="Çalışma düzeni ver"
      description={
        people.length === 1
          ? people[0]?.name
          : `${String(people.length)} personel`
      }
      submitLabel="Düzeni ver"
      fields={["schedule", "startsOn", "endsOn"]}
      onClose={onClose}
      check={() => ({
        schedule: schedule === null ? "Çalışma düzenini seçin." : undefined,
        startsOn: startsOn === "" ? "Başlangıcı seçin." : undefined,
      })}
      onSubmit={async () => {
        await ask(
          "shifts.assign",
          {
            staff: people.map(({ id }) => id),
            schedule,
            startsOn,
            endsOn: endsOn === "" ? null : endsOn,
          },
          { done: "Çalışma düzeni verildi.", onUndone: onDone }
        );
        onDone();
      }}
    >
      {(problem) => (
        <>
          <ChoiceField
            label="Çalışma düzeni"
            isRequired
            error={problem("schedule")}
            options={optionsOf(schedules)}
            value={schedule}
            onChange={setSchedule}
          />
          <MomentField
            label="Başlangıç"
            isRequired
            hint="Bu günden sonrası yeni düzene göre hesaplanır."
            error={problem("startsOn")}
            value={startsOn}
            onChange={setStartsOn}
          />
          <MomentField
            label="Bitiş"
            hint="Boşsa yeni bir düzen verilene kadar sürer."
            error={problem("endsOn")}
            min={startsOn}
            value={endsOn}
            onChange={setEndsOn}
          />
        </>
      )}
    </ActionDialog>
  );
};

const DAY_OFF = "off";

/** Tek gün değişikliği: a person's day, or a few days, apart from their pattern. */
const OverrideDialog = ({
  day = todayIso(),
  onClose,
  onDone,
  person: given = null,
}: Shared & {
  readonly person?: Named | null;
  readonly day?: string;
}): ReactElement => {
  const { ask } = useRun();
  const shifts = useNamed("shifts.shift-type", { active: true });
  const [person, setPerson] = useState<Named | null>(given);
  const [range, setRange] = useState({ start: day, end: day });
  const [shift, setShift] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  return (
    <ActionDialog
      title="Tek gün değişikliği"
      submitLabel="Kaydet"
      fields={["staff", "from", "to", "shiftType", "reason"]}
      onClose={onClose}
      check={() => ({
        staff: person === null ? "Personeli seçin." : undefined,
        to:
          range.start === "" || range.end === "" ? "Günleri seçin." : undefined,
        shiftType:
          shift === null
            ? "O günün vardiyasını ya da tatili seçin."
            : undefined,
      })}
      onSubmit={async () => {
        await ask(
          "shifts.override",
          {
            staff: [person?.id],
            from: range.start,
            to: range.end,
            shiftType: shift === DAY_OFF ? null : shift,
            reason,
          },
          { done: "Değişiklik kaydedildi.", onUndone: onDone }
        );
        onDone();
      }}
    >
      {(problem) => (
        <>
          <StaffField
            isRequired
            error={problem("staff")}
            value={person}
            onChange={setPerson}
          />
          <FormGridItem span={12}>
            <Field
              label="Günler"
              isRequired
              {...((problem("to") ?? problem("from")) === undefined
                ? {}
                : { error: (problem("to") ?? problem("from")) as string })}
            >
              {(props) => (
                <DateRange
                  {...props}
                  startLabel="İlk gün"
                  endLabel="Son gün"
                  value={range}
                  onChange={(next) =>
                    setRange(
                      next.start !== range.start && next.end < next.start
                        ? { start: next.start, end: next.start }
                        : next
                    )
                  }
                />
              )}
            </Field>
          </FormGridItem>
          <ChoiceField
            label="Vardiya"
            isRequired
            error={problem("shiftType")}
            options={[...optionsOf(shifts), { value: DAY_OFF, label: "Tatil" }]}
            value={shift}
            onChange={setShift}
          />
          <TextField
            label="Neden"
            error={problem("reason")}
            value={reason}
            onChange={setReason}
          />
        </>
      )}
    </ActionDialog>
  );
};

type Suggested = {
  readonly day: string;
  readonly name: string;
  readonly kind: string;
  readonly halfFrom: string | null;
  readonly isKept: boolean;
  readonly isClosed: boolean;
};

/** Adds every official day of a year that is not in the file yet, in one step. */
const useAddHolidays = (): ((
  year: number,
  onUndone: () => void
) => Promise<void>) => {
  const { call } = useEngine();
  const { ask } = useRun();
  return async (year, onUndone) => {
    const days = await call<readonly Suggested[]>("shifts.holidays.suggest", {
      year,
    });
    await ask(
      "shifts.holidays.accept",
      {
        year,
        days: days
          .filter(({ isClosed, isKept }) => !isKept && !isClosed)
          .map(({ day }) => day),
      },
      { done: `${String(year)} resmî tatilleri eklendi.`, onUndone }
    );
  };
};

/** Resmî tatilleri ekle: the year's official days, each ticked until the user says otherwise. */
const HolidaysDialog = ({
  onClose,
  onDone,
  other,
  year,
}: Shared & {
  readonly year: number;
  /** The way to the other year. */
  readonly other: ReactNode;
}): ReactElement => {
  const { call } = useEngine();
  const { ask } = useRun();
  const load = useLoad(
    () => call<readonly Suggested[]>("shifts.holidays.suggest", { year }),
    [year]
  );
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const open = (load.data ?? []).filter(
    ({ isClosed, isKept }) => !isKept && !isClosed
  );
  const days = open.map(({ day }) => day).filter((day) => !left.has(day));
  return (
    <ActionDialog
      title={`${String(year)} resmî tatilleri`}
      description="Eklenen günler herkes için tatildir; yarım günün saatini sonra değiştirebilirsiniz."
      submitLabel={`${String(days.length)} günü ekle`}
      footerNote={other}
      onClose={onClose}
      check={() => ({
        days: days.length === 0 ? "En az bir gün seçin." : undefined,
      })}
      onSubmit={async () => {
        await ask(
          "shifts.holidays.accept",
          { year, days },
          { done: "Resmî tatiller eklendi.", onUndone: onDone }
        );
        onDone();
      }}
    >
      {(problem) => (
        <FormGridItem span={12}>
          {load.error !== null && (
            <Alert tone="danger" variant="inline">
              {load.error}
            </Alert>
          )}
          {load.data !== null && open.length === 0 && (
            <Alert tone="info" variant="inline">
              Bu yılın resmî tatilleri zaten ekli; onaylı aylara gün eklenmez.
            </Alert>
          )}
          <div className="workforce-checks">
            {open.map(({ day, halfFrom, kind, name }) => (
              <Checkbox
                key={day}
                label={`${formatDay(day)} · ${name}`}
                {...(halfFrom === null
                  ? {}
                  : {
                      hint: `${labelIn(HOLIDAY_KINDS, kind)}, ${halfFrom} sonrası`,
                    })}
                checked={!left.has(day)}
                onChange={(event) => {
                  const next = new Set(left);
                  if (event.target.checked) next.delete(day);
                  else next.add(day);
                  setLeft(next);
                }}
              />
            ))}
          </div>
          {problem("days") === undefined ? null : (
            <Alert tone="danger" variant="inline">
              {problem("days")}
            </Alert>
          )}
        </FormGridItem>
      )}
    </ActionDialog>
  );
};

export { AssignDialog, HolidaysDialog, OverrideDialog, useAddHolidays };
