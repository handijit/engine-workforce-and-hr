import { todayIso } from "@handijitcom/app-kit";
import { useEngine } from "@handijitcom/app-kit/program-react";
import { CREDENTIAL_KINDS } from "@handijitcom/engine-workforce-and-hr";
import { Checkbox, FormGridItem } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import type { CardRow } from "../answers";
import { MomentField, SegmentField, TextField } from "../fields";
import { useRun } from "../kit";
import type { Named } from "../kit";
import { ActionDialog, useChanged } from "./action";

type PersonDialogProps = {
  readonly person: Named;
  readonly onClose: () => void;
  readonly onDone: () => void;
};

const CODE_HINT = "Kartı okuyucuya okutun ya da üstündeki numarayı yazın.";

/** Kart ver: a card's number, or a QR code the program makes. */
const CardDialog = ({
  onClose,
  onDone,
  person,
}: PersonDialogProps): ReactElement => {
  const { print } = useEngine();
  const { ask } = useRun();
  const [kind, setKind] = useState<"card" | "qr">("card");
  const [code, setCode] = useState("");
  const isCard = kind === "card";
  const isChanged = useChanged(kind, code);
  return (
    <ActionDialog
      title="Kart ver"
      description={person.name}
      submitLabel={isCard ? "Kartı ver" : "QR ver ve yazdır"}
      isDirty={isChanged}
      fields={["code", "kind"]}
      onClose={onClose}
      check={() => ({
        code:
          isCard && code.trim() === "" ? "Kart numarasını yazın." : undefined,
      })}
      onSubmit={async () => {
        await ask(
          "staff.credential.issue",
          { staff: person.id, kind, code: isCard ? code : null },
          { done: isCard ? "Kart verildi." : "QR verildi.", onUndone: onDone }
        );
        onDone();
        if (!isCard) await print({ output: "qr-card", record: person.id });
      }}
    >
      {(problem) => (
        <>
          <SegmentField<"card" | "qr">
            label="Tür"
            options={CREDENTIAL_KINDS}
            value={kind}
            onChange={setKind}
            {...(isCard
              ? {}
              : {
                  hint: "Kodu program üretir; basıp ekrandan okutabilirsiniz.",
                })}
          />
          {isCard && (
            <TextField
              label="Kart no"
              maxLength={64}
              isRequired
              hint={CODE_HINT}
              error={problem("code")}
              value={code}
              onChange={setCode}
            />
          )}
        </>
      )}
    </ActionDialog>
  );
};

type ReplaceReason = "lost" | "damaged";
const REPLACE_REASONS = [
  { value: "lost", label: "Kayboldu" },
  { value: "damaged", label: "Bozuldu" },
] as const;

/** Kartı yenile: the old one stops at once, the new one takes its place. */
const ReplaceCardDialog = ({
  card,
  onClose,
  onDone,
  person,
}: PersonDialogProps & { readonly card: CardRow }): ReactElement => {
  const { print } = useEngine();
  const { ask } = useRun();
  const [reason, setReason] = useState<ReplaceReason>("lost");
  const [code, setCode] = useState("");
  const isCard = card.kind === "card";
  const isChanged = useChanged(reason, code);
  return (
    <ActionDialog
      title={isCard ? "Kartı yenile" : "QR kodunu yenile"}
      description={`${person.name} · ${card.code}. Eskisi hemen geçersiz olur.`}
      submitLabel={isCard ? "Yenile" : "Yenile ve yazdır"}
      isDirty={isChanged}
      fields={["code"]}
      onClose={onClose}
      check={() => ({
        code:
          isCard && code.trim() === ""
            ? "Yeni kart numarasını yazın."
            : undefined,
      })}
      onSubmit={async () => {
        await ask(
          "staff.credential.replace",
          { id: card.id, reason, code: isCard ? code : null },
          { done: "Yenilendi.", onUndone: onDone }
        );
        onDone();
        if (!isCard) await print({ output: "qr-card", record: person.id });
      }}
    >
      {(problem) => (
        <>
          <SegmentField<ReplaceReason>
            label="Ne oldu"
            options={REPLACE_REASONS}
            value={reason}
            onChange={setReason}
          />
          {isCard && (
            <TextField
              label="Yeni kart no"
              maxLength={64}
              isRequired
              hint={CODE_HINT}
              error={problem("code")}
              value={code}
              onChange={setCode}
            />
          )}
        </>
      )}
    </ActionDialog>
  );
};

