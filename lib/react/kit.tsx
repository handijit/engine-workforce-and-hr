import { formatDay } from "@handijitcom/app-kit";
import type { ProgramBridge } from "@handijitcom/app-kit";
import {
  sayError,
  useEngine,
  useLoad,
  useTakenBack,
} from "@handijitcom/app-kit/program-react";
import { useOnScreen, useReadOnly } from "@handijitcom/app-kit/react";
import type { AttachmentApi } from "@handijitcom/domain-attachment";
import {
  DAY_STATES,
  durationText,
  minuteOf,
  PUNCH_FILE_CHANNELS,
  timeOf,
} from "@handijitcom/engine-workforce-and-hr";
import type {
  Choice,
  DayState,
  Tone,
} from "@handijitcom/engine-workforce-and-hr";
import { StatusBadge, toast } from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

/** A record list's page as `<record>:list` answers it. */
type Page<Row> = { readonly rows: readonly Row[]; readonly total: number };
type Named = { readonly id: string; readonly name: string };
type Toned = Choice & { readonly tone: Tone };

/** The most rows a list draws; past it the search narrows. */
const LIST_LIMIT = 200;

/** What a picked file is until it is taken, as the picker answers it. */
type OpenedFile = {
  readonly token: string;
  readonly fileName: string;
  readonly rows: number;
  readonly headers: readonly string[];
  readonly sample: readonly (readonly string[])[];
  readonly mapping: Readonly<Record<string, number | null>>;
  readonly isTaken: boolean;
};

/** Ctrl+N: the open screen says what it makes new, null when it makes nothing. */
type NewKey = {
  readonly set: (run: (() => void) | null) => void;
  readonly press: () => void;
};
const createNewKey = (): NewKey => {
  let run: (() => void) | null = null;
  return {
    set: (next) => {
      run = next;
    },
    press: () => run?.(),
  };
};

/** What the screens reach beside the engine's operations: main's own channels, the entry screen. */
type Desk = {
  /** The files kept beside a record; null in a program without them. */
  readonly files: AttachmentApi | null;
  /** Opens the file dialog; null when nothing was picked, a refusal is thrown. */
  readonly pickFile: (reader: string) => Promise<OpenedFile | null>;
  readonly pickFolder: (reader: string) => Promise<string | null>;
  /** Looks at the watched folders now; answers how many files were taken. */
  readonly checkFolders: () => Promise<number>;
  readonly openEntryScreen: () => void;
  readonly newKey: NewKey;
};

/** A refusal main answered with, thrown so that it is said like the engine's own. */
class DeskError extends Error {}

const createDesk = (
  bridge: ProgramBridge,
  files: AttachmentApi | null,
  openEntryScreen: () => void,
  newKey: NewKey
): Desk => {
  const ask = async <Answer extends { readonly error: string | null }>(
    channel: string,
    input?: unknown
  ): Promise<Answer> => {
    const answer = (await bridge.invoke(
      channel as never,
      input as never
    )) as unknown as Answer;
    if (answer.error !== null) throw new DeskError(answer.error);
    return answer;
  };
  return {
    files,
    openEntryScreen,
    newKey,
    pickFile: async (reader) =>
      (
        await ask<{ error: string | null; file: OpenedFile | null }>(
          PUNCH_FILE_CHANNELS.pick,
          { reader }
        )
      ).file,
    pickFolder: async (reader) =>
      (
        await ask<{ error: string | null; folder: string | null }>(
          PUNCH_FILE_CHANNELS.folder,
          { reader }
        )
      ).folder,
    checkFolders: async () =>
      (
        await ask<{ error: string | null; files: number }>(
          PUNCH_FILE_CHANNELS.check
        )
      ).files,
  };
};

const DeskContext = createContext<Desk | null>(null);
const useDesk = (): Desk => {
  const desk = useContext(DeskContext);
  if (desk === null) throw new Error("The screen stands outside the program.");
  return desk;
};

