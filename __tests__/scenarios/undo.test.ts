// "Geri al" beside a done message keeps its word: every operation that says what it is called when
// taken back is done here on a worked month and taken back, and the plan, the days, the cards and
// the people are as they were. What closes a month or deletes for good says no such name, and its
// screen offers no "Geri al".
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { DOCUMENT_CHOICE_CHANNELS } from "@handijitcom/doc-template/sqlite";
import { expect, it } from "vitest";

import { createOffice, line } from "../support/office";

const DAY = "2026-04-01";
const MONTH = "2026-04";

const createWorked = () => {
  const office = createOffice();
  const { person, rows, save, take, terminal } = office;
  const staff = person("Ayşe");
  const other = save("shifts.schedule", {
    name: "Akşam düzeni",
    cycle_days: 1,
    anchor_on: DAY,
    days: [{ shift: office.shift("Akşam") }],
  }).id;
  const reader = terminal();
  office.at("2026-04-03", "12:00");
  take(reader, [
    ...line(staff["card_code"], DAY, "08:00", "20:30"),
    ...line(staff["card_code"], "2026-04-02", "08:00"),
  ]);
  const card = rows("staff.credential").find((row) => row["staff"] === staff.id)
    ?.id as string;
  return { ...office, staff: staff.id, other, card };
};
type Worked = ReturnType<typeof createWorked>;

const BOOKKEEPING = new Set(["version", "updated_at"]);
const plain = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value, (key, each: unknown) =>
      BOOKKEEPING.has(key) ? undefined : each
    )
  );
/** All that a screen of the month reads. */
const seen = ({ call, day, rows, staff }: Worked): unknown =>
  plain({
    days: [DAY, "2026-04-02", "2026-04-03"].map((on) => day(staff, on)),
    plan: call("shifts.plan", { period: MONTH }),
    people: rows("staff.employee"),
    cards: rows("staff.credential"),
    holidays: rows("shifts.holiday"),
    notices: call("consent.status"),
    sheet: call("timesheet.read", { period: MONTH }),
    choices: call(DOCUMENT_CHOICE_CHANNELS.get),
  });

const leave = ({ call, staff }: Worked): unknown =>
  call("staff.leave", { staff, leftOn: "2026-04-02" });

const CASES: Readonly<
  Record<
    string,
    {
      readonly before?: (office: Worked) => unknown;
      readonly run: (office: Worked) => unknown;
    }
  >
> = {
  "core.rules.save": {
    run: ({ call }) =>
      call("core.rules.save", {
        from: DAY,
        rules: [
          { key: "attendance.nightStart", value: "19:00" },
          { key: "attendance.overtimeNeedsApproval", value: true },
        ],
      }),
  },
  [DOCUMENT_CHOICE_CHANNELS.save]: {
    run: ({ call }) =>
      call(DOCUMENT_CHOICE_CHANNELS.save, {
        phone: false,
        note: "Teşekkürler",
      }),
  },
  "attendance.issues.accept": {
    run: ({ call, day, staff }) =>
      call("attendance.issues.accept", {
        staff,
        day: "2026-04-02",
        issues: day(staff, "2026-04-02")["open"],
        reason: "Çıkışı unuttu",
      }),
  },
  "attendance.overtime.approve": {
    run: ({ call, staff }) =>
      call("attendance.overtime.approve", { staff, day: DAY, minutes: 30 }),
  },
  "consent.notice.record": {
    run: ({ call, staff }) =>
      call("consent.notice.record", { staff: [staff], givenOn: DAY }),
  },
  "shifts.assign": {
    run: ({ call, other, staff }) =>
      call("shifts.assign", { staff: [staff], schedule: other, startsOn: DAY }),
  },
  "shifts.holidays.accept": {
    run: ({ call }) =>
      call("shifts.holidays.accept", { year: 2026, days: ["2026-04-23"] }),
  },
  "shifts.override": {
    run: ({ call, staff }) =>
      call("shifts.override", {
        staff: [staff],
        from: DAY,
        to: "2026-04-02",
        shiftType: null,
      }),
  },
  "staff.credential.issue": {
    run: ({ call, staff }) =>
      call("staff.credential.issue", { staff, kind: "card", code: "7001" }),
  },
  "staff.credential.replace": {
    run: ({ call, card }) =>
      call("staff.credential.replace", {
        id: card,
        reason: "lost",
        code: "7002",
      }),
  },
  "staff.credential.stop": {
    run: ({ call, card }) => call("staff.credential.stop", { id: card }),
  },
  "staff.leave": { run: leave },
  "staff.return": {
    before: leave,
    run: ({ call, staff }) =>
      call("staff.return", { staff, hiredOn: "2026-04-03" }),
  },
};

