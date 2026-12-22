import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  Combobox,
  DateField,
  Field,
  FormGridItem,
  Input,
  SegmentedControl,
  Select,
} from "@handijitcom/ui";
import type { FormGridSpan } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useNamed } from "./kit";
import type { Named, Page } from "./kit";

type Shared = {
  readonly label: string;
  readonly error?: string | undefined;
  readonly hint?: string;
  readonly isRequired?: boolean;
  readonly span?: FormGridSpan;
};
type Valued<Value> = Shared & {
  readonly value: Value;
  readonly onChange: (value: Value) => void;
};

const fieldOf = ({ error, hint, isRequired = false, label }: Shared) => ({
  label,
  isRequired,
  ...(error === undefined ? {} : { error }),
  ...(hint === undefined ? {} : { hint }),
});

const TextField = ({
  maxLength = 300,
  onChange,
  span = 12,
  value,
  ...shared
}: Valued<string> & { readonly maxLength?: number }): ReactElement => (
  <FormGridItem span={span}>
    <Field {...fieldOf(shared)}>
      {(props) => (
        <Input
          {...props}
          maxLength={maxLength}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  </FormGridItem>
);

/** A day or a time of the clock; empty is "". */
const MomentField = ({
  max,
  min,
  onChange,
  span = 12,
  type = "date",
  value,
  ...shared
}: Valued<string> & {
  readonly type?: "date" | "time" | "month";
  readonly min?: string;
  readonly max?: string;
}): ReactElement => (
  <FormGridItem span={span}>
    <Field {...fieldOf(shared)}>
      {(props) => (
        <DateField
          {...props}
          type={type}
          value={value}
          {...(min === undefined ? {} : { min })}
          {...(max === undefined ? {} : { max })}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  </FormGridItem>
);

type ChoiceFieldProps<Value extends string> = Shared & {
  readonly value: Value | null;
  readonly onChange: (value: Value) => void;
  readonly options: readonly {
    readonly value: Value;
    readonly label: string;
  }[];
  readonly placeholder?: string;
};

const ChoiceField = <Value extends string>({
  onChange,
  options,
  placeholder = "Seçin",
  span = 12,
  value,
  ...shared
}: ChoiceFieldProps<Value>): ReactElement => (
  <FormGridItem span={span}>
    <Field {...fieldOf(shared)}>
      {(props) => (
        <Select<Value>
          {...props}
          label={shared.label}
          placeholder={placeholder}
          options={[...options]}
          value={value}
          onChange={onChange}
        />
      )}
    </Field>
  </FormGridItem>
);

/** One of a few, all in sight. */
const SegmentField = <Value extends string>({
  onChange,
  options,
  span = 12,
  value,
  ...shared
}: ChoiceFieldProps<Value> & { readonly value: Value }): ReactElement => (
  <FormGridItem span={span}>
    <Field {...fieldOf(shared)}>
      {(props) => (
        <SegmentedControl<Value>
          {...props}
          label={shared.label}
          options={[...options]}
          value={value}
          onChange={onChange}
        />
      )}
    </Field>
  </FormGridItem>
);

type Person = Named & {
  readonly code: string;
  readonly department_name: string | null;
};

/** A person picked by typing the name, the number or the card's number. */
const StaffField = ({
  label = "Personel",
  onChange,
  span = 12,
  value,
  ...shared
}: Omit<Shared, "label"> & {
  readonly label?: string;
  readonly value: Named | null;
  readonly onChange: (person: Named | null) => void;
}): ReactElement => {
  const { call } = useEngine();
  const [search, setSearch] = useState("");
  const page = useLoad(
    () =>
      call<Page<Person>>("staff.employee:list", {
        ...(search === "" ? {} : { search }),
        filters: { active: true },
        limit: 20,
      }),
    [search]
  );
  const rows = page.data?.rows ?? [];
  const options = rows.map((row) => ({
    value: row.id,
    label: row.name,
    description: [`Sicil ${row.code}`, row.department_name]
      .filter(Boolean)
      .join(" · "),
  }));
  return (
    <FormGridItem span={span}>
      <Field {...fieldOf({ ...shared, label })}>
        {({ id, ...aria }) => (
          <Combobox<string>
            {...aria}
            id={id}
            label={label}
            options={
              value === null || rows.some((row) => row.id === value.id)
                ? options
                : [{ value: value.id, label: value.name }, ...options]
            }
            value={value?.id ?? null}
            onChange={(picked) => {
              const row = rows.find((each) => each.id === picked);
              onChange(
                row === undefined ? null : { id: row.id, name: row.name }
              );
            }}
            onSearch={setSearch}
            isLoading={page.isLoading}
            labels={{
              placeholder: "Seçin",
              searchPlaceholder: "Ad, sicil no ya da kart no",
              emptyMessage: "Bulunamadı.",
              clearLabel: "Seçimi kaldır",
            }}
          />
        )}
      </Field>
    </FormGridItem>
  );
};

const EVERY = "every";

/** The department a list is narrowed to; null is everybody. */
const DepartmentSelect = ({
  onChange,
  value,
}: {
  readonly value: string | null;
  readonly onChange: (department: string | null) => void;
}): ReactElement => {
  const departments = useNamed("staff.department");
  return (
    <Select
      label="Departman"
      options={[
        { value: EVERY, label: "Bütün departmanlar" },
        ...departments.map(({ id, name }) => ({ value: id, label: name })),
      ]}
      value={value ?? EVERY}
      onChange={(picked) => onChange(picked === EVERY ? null : picked)}
    />
  );
};

/** The small list records' choices ("Vardiya türü"). */
const optionsOf = (
  rows: readonly Named[]
): readonly { readonly value: string; readonly label: string }[] =>
  rows.map(({ id, name }) => ({ value: id, label: name }));

export {
  ChoiceField,
  DepartmentSelect,
  MomentField,
  optionsOf,
  SegmentField,
  StaffField,
  TextField,
};
