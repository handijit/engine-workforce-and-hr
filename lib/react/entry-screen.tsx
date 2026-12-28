import { useEngine } from "@handijitcom/app-kit/program-react";
import { Input } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useCallback, useEffect, useRef, useState } from "react";

import { clockText, sayFailure } from "./kit";

type Scan = {
  readonly isKnown: boolean;
  readonly name: string;
  readonly way: "in" | "out";
  readonly at: string;
  /** Why a card with a holder does not count; empty for a card nobody holds. */
  readonly why: string;
};
type Shown = {
  readonly tone: "in" | "out" | "refused";
  readonly title: string;
  readonly text: string;
};

/** How long the last reading stays in sight. */
const SHOWN_MS = 5_000;

const clock = new Intl.DateTimeFormat("tr-TR", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "Europe/Istanbul",
});
const calendar = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  weekday: "long",
  timeZone: "Europe/Istanbul",
});

const shownOf = ({ at, isKnown, name, way, why }: Scan): Shown =>
  isKnown
    ? {
        tone: way,
        title: name,
        text: `${way === "in" ? "Giriş" : "Çıkış"} · ${clockText(at)}`,
      }
    : {
        tone: "refused",
        title: why === "" ? "Kart tanınmadı" : "Kart bugün geçmiyor",
        text:
          why === ""
            ? "Yöneticinize haber verin."
            : `${why}. Yöneticinize haber verin.`,
      };

/** The wall clock, drawn again every second. */
const useNow = (): Date => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1_000);
    return () => clearInterval(timer);
  }, []);
  return now;
};

/**
 * Giriş ekranı: the whole screen is one clock and one box a card or a QR code is read into. The
 * reader types like a keyboard and ends with Enter; codes read meanwhile wait their turn.
 */
const EntryScreen = ({
  onClose,
}: {
  readonly onClose: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const now = useNow();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const queue = useRef(Promise.resolve());
  const [code, setCode] = useState("");
  const [shown, setShown] = useState<Shown | null>(null);

  useEffect(() => {
    const element = dialog.current;
    if (element === null) return undefined;
    element.showModal();
    input.current?.focus();
    // The whole screen where the system gives it; the window filled where it does not.
    void element.requestFullscreen().catch(() => undefined);
    const left = (): void => {
      if (document.fullscreenElement === null) onClose();
    };
    element.addEventListener("fullscreenchange", left);
    return () => {
      element.removeEventListener("fullscreenchange", left);
      if (document.fullscreenElement !== null)
        void document.exitFullscreen().catch(() => undefined);
    };
  }, [onClose]);

  useEffect(() => {
    if (shown === null) return undefined;
    const timer = setTimeout(() => setShown(null), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  const take = useCallback(
    (read: string): void => {
      queue.current = queue.current.then(async () => {
        try {
          setShown(
            shownOf(await call<Scan>("punches.screen.scan", { code: read }))
          );
        } catch (error) {
          setShown({
            tone: "refused",
            title: "Okunamadı",
            text: sayFailure(error),
          });
        }
      });
    },
    [call]
  );

  return (
    <dialog
      ref={dialog}
      className="workforce-entry"
      aria-label="Giriş ekranı"
      data-testid="entry-screen"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // A message under this screen would take the key for itself.
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        event.preventDefault();
        onClose();
      }}
      onClick={() => input.current?.focus()}
    >
      <p className="workforce-entry__date">{calendar.format(now)}</p>
      <p className="workforce-entry__clock">{clock.format(now)}</p>
      <div
        className="workforce-entry__last"
        data-tone={shown?.tone ?? "waiting"}
        role="status"
      >
        <p className="workforce-entry__name">
          {shown?.title ?? "Kartınızı okutun"}
        </p>
        <p className="workforce-entry__way">
          {shown?.text ?? "QR kodunuzu da okutabilirsiniz."}
        </p>
      </div>
      <form
        className="workforce-entry__box"
        onSubmit={(event) => {
          event.preventDefault();
          const read = code.trim();
          setCode("");
          if (read !== "") take(read);
        }}
      >
        <Input
          ref={input}
          aria-label="Kart no ya da QR kodu"
          autoComplete="off"
          maxLength={64}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          onBlur={() => setTimeout(() => input.current?.focus(), 0)}
          testId="entry-code"
        />
        <p>Kapatmak için Esc tuşuna basın.</p>
      </form>
    </dialog>
  );
};

export { EntryScreen };
