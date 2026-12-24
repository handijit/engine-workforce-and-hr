import type { DocumentChoiceRules } from "@handijitcom/doc-template";

/** Each output's name, on screen and as a file, by the code a page asks for it with. */
const NAMES = {
  timesheet: "Aylık puantaj cetveli",
  "staff-month": "Personel aylık giriş çıkış dökümü",
  "day-list": "Günlük giriş çıkış listesi",
  "leave-form": "İzin istek formu",
  "qr-card": "QR personel kartı",
  "privacy-notice": "Aydınlatma metni",
  "purge-report": "Kişisel veri imha tutanağı",
} as const;

type OutputCode = keyof typeof NAMES;

const OUTPUT_NAMES: Readonly<Record<string, string>> = Object.freeze(NAMES);

/**
 * What each paper does with the company's document choices (Ayarlar, ORTAK section 15); unsaid, the
 * logo, the phone and the note are the company's to choose and the rest is always printed. The
 * signature is what a person's month, a leave's request, the notice and the report of what was
 * destroyed are printed for. The notice is the law's text: no word of the company's own stands under it.
 */
const DOCUMENT_RULES: Readonly<
  Partial<Record<OutputCode, DocumentChoiceRules>>
> = Object.freeze({
  timesheet: { signs: "on" },
  "privacy-notice": { phone: "always", note: "never" },
});

export type { OutputCode };
export { DOCUMENT_RULES, OUTPUT_NAMES };