/** Ctrl+N of a list: its own "Yeni …", while the program can write. */
const useNew = (run: (() => void) | null): void => {
  const { newKey } = useDesk();
  const isReadOnly = useReadOnly();
  useEffect(() => {
    newKey.set(isReadOnly ? null : run);
    return () => newKey.set(null);
  }, [isReadOnly, newKey, run]);
};

/** What a failure says to the user: main's sentence as it is, the engine's through app-kit. */
const sayFailure = (error: unknown): string =>
  error instanceof DeskError ? error.message : sayError(error);

/** The label of a choice's value. */
const labelIn = (
  options: readonly Choice[],
  value: string | null | undefined
): string => options.find((option) => option.value === value)?.label ?? "–";

/** An instant's clock on the company's wall. */
const clockText = (instant: string | null): string =>
  instant === null ? "–" : timeOf(minuteOf(instant));
const minutesText = (minutes: number): string =>
  minutes === 0 ? "–" : durationText(minutes);
const dayText = (day: string | null | undefined): string =>
  day === null || day === undefined ? "–" : formatDay(day);

const WEEKDAYS = [
  "Pazartesi",
  "Salı",
  "Çarşamba",
  "Perşembe",
  "Cuma",
  "Cumartesi",
  "Pazar",
] as const;

/** A choice in the colour of its meaning. */
const Badge = ({
  of,
  value,
}: {
  readonly of: readonly Toned[];
  readonly value: string;
}): ReactElement => {
  const { label, tone } = of.find((each) => each.value === value) as Toned;
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
};
const DayBadge = ({ state }: { readonly state: DayState }): ReactElement => (
  <Badge of={DAY_STATES} value={state} />
);

/** The facts of a card or a drawer, side by side as far as they fit. */
const Facts = ({
  children,
}: {
  readonly children: ReactNode;
}): ReactElement => <dl className="workforce-facts">{children}</dl>;

/** A fact: its name over its value, "–" when there is none; a wide one has its own line. */
const Fact = ({
  children,
  isWide = false,
  label,
}: {
  readonly label: string;
  readonly children: ReactNode;
  readonly isWide?: boolean;
}): ReactElement => (
  <div
    className={
      isWide
        ? "workforce-facts__fact workforce-facts__fact--wide"
        : "workforce-facts__fact"
    }
  >
    <dt>{label}</dt>
    <dd>{children === null || children === "" ? "–" : children}</dd>
  </div>
);

/** The colours of a reader's state. */
const READER_STATES: readonly Toned[] = [
  { value: "waiting", label: "Kayıt bekleniyor", tone: "warning" },
  { value: "current", label: "Güncel", tone: "success" },
  { value: "silent", label: "Kayıt gelmiyor", tone: "danger" },
  { value: "error", label: "Kayıt gelmiyor", tone: "danger" },
  { value: "unused", label: "Kullanılmıyor", tone: "neutral" },
];

/** "12 personel", or how many of them are drawn when the list is longer. */
const countText = (page: Page<unknown> | null, noun: string): string => {
  if (page === null) return "";
  return page.total > page.rows.length
    ? `${String(page.total)} ${noun}; ilk ${String(page.rows.length)} gösteriliyor, aramayla daraltın`
    : `${String(page.total)} ${noun}`;
};

type RunOptions = {
  /** What is said when it is done ("Kart verildi."). */
  readonly done?: string;
  /** Offers "Geri al" beside the message; what is read again after it. */
  readonly onUndone?: () => void;
};

/**
 * Runs a write from a button or a dialog: one at a time, "Geri al" beside the done message when
 * it can be taken back: that write and no other, and none is offered when nothing was written. `run` says a refusal in a message; `ask` throws it, for a form to show.
 */
