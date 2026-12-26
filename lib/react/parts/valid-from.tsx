import { todayIso } from "@handijitcom/app-kit";
import type { FieldRenderer } from "@handijitcom/app-kit/records";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import type { ProgramRecordDialogProps } from "@handijitcom/app-kit/program-react";
import { DateField, ScaledInput } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";

import { MomentField } from "../fields";
import { monthText } from "../kit";

const LABEL = "Şu günden geçerli";
const HINT = "Önceki günler değişmez.";
/** More months than these are counted, not named. */
const MOST_NAMED = 3;

/** What a change from a day on leaves alone: the days before it, and the approved months after it. */
const useValidFromHint = (from: string): string => {
  const { call } = useEngine();
  const isAsked = from !== "";
  const { data } = useLoad(
    () =>
      isAsked
        ? call<readonly string[]>("timesheet.closed", { from })
        : Promise.resolve([]),
    [from]
  );
  if (data === null || data.length === 0) return HINT;
  const months =
    data.length > MOST_NAMED
      ? `${String(data.length)} ay`
      : data.map(monthText).join(", ");
  return `${HINT} ${months} onaylı, değişmez.`;
};

/** The first day a change holds on, today unless said; asked only while something changed. */
const ValidFromField = ({
  error,
  onChange,
  value,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly error?: string | undefined;
}): ReactElement => (
  <MomentField
    label={LABEL}
    span={6}
    isRequired
    hint={useValidFromHint(value)}
    max={todayIso()}
    error={error}
    value={value}
    onChange={onChange}
  />
);

type WatchedProps = Parameters<FieldRenderer>[0] & {
  /** Told the value the field opened with and every one after it; undefined once it is closed. */
  readonly onValue: (name: string, value: unknown) => void;
};

/** A field of a record's dialog in its own control, its value told to the dialog's owner. */
const Watched = ({
  control,
  field,
  name,
  onChange,
  onValue,
  value,
}: WatchedProps): ReactElement => {
  useEffect(() => {
    onValue(name, value);
  }, [name, onValue, value]);
  useEffect(() => () => onValue(name, undefined), [name, onValue]);
  const common = { ...control, name, "data-testid": `field-${name}` };
  return field.kind === "integer" ? (
    <ScaledInput
      {...common}
      scaleDigits={0}
      min={field.min ?? 0}
      {...(field.max === undefined ? {} : { max: field.max })}
      value={value as number | null}
      onChange={onChange}
    />
  ) : (
    <DateField
      {...common}
      type={field.kind === "date" ? "date" : "time"}
      {...(field.kind === "date" ? { max: todayIso() } : {})}
      value={(value as string | null) ?? ""}
      onChange={({ target }) =>
        onChange(target.value === "" ? null : target.value)
      }
    />
  );
};

const VALID_FROM = "valid_from";

type Typed = { readonly first: unknown; readonly now: unknown };

/**
 * What a record's dialog asks: `fields`, and the day a change holds from once one of `rules` is no
 * longer what it was. A new record has no past and is not asked: its first rule opens empty.
 */
const useDatedFields = (
  fields: readonly string[],
  rules: readonly string[]
): Pick<ProgramRecordDialogProps, "fields" | "hints" | "renderField"> => {
  const [typed, setTyped] = useState<ReadonlyMap<string, Typed>>(new Map());
  const [renderField] = useState(() => {
    const onValue = (name: string, now: unknown): void => {
      setTyped((before) => {
        const after = new Map(before);
        if (now === undefined) after.delete(name);
        else {
          const held = before.get(name);
          after.set(name, {
            first: held === undefined ? now : held.first,
            now,
          });
        }
        return after;
      });
    };
    return Object.fromEntries(
      [...rules, VALID_FROM].map((name): [string, FieldRenderer] => [
        name,
        (props) => <Watched {...props} onValue={onValue} />,
      ])
    );
  });
  const isChanged = rules.some((name) => {
    const value = typed.get(name);
    return value !== undefined && value.first !== value.now;
  });
  const isKept = Boolean(typed.get(rules[0] as string)?.first);
  const from = typed.get(VALID_FROM)?.now;
  return {
    fields: isKept && isChanged ? [...fields, VALID_FROM] : fields,
    hints: {
      [VALID_FROM]: useValidFromHint(typeof from === "string" ? from : ""),
    },
    renderField,
  };
};

export { useDatedFields, ValidFromField };
