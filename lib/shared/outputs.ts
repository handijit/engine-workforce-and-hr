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

export type { OutputCode };
export { OUTPUT_NAMES };
