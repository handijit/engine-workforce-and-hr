import { WriteButton } from "@handijitcom/app-kit/react";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  durationText,
  LEAVE_ENTITY,
} from "@handijitcom/engine-workforce-and-hr";
import { Alert, Button, Drawer, FormGrid, UIVariant } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { LeaveRow } from "../answers";
import { AskFirst } from "../dialogs/action";
import { LeaveDialog } from "../dialogs/leave";
import { dayText, Fact, useRun } from "../kit";
import { Files } from "./files";

/** How long a leave is: its working days, or its hours. */
const leaveLength = ({
  from_time: from,
  minutes,
  to_time: to,
  unit,
  work_days: days,
}: LeaveRow): string =>
  unit === "hour"
    ? `${from ?? ""}–${to ?? ""} (${durationText(minutes ?? 0)})`
    : `${String(days)} iş günü`;

/** A leave at the right of its list: its facts, its form and its papers. */
const LeaveDrawer = ({
  id,
  onChanged,
  onClose,
}: {
  readonly id: string;
  readonly onChanged: () => void;
  readonly onClose: () => void;
}): ReactElement => {
  const { call, print } = useEngine();
  const { ask } = useRun();
  const [dialog, setDialog] = useState<"edit" | "remove" | null>(null);
  const load = useLoad(() => call<LeaveRow>("leave.leave:get", id), [id]);
  const leave = load.data;
  const reload = (): void => {
    load.reload();
    onChanged();
  };
  return (
    <>
      <Drawer
        isOpen
        onClose={onClose}
        title={leave === null ? "İzin" : leave.staff_name}
        testId="leave-drawer"
        footer={
          leave === null ? null : (
            <div className="workforce-actions">
              <WriteButton
                variant={UIVariant.GHOST}
                onClick={() => setDialog("remove")}
              >
                Sil
              </WriteButton>
              <WriteButton
                variant={UIVariant.SECONDARY}
                onClick={() => setDialog("edit")}
              >
                Değiştir
              </WriteButton>
              <Button
                variant={UIVariant.PRIMARY}
                onClick={() =>
                  void print({ output: "leave-form", record: leave.id })
                }
              >
                İzin formunu yazdır
              </Button>
            </div>
          )
        }
      >
        {load.error !== null && <Alert tone="danger">{load.error}</Alert>}
        {leave === null ? null : (
          <div className="workforce-stack">
            {leave.lacks_document && (
              <Alert tone="warning" variant="inline">
                Bu izin türü belge ister; belgeyi aşağıdan ekleyin.
              </Alert>
            )}
            <FormGrid>
              <Fact label="İzin türü" span={6}>
                {leave.type_name}
              </Fact>
              <Fact label="Süre" span={6}>
                {leaveLength(leave)}
              </Fact>
              <Fact label="Başlangıç" span={6}>
                {dayText(leave.starts_on)}
              </Fact>
              <Fact label="Bitiş" span={6}>
                {dayText(leave.ends_on)}
              </Fact>
              <Fact label="Not" span={12}>
                {leave.note}
              </Fact>
            </FormGrid>
            <Files
              key={leave.id}
              type={LEAVE_ENTITY}
              id={leave.id}
              onCount={(count) => {
                if (leave.lacks_document && count > 0) reload();
              }}
            />
          </div>
        )}
      </Drawer>
      {leave !== null && dialog === "edit" && (
        <LeaveDialog
          leave={leave}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            reload();
          }}
        />
      )}
      {leave !== null && dialog === "remove" && (
        <AskFirst
          title="İzin silinsin mi?"
          description={`${leave.staff_name}, ${dayText(leave.starts_on)} – ${dayText(leave.ends_on)}. Günleri yeniden hesaplanır, bakiye geri gelir.`}
          confirmLabel="Sil"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await ask(
              "leave.leave:remove",
              { id: leave.id, version: leave.version },
              { done: "İzin silindi." }
            );
            onClose();
            onChanged();
          }}
        />
      )}
    </>
  );
};

export { LeaveDrawer, leaveLength };
