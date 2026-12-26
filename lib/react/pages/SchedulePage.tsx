import { todayIso } from "@handijitcom/app-kit";
import {
  ContentCard,
  Page,
  useNavigation,
  LeaveQuestion,
  WholeNumberInput,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { shiftDay, weekStart } from "@handijitcom/engine-workforce-and-hr";
import {
  Alert,
  Button,
  Field,
  FormGrid,
  FormGridItem,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { ChoiceField, MomentField, optionsOf, TextField } from "../fields";
import { dayText, sayFailure, useNamed, useRun, WEEKDAYS } from "../kit";
import type { Named } from "../kit";
import { ValidFromField } from "../parts/valid-from";
import type { Route } from "../routes";

type Schedule = Named & {
  readonly version: number;
  readonly cycle_days: number;
  readonly anchor_on: string;
  readonly days: readonly { readonly shift: string | null }[];
};
type Form = {
  readonly name: string;
  readonly cycle: string;
  readonly anchor: string;
  readonly days: readonly string[];
};

const DAY_OFF = "off";
const MOST_DAYS = 56;

const formOf = (schedule: Schedule | null): Form => ({
  name: schedule?.name ?? "",
  cycle: String(schedule?.cycle_days ?? 7),
  anchor: schedule?.anchor_on ?? weekStart(todayIso()),
  days: schedule?.days.map(({ shift }) => shift ?? DAY_OFF) ?? [],
});

/** Düzen: how often it repeats, and the shift of each of its days. */
const SchedulePage = ({ id }: { readonly id: string | null }): ReactElement => {
  const { call } = useEngine();
  const load = useLoad(
    () =>
      id === null
        ? Promise.resolve(null)
        : call<Schedule>("shifts.schedule:get", id),
    [id]
  );
  if (id !== null && load.data === null)
    return (
      <Page title="Çalışma düzeni">
        {load.error !== null && <Alert tone="danger">{load.error}</Alert>}
      </Page>
    );
  return <ScheduleForm key={load.data?.version ?? 0} schedule={load.data} />;
};

const ScheduleForm = ({
  schedule,
}: {
  readonly schedule: Schedule | null;
}): ReactElement => {
  const { ask } = useRun();
  const navigation = useNavigation<Route>();
  const shifts = useNamed("shifts.shift-type", { active: true });
  const [saved] = useState(() => formOf(schedule));
  const [form, setForm] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setSaving] = useState(false);
  const isDirty = form !== saved;
  const [validFrom, setValidFrom] = useState(todayIso());
  // Another name alone changes no day.
  const isRedone =
    schedule !== null &&
    (["cycle", "anchor", "days"] as const).some(
      (key) => JSON.stringify(form[key]) !== JSON.stringify(saved[key])
    );
  const cycle = Math.min(MOST_DAYS, Math.max(0, Number(form.cycle)));
  const isWeekly = cycle === 7;
  const days = Array.from({ length: cycle }, (_, index) => form.days[index]);
  const list: Route = { view: "schedules", tab: "patterns" };
  const save = async (): Promise<void> => {
    const missing =
      form.name.trim() === ""
        ? "Düzenin adını yazın."
        : cycle === 0
          ? "Kaç günde bir tekrarladığını yazın."
          : days.some((day) => day === undefined)
            ? "Her gün için bir vardiya ya da tatil seçin."
            : validFrom === ""
              ? "Hangi günden geçerli olduğunu yazın."
              : null;
    setError(missing);
    if (missing !== null) return;
    setSaving(true);
    try {
      await ask(
        "shifts.schedule:save",
        {
          ...(schedule === null
            ? {}
            : { id: schedule.id, version: schedule.version }),
          name: form.name,
          cycle_days: cycle,
          anchor_on: form.anchor,
          ...(isRedone ? { valid_from: validFrom } : {}),
          days: days.map((shift) => ({
            shift: shift === DAY_OFF ? null : shift,
          })),
        },
        { done: "Çalışma düzeni kaydedildi." }
      );
      navigation.replace(list);
    } catch (failure) {
      setError(sayFailure(failure));
      setSaving(false);
    }
  };
  return (
    <Page
      title={schedule === null ? "Yeni düzen" : schedule.name}
      subtitle="Günler sırayla tekrar eder; vardiyası olmayan gün hafta tatilidir."
      layout="scroll"
      testId="schedule"
      footer={
        <div className="workforce-actions">
          <Button
            type="button"
            variant={UIVariant.SECONDARY}
            onClick={() => navigation.navigate(list)}
          >
            Vazgeç
          </Button>
          <WriteButton
            type="button"
            variant={UIVariant.PRIMARY}
            isLoading={isSaving}
            onClick={() => void save()}
          >
            Kaydet
          </WriteButton>
        </div>
      }
    >
      <div className="workforce-stack">
        <LeaveQuestion isDirty={isDirty && !isSaving} />
        {error !== null && <Alert tone="danger">{error}</Alert>}
        <ContentCard title="Düzen">
          <FormGrid>
            <TextField
              label="Ad"
              span={4}
              maxLength={60}
              isRequired
              value={form.name}
              onChange={(name) => setForm({ ...form, name })}
            />
            <FormGridItem span={4}>
              <Field
                label="Kaç günde bir tekrarlar"
                hint="Haftalık düzen 7 gündür; en çok 56 gün."
                isRequired
              >
                {(props) => (
                  <WholeNumberInput
                    {...props}
                    unit="gün"
                    value={form.cycle}
                    onChange={(next) => setForm({ ...form, cycle: next })}
                  />
                )}
              </Field>
            </FormGridItem>
            <MomentField
              label="İlk günün tarihi"
              span={4}
              isRequired
              hint={
                isWeekly
                  ? "Haftalık düzen pazartesi başlar."
                  : "Dönüşün 1. günü bu tarihtir."
              }
              value={form.anchor}
              onChange={(anchor) => setForm({ ...form, anchor })}
            />
            {isRedone && (
              <ValidFromField value={validFrom} onChange={setValidFrom} />
            )}
          </FormGrid>
        </ContentCard>
        <ContentCard title="Günler">
          <FormGrid>
            {days.map((day, index) => (
              <ChoiceField
                // The day's place in the cycle is what it is.
                key={String(index)}
                label={
                  isWeekly
                    ? (WEEKDAYS[index] as string)
                    : `${String(index + 1)}. gün (${dayText(shiftDay(form.anchor || todayIso(), index)).slice(0, 5)})`
                }
                span={3}
                options={[
                  ...optionsOf(shifts),
                  { value: DAY_OFF, label: "Tatil" },
                ]}
                value={day ?? null}
                onChange={(next) =>
                  setForm({
                    ...form,
                    days: days.map((each, place) =>
                      place === index ? next : (each as string)
                    ),
                  })
                }
              />
            ))}
          </FormGrid>
        </ContentCard>
      </div>
    </Page>
  );
};

export { SchedulePage };