const useRun = (): {
  readonly isBusy: boolean;
  readonly ask: <T>(
    channel: string,
    input?: unknown,
    options?: RunOptions
  ) => Promise<T>;
  readonly run: <T>(
    channel: string,
    input?: unknown,
    options?: RunOptions
  ) => Promise<T | undefined>;
} => {
  const { call } = useEngine();
  const isOnScreen = useOnScreen();
  const takenBack = useTakenBack();
  const [isBusy, setBusy] = useState(false);
  const running = useRef(false);
  const lastStep = async (): Promise<number | null> =>
    (await call<{ step: number } | null>("core.undo.peek"))?.step ?? null;
  const undo = async (step: number, onUndone: () => void): Promise<void> => {
    try {
      const { label } = await call<{ label: string }>("core.undo", { step });
      toast.success(`Geri alındı: ${label}.`);
      // From another screen, or once the dialog is closed, whatever is open now is read again.
      if (isOnScreen()) onUndone();
      else takenBack();
    } catch (error) {
      toast.error(sayFailure(error));
    }
  };
  const ask = async <T,>(
    channel: string,
    input?: unknown,
    { done, onUndone }: RunOptions = {}
  ): Promise<T> => {
    const before = onUndone === undefined ? null : await lastStep();
    const answer = await call<T>(channel, input);
    // The write is done: a step that cannot be read only leaves "Geri al" out.
    const step =
      onUndone === undefined ? null : await lastStep().catch(() => null);
    if (done !== undefined)
      toast.success(
        done,
        onUndone === undefined || step === null || step === before
          ? {}
          : {
              action: {
                label: "Geri al",
                onClick: () => void undo(step, onUndone),
              },
            }
      );
    return answer;
  };
  return {
    isBusy,
    ask,
    run: async <T,>(channel: string, input?: unknown, options?: RunOptions) => {
      if (running.current) return undefined;
      running.current = true;
      setBusy(true);
      try {
        return await ask<T>(channel, input, options);
      } catch (error) {
        toast.error(sayFailure(error));
        return undefined;
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
  };
};

/** An act that is no operation of the engine; what it is refused for is said in a message. */
const act = async (work: () => Promise<unknown>): Promise<void> => {
  try {
    await work();
  } catch (error) {
    toast.error(sayFailure(error));
  }
};

/** A value that waits until the typing stops. */
const useSettled = (value: string): string => {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), 200);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
};

/**
 * A list's page read for one tab. While the next tab loads there is nothing to draw: the rows of
 * the tab before are of another kind.
 */
const useTabPage = <Row,>(
  tab: string,
  read: () => Promise<Page<Row>>,
  deps: readonly unknown[]
): {
  readonly page: Page<Row> | null;
  readonly isLoading: boolean;
  readonly error: string | null;
  readonly reload: () => void;
} => {
  const load = useLoad(
    async () => ({ tab, page: await read() }),
    [tab, ...deps]
  );
  const page = load.data?.tab === tab ? load.data.page : null;
  return {
    page,
    isLoading: page === null && load.error === null,
    error: load.error,
    reload: load.reload,
  };
};

/** The names of a small list record (departments, shift types), for a choice. */
const useNamed = (
  record: string,
  filters?: Readonly<Record<string, unknown>>
): readonly Named[] => {
  const { call } = useEngine();
  const key = JSON.stringify(filters);
  const load = useLoad(
    () =>
      call<Page<Named>>(`${record}:list`, {
        ...(filters === undefined ? {} : { filters }),
        limit: LIST_LIMIT,
      }),
    [record, key]
  );
  return useMemo(() => load.data?.rows ?? [], [load.data]);
};

/** A month (`YYYY-MM`) as people say it: "Mart 2026". */
const monthText = (period: string): string =>
  new Intl.DateTimeFormat("tr-TR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${period}-01T00:00:00Z`));

export type { Desk, Named, OpenedFile, Page, Toned };
export {
  act,
  Badge,
  clockText,
  countText,
  createDesk,
  createNewKey,
  DayBadge,
  dayText,
  DeskContext,
  Fact,
  Facts,
  labelIn,
  LIST_LIMIT,
  minutesText,
  monthText,
  READER_STATES,
  sayFailure,
  useDesk,
  useNamed,
  useNew,
  useRun,
  useSettled,
  useTabPage,
  WEEKDAYS,
};
