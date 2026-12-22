import { ProgramRefusalError } from "@handijitcom/app-kit";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import { ConfirmDialog, FormGrid } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";

import { act, sayFailure } from "../kit";
import { TextField } from "../fields";

type Problems = Readonly<Record<string, string | undefined>>;

type ActionDialogProps = {
  readonly title: string;
  readonly description?: ReactNode;
  readonly submitLabel: string;
  readonly isDirty?: boolean;
  /** What is missing before the engine is asked, by field; nothing is sent while there is any. */
  readonly check?: () => Problems;
  /** Writes; a refusal is said under its field, or at the foot when it has none here. */
  readonly onSubmit: () => Promise<unknown>;
  readonly onClose: () => void;
  /** The fields, each given the sentence under it. */
  readonly children: (
    problem: (field: string) => string | undefined
  ) => ReactNode;
  /** The fields the dialog shows a refusal under. */
  readonly fields?: readonly string[];
  readonly footerNote?: ReactNode;
  readonly testId?: string;
};

/** A short action's form: its fields, its own checks and the engine's refusals under them. */
const ActionDialog = ({
  check = () => ({}),
  children,
  description,
  fields = [],
  footerNote,
  isDirty = true,
  onClose,
  onSubmit,
  submitLabel,
  testId,
  title,
}: ActionDialogProps): ReactElement => {
  const [problems, setProblems] = useState<Problems>({});
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setSaving] = useState(false);
  const submit = async (): Promise<void> => {
    const missing = check();
    setProblems(missing);
    setError(null);
    if (Object.values(missing).some(Boolean)) return;
    setSaving(true);
    try {
      await onSubmit();
    } catch (failure) {
      const refused =
        failure instanceof ProgramRefusalError ? failure.fields : [];
      const own = refused.filter(({ field }) => fields.includes(field));
      setProblems(
        Object.fromEntries(own.map(({ field, message }) => [field, message]))
      );
      if (own.length === 0) setError(sayFailure(failure));
    } finally {
      setSaving(false);
    }
  };
  return (
    <WriteFormDialog
      isOpen
      title={title}
      submitLabel={submitLabel}
      isDirty={isDirty}
      isSubmitting={isSaving}
      error={error}
      onClose={onClose}
      onSubmit={submit}
      {...(description === undefined ? {} : { description })}
      {...(footerNote === undefined ? {} : { footerNote })}
      {...(testId === undefined ? {} : { testId })}
    >
      <FormGrid>{children((field) => problems[field])}</FormGrid>
    </WriteFormDialog>
  );
};

/** What the engine asks of a reason, said before it is asked. */
const reasonProblem = (reason: string): string | undefined =>
  reason.trim().length < 5 ? "Nedenini yazın (en az 5 harf)." : undefined;

/** An action that asks why, like leaving a day as it is. */
const ReasonDialog = ({
  description,
  onClose,
  onSubmit,
  submitLabel,
  title,
}: {
  readonly title: string;
  readonly description: string;
  readonly submitLabel: string;
  readonly onClose: () => void;
  readonly onSubmit: (reason: string) => Promise<unknown>;
}): ReactElement => {
  const [reason, setReason] = useState("");
  return (
    <ActionDialog
      title={title}
      description={description}
      submitLabel={submitLabel}
      isDirty={reason !== ""}
      fields={["reason"]}
      onClose={onClose}
      check={() => ({ reason: reasonProblem(reason) })}
      onSubmit={() => onSubmit(reason)}
    >
      {(problem) => (
        <TextField
          label="Neden"
          isRequired
          error={problem("reason")}
          value={reason}
          onChange={setReason}
        />
      )}
    </ActionDialog>
  );
};

/** A question before an act that takes something back; what it is refused for is said. */
const AskFirst = ({
  confirmLabel,
  description,
  isDestructive = true,
  onClose,
  onConfirm,
  title,
}: {
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly isDestructive?: boolean;
  readonly onConfirm: () => Promise<unknown>;
  readonly onClose: () => void;
}): ReactElement => (
  <ConfirmDialog
    isOpen
    {...(isDestructive ? { variant: "destructive" as const } : {})}
    title={title}
    description={description}
    confirmLabel={confirmLabel}
    onClose={onClose}
    onConfirm={() => act(onConfirm)}
  />
);

/**
 * Whether anything in a dialog differs from what it opened with: closing it then asks first. Every
 * value the user can change is given, a day with a ready answer too.
 */
const useChanged = (...values: readonly unknown[]): boolean => {
  const now = JSON.stringify(values);
  const [first] = useState(now);
  return now !== first;
};

export { ActionDialog, AskFirst, ReasonDialog, reasonProblem, useChanged };
