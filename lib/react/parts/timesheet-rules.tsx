import { todayIso } from "@handijitcom/app-kit";
import { RulesPanel, WholeNumberInput } from "@handijitcom/app-kit/react";
import {
  useEngine,
  useFormSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import type { SettingsSectionState } from "@handijitcom/app-kit/program-react";
import {
  Alert,
  Checkbox,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useRun } from "../kit";
import { ValidFromField } from "./valid-from";

const RULES = {
  dedup: "punches.dedupMinutes",
  nightStart: "attendance.nightStart",
  nightEnd: "attendance.nightEnd",
  overtime: "attendance.overtimeNeedsApproval",
} as const;
const FIELDS = ["dedup", "nightStart", "nightEnd", "overtime"] as const;
type Answer = Readonly<
  Record<
    (typeof RULES)[keyof typeof RULES],
    { readonly value: unknown; readonly version: number | null }
  >
>;
type RulesForm = {
  readonly dedup: string;
  readonly nightStart: string;
  readonly nightEnd: string;
  readonly overtime: boolean;
};

const formOf = (answer: Answer): RulesForm => ({
  dedup: String(answer[RULES.dedup].value),
  nightStart: String(answer[RULES.nightStart].value),
  nightEnd: String(answer[RULES.nightEnd].value),
  overtime: answer[RULES.overtime].value === true,
});

/**
 * Puantaj › Kurallar: what makes a day of its readings; the tolerances are the shift's own. What
 * changed is saved together, from one day on.
 */
const useRuleSettings = (): SettingsSectionState => {
  const { call } = useEngine();
  const { ask } = useRun();
  const load = useLoad(
    () => call<Answer>("core.settings.get", { keys: Object.values(RULES) }),
    []
  );
  // What was typed over the answer read; a new answer starts over from itself.
  const [own, setOwn] = useState<{
    readonly answer: Answer;
    readonly form: RulesForm;
  } | null>(null);
  const [from, setFrom] = useState(todayIso());
  const { data } = load;
  const stored = data === null ? null : formOf(data);
  const form = own !== null && own.answer === data ? own.form : stored;
  const changed = FIELDS.filter((field) => form?.[field] !== stored?.[field]);
  const saving = useFormSave([...Object.values(RULES), "from"]);
  const save = async (): Promise<void> => {
    if (data === null || form === null) return;
    const isSaved = await saving.run(
      () =>
        ask(
          "core.rules.save",
          {
            from,
            rules: changed.map((field) => ({
              key: RULES[field],
              value: field === "dedup" ? Number(form.dedup) : form[field],
              ...(data[RULES[field]].version === null
                ? {}
                : { version: data[RULES[field]].version }),
            })),
          },
          { done: "Kaydedildi.", onUndone: load.reload }
        ),
      changed
        .filter((field) => form[field] === "")
        .map((field) => ({ field: RULES[field], message: "Boş bırakılmaz." }))
    );
    if (!isSaved) return;
    setFrom(todayIso());
    load.reload();
  };
  const change = (patch: Partial<RulesForm>): void => {
    if (data !== null && form !== null)
      setOwn({ answer: data, form: { ...form, ...patch } });
  };
  const time = (
    field: "nightStart" | "nightEnd",
    label: string,
    hint: string
  ): ReactElement => (
    <FormGridItem span={6}>
      <Field label={label} hint={hint} error={saving.fieldError(RULES[field])}>
        {(props) => (
          <DateField
            {...props}
            type="time"
            value={form?.[field] ?? ""}
            onChange={({ target }) => change({ [field]: target.value })}
          />
        )}
      </Field>
    </FormGridItem>
  );
  return {
    isDirty: changed.length > 0,
    isSaving: saving.isSaving,
    onSave: save,
    content: (
      <FormGrid>
        {saving.error !== null && (
          <FormGridItem span={12}>
            <Alert tone="danger">{saving.error}</Alert>
          </FormGridItem>
        )}
        {time(
          "nightStart",
          "Gece başlangıcı",
          "Gece çalışması toplamı bu saatten sayılır."
        )}
        {time("nightEnd", "Gece bitişi", "Ertesi sabahın saati.")}
        <FormGridItem span={6}>
          <Field
            label="Peş peşe okutma"
            hint="Aynı kart bu süre içinde yeniden okunursa tek okuma sayılır."
            error={saving.fieldError(RULES.dedup)}
          >
            {(props) => (
              <WholeNumberInput
                {...props}
                unit="dakika"
                value={form?.dedup ?? ""}
                onChange={(dedup) => change({ dedup })}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Checkbox
            label="Fazla çalışma ancak ben onaylayınca sayılsın"
            hint="Kapalıyken hesaplanan bütün fazla çalışma puantaja girer."
            checked={form?.overtime ?? false}
            onChange={({ target }) => change({ overtime: target.checked })}
          />
        </FormGridItem>
        {changed.length > 0 && (
          <ValidFromField
            value={from}
            error={saving.fieldError("from")}
            onChange={setFrom}
          />
        )}
      </FormGrid>
    ),
  };
};

const TimesheetRules = (): ReactElement => (
  <RulesPanel
    sections={[
      { id: "timesheet", label: "Puantaj kuralları", ...useRuleSettings() },
    ]}
  />
);

export { TimesheetRules };
