// The runs of the QA buttons: a few screens at a time, and each section of Ayarlar on its own card,
// since all of them stand on one page.
const CONTROLS = [
  "button",
  "a[href]",
  '[role="switch"]',
  '[role="radio"]',
  'input[type="checkbox"]',
  'input[type="radio"]',
  "summary",
].join(", ");

/** The sections of Ayarlar with the ids of their cards. */
const SECTIONS: Readonly<Record<string, string>> = {
  Firma: "company",
  "Mesaj metinleri": "messages",
  "Belge serileri": "series",
  "Belge seçenekleri": "documents",
  Cihazlar: "devices",
  Görünüm: "display",
  "İçe ve dışa aktarma": "transfer",
  Yedekleme: "backup",
  "Örnek veri": "sample",
  Lisans: "license",
};
const SETTINGS = "Ayarlar: ";
const GROUP = 5;
/** Its "Geri al" takes back the file every reading of the sample came with: nothing is left after it. */
const EMPTIES = "Alınan dosyalar";

type Named = { readonly name: string };
type Pressed<Route extends Named> = {
  /** Names the folder of its report. */
  readonly id: string;
  readonly routes: Route[];
  readonly buttons?: { selector: string };
};

export const pressedOf = <Route extends Named>(
  all: readonly Route[]
): readonly Pressed<Route>[] => {
  const screens = all.filter(({ name }) => !name.startsWith(SETTINGS));
  const groups = Array.from(
    { length: Math.ceil(screens.length / GROUP) },
    (_, at) => screens.slice(at * GROUP, (at + 1) * GROUP)
  );
  return [
    ...groups.flatMap((routes, at) => {
      const cut = routes.findIndex(({ name }) => name === EMPTIES) + 1;
      return cut === 0 || cut === routes.length
        ? [{ id: String(at), routes }]
        : [
            { id: String(at), routes: routes.slice(0, cut) },
            { id: `${String(at)}-rest`, routes: routes.slice(cut) },
          ];
    }),
    ...all
      .filter(({ name }) => name.startsWith(SETTINGS))
      .map((route, at) => {
        const id = SECTIONS[route.name.slice(SETTINGS.length)];
        if (id === undefined) throw new Error(`${route.name} is no section`);
        return {
          id: String(groups.length + at),
          routes: [route],
          buttons: { selector: `#hd-settings-${id} :is(${CONTROLS})` },
        };
      }),
  ];
};
