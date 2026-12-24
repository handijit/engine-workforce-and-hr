// A list longer than a screen draws keeps its true count, is read to its last row and is searched
// whole: more rows than any fixed limit are written, and the oldest of them is reached.
import { expect, it } from "vitest";

import { createOffice, line } from "../support/office";

type Part<Row> = { readonly rows: readonly Row[]; readonly total: number };
const DAY = "2026-04-01";

it("reaches the oldest taken file and takes it back", () => {
  const office = createOffice("2026-04-01", { isWatched: false });
  const { call, person, take, terminal } = office;
  const staff = person("Ayşe");
  const reader = terminal();
  office.at("2026-07-20", "12:00");
  const first = take(
    reader,
    line(staff["card_code"], DAY, "08:00", "17:00"),
    "ilk.csv"
  );
  for (let index = 0; index < 70; index += 1)
    take(
      reader,
      line(
        staff["card_code"],
        "2026-04-02",
        `10:${String(index % 60).padStart(2, "0")}`,
        `${String(11 + Math.floor(index / 60))}:${String(index % 60).padStart(2, "0")}`
      ),
      `sonra-${String(index)}.csv`
    );
  const files = (offset: number) =>
    call<Part<{ id: string; fileName: string }>>("punches.import.list", {
      offset,
      limit: 50,
    });
  expect(files(0)).toMatchObject({ total: 71 });
  expect(files(0).rows).toHaveLength(50);
  expect(files(50).rows.at(-1)).toMatchObject({
    id: first.id,
    fileName: "ilk.csv",
  });
  expect(call("punches.import.undo", { id: first.id })).toEqual({ undone: 2 });
  expect(files(50)).toMatchObject({ total: 70 });
});

it("counts every card nobody holds", () => {
  const office = createOffice("2026-04-01", { isWatched: false });
  const { call, take, terminal } = office;
  office.at("2026-04-02", "12:00");
  const count = 620;
  const reader = terminal();
  const lines = Array.from({ length: count }, (_, index) =>
    line(`T${String(5_000 + index)}`, DAY, "08:00")
  ).flat();
  const { mapping, token } = office.open(reader, lines);
  const seen = call<{ unknownCodeCount: number; unknownCodes: unknown[] }>(
    "punches.import.preview",
    { reader, token, mapping }
  );
  expect(seen.unknownCodeCount).toBe(count);
  expect(seen.unknownCodes).toHaveLength(count);
  take(reader, lines);
  // The same card in another spelling is one card.
  take(reader, [
    ...line("t5000", DAY, "07:00", "17:00"),
    ...line("t5001", DAY, "16:00"),
  ]);
  const cards = call<{ code: string; count: number }[]>("punches.unknown.list");
  expect(cards).toHaveLength(count);
  const at = (time: string) =>
    new Date(`${DAY}T${time}:00+03:00`).toISOString();
  // From its first reading to its last, whichever spelling each came in.
  expect(cards.slice(0, 2)).toMatchObject([
    {
      code: "t5000",
      count: 3,
      firstAt: at("07:00"),
      lastAt: at("17:00"),
      readers: "Kapı",
    },
    { code: "t5001", count: 2, firstAt: at("08:00"), lastAt: at("16:00") },
  ]);
  expect(
    call<{ items: { group: string; title: string }[] }>(
      "dashboard.today"
    ).items.find(({ group }) => group === "unknown")
  ).toMatchObject({ title: `${String(count)} tanınmayan kart` });
});

it("searches every day that waits, not the first of them", () => {
  const office = createOffice("2026-04-01", { isWatched: false });
  const { call, person, take, terminal } = office;
  const reader = terminal();
  const people = Array.from({ length: 30 }, (_, index) =>
    person(`Personel ${String(index)}`)
  );
  const last = person("Zeynep Öz");
  office.at("2026-05-10", "12:00");
  const days = Array.from(
    { length: 20 },
    (_, index) => `2026-04-${String(index + 2).padStart(2, "0")}`
  );
  take(reader, [
    ...people.flatMap((each) =>
      days.flatMap((day) => line(each["card_code"], day, "08:00"))
    ),
    ...line(last["card_code"], DAY, "08:00"),
  ]);
  const issues = (input: object) =>
    call<Part<{ name: string }> & { counts: Record<string, number> }>(
      "attendance.issues",
      input
    );
  const first = issues({ limit: 500 });
  expect(first.total).toBe(601);
  expect(first.rows.map(({ name }) => name)).not.toContain("Zeynep Öz");
  expect(issues({ limit: 500, offset: 500 }).rows.at(-1)).toMatchObject({
    name: "Zeynep Öz",
  });
  for (const search of ["zeynep", "oz"])
    expect(issues({ search })).toMatchObject({
      total: 1,
      counts: { all: 1, single_punch: 1 },
      rows: [{ name: "Zeynep Öz" }],
    });
  expect(issues({ search: "kimse" }).total).toBe(0);
});