it.each(Object.entries(CASES))("%s is taken back", (_, { before, run }) => {
  const office = createWorked();
  before?.(office);
  const was = seen(office);
  run(office);
  expect(seen(office)).not.toEqual(was);
  office.undo();
  expect(seen(office)).toEqual(was);
});

it("takes back its own act and no later one", () => {
  const office = createWorked();
  const { call, card, refusal, rows, staff } = office;
  call("staff.credential.stop", { id: card });
  const { step } = call<{ step: number }>("core.undo.peek");
  // Written after it, with no "Geri al" of its own: both stay.
  office.person("Berk");
  const both = seen(office);
  expect(refusal("core.undo", { step })).toBe("WRONG_STATUS");
  expect(refusal("core.undo")).toBe("INVALID");
  expect(seen(office)).toEqual(both);

  // The refusal cost the later act nothing, and once that is taken back the first can be.
  office.undo();
  expect(rows("staff.employee")).toHaveLength(1);
  call("core.undo", { step });
  expect(rows("staff.credential")).toMatchObject([{ state: "active" }]);

  // A reading is no step: what was done before it goes back and the reading stays.
  call("staff.credential.stop", { id: card });
  call("punches.manual.add", {
    staff,
    day: "2026-04-02",
    time: "17:00",
    way: "out",
    reason: "Kartını unuttu",
  });
  const day = plain(office.day(staff, "2026-04-02"));
  office.undo();
  expect(rows("staff.credential")).toMatchObject([{ state: "active" }]);
  expect(plain(office.day(staff, "2026-04-02"))).toEqual(day);
});

it("of a file takes back that file's readings and nothing written after it", () => {
  const office = createWorked();
  const { call, take, terminal } = office;
  const files = () =>
    call<{ rows: { id: string }[] }>("punches.import.list", {}).rows;
  const [first] = files();
  const berk = office.person("Berk");
  take(terminal("Arka kapı"), line(berk["card_code"], DAY, "09:00", "18:00"));
  const after = plain(office.day(berk.id, DAY));
  expect(call("punches.import.undo", { id: first?.id })).toEqual({ undone: 3 });
  expect(office.day(office.staff, DAY)["workedMin"]).toBe(0);
  expect(plain(office.day(berk.id, DAY))).toEqual(after);
  expect(files()).toHaveLength(1);
});

const LIB = resolve(import.meta.dirname, "../../lib");
/** The sources under a folder of the engine. */
const sourcesIn = (folder: string): readonly string[] =>
  readdirSync(resolve(LIB, folder), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => readFileSync(resolve(LIB, folder, file), "utf8"));

it("is tried above for every operation that can be, and offered for no other", () => {
  const named = sourcesIn("sqlite/modules").flatMap((source) =>
    source
      .replaceAll(
        "[DOCUMENT_CHOICE_CHANNELS.save]",
        `"${DOCUMENT_CHOICE_CHANNELS.save}"`
      )
      .split(/\n {4,6}(?="[\w.-]+": operation\()/)
      .filter((part) => /\n {6,8}undo: "/.test(part))
      .map((part) => part.slice(1, part.indexOf('"', 1)))
  );
  expect(named.sort()).toEqual(Object.keys(CASES).sort());

  // The channels named before each offer, back to where its call begins.
  const offered = sourcesIn("react").flatMap((source) =>
    source
      .split(/\b(?:ask|run)\(/)
      .slice(1)
      .map((part) => part.split(/\);/)[0] ?? "")
      .filter((part) => part.includes("onUndone"))
      .map((part) =>
        [...part.matchAll(/"([a-z]+(?:\.[a-z]+)+)"/g)].map(([, name]) => name)
      )
  );
  expect(offered.length).toBeGreaterThan(9);
  expect(offered.filter((channels) => channels.length === 0)).toEqual([]);
  expect(
    offered.flat().filter((channel) => !((channel as string) in CASES))
  ).toEqual([]);
});
