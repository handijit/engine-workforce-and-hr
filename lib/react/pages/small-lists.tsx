import { RecordListSettings } from "@handijitcom/app-kit/program-react";
import { WriteButton } from "@handijitcom/app-kit/react";
import { UISize, UIVariant } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { AskFirst } from "../dialogs/action";
import { useRun } from "../kit";
import type { Named } from "../kit";
import { useDatedFields } from "../parts/valid-from";

// The small lists the choices are filled from, each a tab of the page it belongs to.

const used = <
  Row extends { readonly active: boolean },
>(): DataTableColumn<Row> => ({
  key: "active",
  label: "Kullanımda",
  render: (row) => (row.active ? "Evet" : "Hayır"),
});
const nameColumn = <Row extends Named>(): DataTableColumn<Row> => ({
  key: "name",
  label: "Ad",
  isAlwaysVisible: true,
  render: ({ name }) => name,
});

type ShiftRow = Named & {
  readonly code: string;
  readonly starts_at: string;
  readonly ends_at: string;
  readonly break_min: number;
  readonly active: boolean;
};

const SHIFT_RULES = [
  "starts_at",
  "ends_at",
  "break_min",
  "late_grace_min",
  "early_grace_min",
  "overtime_after_min",
];
const SHIFT_FIELDS = ["code", "name", ...SHIFT_RULES, "active"];

/** Çalışma düzeni › Vardiya türleri. */
const ShiftTypes = (): ReactElement => {
  const dated = useDatedFields(SHIFT_FIELDS, SHIFT_RULES);
  return (
    <RecordListSettings<ShiftRow>
      {...dated}
      record="shift_type"
      label="Vardiya türleri"
      addLabel="Yeni vardiya türü"
      emptyMessage="Henüz vardiya türü yok."
      columns={[
        nameColumn<ShiftRow>(),
        { key: "code", label: "Kod", render: ({ code }) => code },
        {
          key: "starts_at",
          label: "Başlangıç",
          render: (row) => row.starts_at,
        },
        { key: "ends_at", label: "Bitiş", render: (row) => row.ends_at },
        {
          key: "break_min",
          label: "Mola",
          isNumeric: true,
          render: (row) => `${String(row.break_min)} dk`,
        },
        used<ShiftRow>(),
      ]}
    />
  );
};

type LeaveTypeRow = Named & {
  readonly day_code: string;
  readonly paid: boolean;
  readonly annual: boolean;
  readonly needs_document: boolean;
  readonly active: boolean;
};

/** İzinler › İzin türleri: the letter the timesheet writes on such a day is theirs. */
const LeaveTypes = (): ReactElement => (
  <RecordListSettings<LeaveTypeRow>
    record="leave_type"
    label="İzin türleri"
    addLabel="Yeni izin türü"
    emptyMessage="Henüz izin türü yok."
    columns={[
      nameColumn<LeaveTypeRow>(),
      {
        key: "day_code",
        label: "Puantaj kodu",
        render: (row) => row.day_code,
      },
      {
        key: "paid",
        label: "Ücretli",
        render: ({ paid }) => (paid ? "Evet" : "Hayır"),
      },
      {
        key: "needs_document",
        label: "Belge ister",
        render: (row) => (row.needs_document ? "Evet" : "Hayır"),
      },
      used<LeaveTypeRow>(),
    ]}
  />
);

type DepartmentRow = Named & {
  readonly version: number;
  readonly staff_count: number;
};

/** Personel › Departmanlar. */
const Departments = (): ReactElement => {
  const { ask } = useRun();
  const [removing, setRemoving] = useState<DepartmentRow | null>(null);
  const [round, setRound] = useState(0);
  return (
    <>
      <RecordListSettings<DepartmentRow>
        // A department removed: the list is read again.
        key={round}
        record="department"
        label="Departmanlar"
        addLabel="Yeni departman"
        emptyMessage="Henüz departman yok."
        columns={[
          nameColumn<DepartmentRow>(),
          {
            key: "staff_count",
            label: "Personel",
            isNumeric: true,
            render: (row) => String(row.staff_count),
          },
          {
            key: "actions",
            srLabel: "İşlemler",
            align: "end",
            render: (row) => (
              <WriteButton
                type="button"
                variant={UIVariant.GHOST}
                size={UISize.XSMALL}
                aria-label={`${row.name}: sil`}
                onClick={(event) => {
                  event.stopPropagation();
                  setRemoving(row);
                }}
              >
                Sil
              </WriteButton>
            ),
          },
        ]}
      />
      {removing !== null && (
        <AskFirst
          title={`${removing.name} silinsin mi?`}
          description="Personeli olan departman silinmez; önce personeli başka departmana alın."
          confirmLabel="Sil"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await ask(
              "staff.department:remove",
              { id: removing.id, version: removing.version },
              { done: "Departman silindi." }
            );
            setRemoving(null);
            setRound((value) => value + 1);
          }}
        />
      )}
    </>
  );
};

export { Departments, LeaveTypes, ShiftTypes };