/** Aydınlatma kaydı: the day people were told, and the text to sign printed with it. */
const NoticeDialog = ({
  onClose,
  onDone,
  people,
}: {
  readonly people: readonly Named[];
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { printMerged } = useEngine();
  const { ask } = useRun();
  const [givenOn, setGivenOn] = useState(todayIso());
  const [isPrinted, setPrinted] = useState(true);
  const [note, setNote] = useState("");
  const isChanged = useChanged(givenOn, isPrinted, note);
  return (
    <ActionDialog
      title="Aydınlatma metni ver"
      description={
        people.length === 1
          ? people[0]?.name
          : `${String(people.length)} personel`
      }
      submitLabel={isPrinted ? "Yazdır ve kaydet" : "Kaydet"}
      isDirty={isChanged}
      fields={["givenOn", "note"]}
      onClose={onClose}
      check={() => ({
        givenOn: givenOn === "" ? "Verildiği günü seçin." : undefined,
      })}
      onSubmit={async () => {
        await ask(
          "consent.notice.record",
          { staff: people.map(({ id }) => id), givenOn, note },
          { done: "Aydınlatma kaydı yazıldı.", onUndone: onDone }
        );
        onDone();
        if (isPrinted)
          await printMerged(
            people.map(({ id }) => ({ output: "privacy-notice", record: id }))
          );
      }}
    >
      {(problem) => (
        <>
          <MomentField
            label="Verildiği gün"
            isRequired
            max={todayIso()}
            error={problem("givenOn")}
            value={givenOn}
            onChange={setGivenOn}
          />
          <TextField
            label="Not"
            error={problem("note")}
            value={note}
            onChange={setNote}
          />
          <FormGridItem span={12}>
            <Checkbox
              label="Metni de yazdır"
              hint="Personele imzalatıp kaydına ekleyebilirsiniz."
              checked={isPrinted}
              onChange={(event) => setPrinted(event.target.checked)}
            />
          </FormGridItem>
        </>
      )}
    </ActionDialog>
  );
};

/** İşten çıkış and geri dönüş: one day each. */
const EmploymentDialog = ({
  isLeaving,
  onClose,
  onDone,
  person,
}: PersonDialogProps & { readonly isLeaving: boolean }): ReactElement => {
  const { ask } = useRun();
  const [day, setDay] = useState(todayIso());
  const field = isLeaving ? "leftOn" : "hiredOn";
  const isChanged = useChanged(day);
  return (
    <ActionDialog
      title={isLeaving ? "İşten çıkış" : "Yeniden işe giriş"}
      description={
        isLeaving
          ? `${person.name}. Kartı son gününden sonra geçmez; kayıtları durur.`
          : `${person.name}. Eski kayıtları yerinde kalır; yeni kart ve çalışma düzeni verin.`
      }
      submitLabel={isLeaving ? "Çıkışı kaydet" : "İşe girişi kaydet"}
      isDirty={isChanged}
      fields={[field]}
      onClose={onClose}
      check={() => ({ [field]: day === "" ? "Günü seçin." : undefined })}
      onSubmit={async () => {
        await ask(
          isLeaving ? "staff.leave" : "staff.return",
          { staff: person.id, [field]: day },
          {
            done: isLeaving
              ? "İşten çıkış kaydedildi."
              : "İşe giriş kaydedildi.",
            onUndone: onDone,
          }
        );
        onDone();
      }}
    >
      {(problem) => (
        <MomentField
          label={isLeaving ? "Son çalıştığı gün" : "İşe başladığı gün"}
          isRequired
          {...(isLeaving ? { max: todayIso() } : {})}
          error={problem(field)}
          value={day}
          onChange={setDay}
        />
      )}
    </ActionDialog>
  );
};

export { CardDialog, EmploymentDialog, NoticeDialog, ReplaceCardDialog };
