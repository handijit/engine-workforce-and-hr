import { RulesPanel, WholeNumberInput } from "@handijitcom/app-kit/react";
import { useSettingsForm } from "@handijitcom/app-kit/program-react";
import type { SettingsSectionState } from "@handijitcom/app-kit/program-react";
import {
  Checkbox,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
} from "@handijitcom/ui";
import type { ReactElement } from "react";

const RULES = {
  dedup: "punches.dedupMinutes",
  nightStart: "attendance.nightStart",
  nightEnd: "attendance.nightEnd",
  overtime: "attendance.overtimeNeedsApproval",
} as const;
type RulesForm = {
  readonly dedup: string;
  readonly nightStart: string;
  readonly nightEnd: string;
  readonly overtime: boolean;
};

/** Puantaj › Kurallar: what makes a day of its readings; the tolerances are the shift's own. */
const useRuleSettings = (): SettingsSectionState => {
  const settings = useSettingsForm<RulesForm>({
    keys: Object.values(RULES),
    read: (values) => ({
      dedup: String(values[RULES.dedup]),
      nightStart: String(values[RULES.nightStart]),
      nightEnd: String(values[RULES.nightEnd]),
      overtime: values[RULES.overtime] === true,
    }),
    write: (form) => ({
      [RULES.dedup]: Number(form.dedup),
      [RULES.nightStart]: form.nightStart,
      [RULES.nightEnd]: form.nightEnd,
      [RULES.overtime]: form.overtime,
    }),
    check: (form) =>
      Object.fromEntries(
        (["dedup", "nightStart", "nightEnd"] as const)
          .filter((field) => form[field] === "")
          .map((field) => [RULES[field], "Boş bırakılmaz."])
      ),
  });
  const { errors, form } = settings;
  const change = (patch: Partial<RulesForm>): void => {
    if (form !== null) settings.setForm({ ...form, ...patch });
  };
  const time = (
    field: "nightStart" | "nightEnd",
    label: string,
    hint: string
  ): ReactElement => (
    <FormGridItem span={6}>
      <Field label={label} hint={hint} error={errors[RULES[field]]}>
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
    isDirty: settings.isDirty,
    isSaving: settings.isSaving,
    onSave: settings.save,
    content: (
      <FormGrid>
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
            error={errors[RULES.dedup]}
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
