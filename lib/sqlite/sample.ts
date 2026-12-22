import {
  dayStart,
  shiftDay,
  weekdayOf,
} from "@handijitcom/engine-workforce-and-hr";
import type { SampleCall, SampleScript } from "@handijitcom/engine-kit/sqlite";
import { HOLIDAY_COVERAGE } from "@handijitcom/tr-codes";

type Id = { readonly id: string };
type Pattern = "fixed" | "rotating";
/** Name, title, years worked, pattern, whether by QR. */
type Person = readonly [
  name: string,
  title: string,
  years: number,
  pattern: Pattern,
  isQr?: boolean,
];

/** What the script is told besides: the load's moment, for the readings of its own day. */
type SampleClock = { readonly minuteNow: () => number };

const PEOPLE: Readonly<Record<string, readonly Person[]>> = {
  Üretim: [
    ["Ayşe Demir", "Ustabaşı", 9, "rotating"],
    ["Berk Yılmaz", "Operatör", 4, "rotating"],
    ["Canan Kaya", "Operatör", 6, "rotating"],
    ["Derya Şahin", "Operatör", 2, "rotating"],
    ["Emre Çelik", "Operatör", 3, "rotating"],
    ["Fatma Yıldız", "Paketleme", 7, "rotating"],
    ["Gökhan Öztürk", "Bakımcı", 5, "rotating"],
    ["Hülya Aydın", "Paketleme", 1, "rotating"],
    ["İsmail Arslan", "Operatör", 8, "rotating"],
    ["Jale Doğan", "Kalite kontrol", 3, "fixed"],
    ["Kemal Kılıç", "Kalite kontrol", 6, "fixed"],
    ["Leyla Aslan", "Paketleme", 2, "fixed"],
  ],
  Depo: [
    ["Murat Çetin", "Depo sorumlusu", 11, "fixed"],
    ["Nalan Kara", "Sevkiyat", 4, "fixed"],
    ["Okan Koç", "Forklift operatörü", 5, "fixed"],
    ["Pelin Kurt", "Sevkiyat", 2, "fixed"],
    ["Rıza Özdemir", "Depo görevlisi", 3, "fixed"],
    ["Selin Şimşek", "Depo görevlisi", 1, "fixed"],
    ["Tolga Polat", "Depo görevlisi", 6, "fixed"],
  ],
  Ofis: [
    ["Umut Erdoğan", "Muhasebe", 8, "fixed"],
    ["Vildan Aksoy", "İnsan kaynakları", 7, "fixed"],
    ["Yasin Güneş", "Satın alma", 3, "fixed"],
    ["Zehra Bulut", "Satış", 2, "fixed", true],
    ["Çağla Taş", "Satış", 4, "fixed", true],
    ["Şule Yavuz", "Ön büro", 1, "fixed", true],
  ],
};
const SPAN_DAYS = 61;
/** How many days ahead the last leave ends. */
const LAST_LEAVE = 16;
const DAY_MINUTES = 1440;
/** The rotating pattern: a week of each shift, its weekend free. */
const ROTATION = ["S", "A", "G"] as const;
const HOURS = {
  S: [480, 1020],
  A: [960, 1440],
  G: [0, 480],
} as const;
type ShiftCode = (typeof ROTATION)[number];

