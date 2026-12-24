import { todayIso } from "@handijitcom/app-kit";
import { AttachmentPanel } from "@handijitcom/domain-attachment/react";
import {
  LEAVE_ENTITY,
  NOTICE_ENTITY,
} from "@handijitcom/engine-workforce-and-hr";
import type { ReactElement } from "react";

import { useDesk } from "../kit";

const categories = (names: readonly string[]) =>
  names.map((value) => ({ value, label: value }));

const CATEGORIES = {
  [LEAVE_ENTITY]: categories(["İmzalı izin formu", "Rapor", "Diğer"]),
  [NOTICE_ENTITY]: categories(["İmzalı metin", "Diğer"]),
} as const;

/** Belgeler: the papers kept beside a leave or a notice. */
const Files = ({
  id,
  onCount,
  type,
}: {
  readonly type: keyof typeof CATEGORIES;
  readonly id: string;
  /** Told how many papers there are, whenever they are read. */
  readonly onCount?: (count: number) => void;
}): ReactElement | null => {
  const { files } = useDesk();
  return files === null ? null : (
    <AttachmentPanel
      api={files}
      entity={{ type, id }}
      categories={CATEGORIES[type]}
      title="Belgeler"
      today={todayIso()}
      hasOpenButton
      canAddWithoutFile={false}
      {...(onCount === undefined
        ? {}
        : { onChange: (documents) => onCount(documents.length) })}
    />
  );
};

export { Files };