const pad = (value: number): string => String(value).padStart(2, "0");
const clockOf = (minute: number): string =>
  `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
/** A steady spread of numbers from 0 to `size - 1`: the sample is the same at every load. */
const spread = (person: number, day: number, salt: number, size: number) =>
  ((person * 7919 + day * 104_729 + salt * 1_299_709) % 9973) % size;

const bytesOf = (lines: readonly string[]): Uint8Array =>
  new TextEncoder().encode(["Kart No;Tarih;Saat", ...lines].join("\r\n"));

/** Accepts the official holidays of the years the sample touches; answers their days. */
const acceptHolidays = (
  call: SampleCall,
  years: readonly number[]
): ReadonlySet<string> => {
  const days = new Set<string>();
  for (const year of years) {
    const known = call<
      { day: string; isKept: boolean; halfFrom: string | null }[]
    >("shifts.holidays.suggest", { year });
    call("shifts.holidays.accept", { year, days: known.map(({ day }) => day) });
    for (const { day } of known) days.add(day);
  }
  return days;
};

/**
 * The sample of the engine document's section 10: three departments, 25 people, a fixed and a
 * rotating pattern, two months of readings with their troubles, and six leaves; its dates are
 * counted back from the day it is loaded.
 */
const workforceSample: SampleScript<SampleClock> = (
  call,
  { minuteNow, on, today }
) => {
  const now = minuteNow();
  const from = shiftDay(today, -SPAN_DAYS);
  const monday = shiftDay(from, 1 - weekdayOf(from));
  const save = (channel: string, values: object): string =>
    call<{ row: Id }>(`${channel}:save`, values).row.id;
  const idsBy = (channel: string, field: string): Map<string, string> =>
    new Map(
      call<{ rows: (Id & Record<string, unknown>)[] }>(`${channel}:list`, {
        limit: 50,
      }).rows.map((row) => [String(row[field]), row.id])
    );

  for (const setup of ["shifts.setup", "leave.setup", "devices.setup"])
    call(setup);
  // Every year a reading or a leave of the sample touches.
  const years = [from, today, shiftDay(today, LAST_LEAVE)].map((day) =>
    Math.min(Number(day.slice(0, 4)), Number(HOLIDAY_COVERAGE.to.slice(0, 4)))
  );
  const holidays = acceptHolidays(call, [...new Set(years)]);
  const shifts = idsBy("shifts.shift-type", "code");
  const types = idsBy("leave.type", "code");
  const schedules: Readonly<Record<Pattern, string>> = {
    fixed: idsBy("shifts.schedule", "name").get("Hafta içi sabah") as string,
    rotating: save("shifts.schedule", {
      name: "Üç vardiya dönüşümlü",
      cycle_days: 21,
      anchor_on: monday,
      days: Array.from({ length: 21 }, (_, offset) => ({
        shift:
          offset % 7 < 5
            ? shifts.get(ROTATION[Math.floor(offset / 7)] as string)
            : null,
      })),
    }),
  };
  const gate = save("devices.point", {
    name: "Ana kapı",
    kind: "card_terminal",
    direction: "both",
  });

  const people = Object.entries(PEOPLE).flatMap(([department, members]) => {
    const departmentId = save("staff.department", { name: department });
    return members.map((person) => ({ department: departmentId, person }));
  });
  const cards: string[] = [];
  const staff = people.map(
    ({ department, person: [name, title, years, pattern, isQr] }, index) => {
      const card = isQr === true ? null : String(40_101 + index);
      const id = save("staff.employee", {
        name,
        title,
        department,
        hired_on: shiftDay(today, -(years * 365 + 90 + index * 9)),
        birth_date: `${String(1975 + ((index * 7) % 26))}-0${String(1 + (index % 9))}-15`,
        schedule: schedules[pattern],
        ...(card === null ? {} : { card_code: card }),
      });
      cards.push(
        card ??
          call<{ row: { code: string } }>(
            "staff.credential:get",
            call<Id>("staff.credential.issue", { staff: id, kind: "qr" }).id
          ).row.code
      );
      return id;
    }
  );
  call("consent.notice.record", {
    staff: staff.slice(0, 20),
    givenOn: shiftDay(today, -30),
  });

  // Six leaves: person, type, first and last day before today (below zero: ahead).
  const away = new Set<string>();
  const leaves: readonly (readonly [number, string, number, number])[] = [
    [2, "YILLIK", 40, 34],
    [12, "YILLIK", 21, 15],
    [6, "RAPOR", 29, 28],
    [16, "MAZERET", 12, 12],
    [20, "GOREV", 8, 7],
    [0, "YILLIK", -10, -LAST_LEAVE],
  ];
  for (const [person, type, start, end] of leaves) {
    save("leave.leave", {
      staff: staff[person],
      type: types.get(type),
      starts_on: shiftDay(today, -start),
      ends_on: shiftDay(today, -end),
      unit: "day",
    });
    for (let back = start; back >= end; back -= 1)
      away.add(`${String(person)} ${shiftDay(today, -back)}`);
  }

  const lines: string[] = [];
  const reads = (person: number, day: string, minute: number): void => {
    if (dayStart(day) + minute > now) return;
    const at = shiftDay(day, Math.floor(minute / DAY_MINUTES));
    const time = clockOf((minute + DAY_MINUTES) % DAY_MINUTES);
    lines.push(
      `${cards[person] as string};${at.split("-").reverse().join(".")};${time}`
    );
  };
  const lead = weekdayOf(from) - 1;
  const workdays = Array.from({ length: SPAN_DAYS + 1 }, (_, index) => ({
    index,
    day: shiftDay(from, index),
  })).filter(({ day }) => weekdayOf(day) <= 5 && !holidays.has(day));
  // Those with a QR card are read by the entry screen on the last working day, and today.
  const { day: last } = workdays.findLast(({ day }) => day < today) as {
    day: string;
  };
  const screened = [last, today].filter((each) =>
    workdays.some(({ day }) => day === each)
  );
  for (const { day, index } of workdays) {
    people.forEach(({ person: [, , , pattern, isQr] }, person) => {
      if (isQr === true && screened.includes(day)) return;
      const code: ShiftCode =
        pattern === "fixed"
          ? "S"
          : (ROTATION[Math.floor((lead + index) / 7) % 3] as ShiftCode);
      const [starts, ends] = HOURS[code];
      const luck = spread(person, index, 1, 100);
      if (away.has(`${String(person)} ${day}`) || luck === 0) return;
      // Most come a little early; now and then one is late, or stays on.
      const late = luck < 5 ? 10 + spread(person, index, 2, 35) : 0;
      const extra = luck > 93 ? 60 + spread(person, index, 3, 90) : 0;
      reads(
        person,
        day,
        starts + (late > 0 ? late : -spread(person, index, 4, 12))
      );
      // A way out forgotten: a day for Düzeltmeler.
      if (luck !== 50)
        reads(person, day, ends + extra + spread(person, index, 5, 8));
    });
  }
  // A card nobody was given yet.
  for (const back of [6, 5, 4]) {
    const day = shiftDay(today, -back).split("-").reverse().join(".");
    lines.push(`40777;${day};08:02`, `40777;${day};17:04`);
  }
  const file = call<{ token: string; mapping: object }>("punches.import.read", {
    reader: gate,
    fileName: "ana-kapi.csv",
    bytes: bytesOf(lines),
  });
  call("punches.import.commit", {
    reader: gate,
    token: file.token,
    mapping: file.mapping,
  });
  const scan = (): void => {
    people.forEach(({ person: [, , , , isQr] }, person) => {
      if (isQr === true) call("punches.screen.scan", { code: cards[person] });
    });
  };
  for (const day of screened)
    for (const [minute, time] of [
      [476, "07:56"],
      [1024, "17:04"],
    ] as const)
      if (dayStart(day) + minute <= now) on(day, scan, time);
};

export type { SampleClock };
export { workforceSample };
