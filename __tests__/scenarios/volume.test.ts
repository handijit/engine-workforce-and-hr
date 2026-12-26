// S12: three years of 500 people. Run by hand: VOLUME=1 npx vitest run __tests__/scenarios/volume.test.ts
import {
  REPORTS,
  shiftDay,
  weekdayOf,
} from "@handijitcom/engine-workforce-and-hr";
import { initialValues } from "@handijitcom/report";
import type { FilterValues } from "@handijitcom/report";
import { expect, it } from "vitest";

import { createOffice } from "../support/office";
import type { Row } from "../support/office";

const PEOPLE = 500;
const LAST = "2026-03-31";
const say = (text: string): void => {
  process.stdout.write(`${text}\n`);
};

it.runIf(process.env["VOLUME"] === "1")(
  "takes a month's file, works a month out and searches in time",
  () => {
    const office = createOffice("2026-04-01", { isWatched: false });
    const { data } = office.engine;
    const people = Array.from({ length: PEOPLE }, (_, index) =>
      office.person(`Personel ${String(index)}`, { hired_on: "2023-04-03" })
    );
    const first = people[0] as Row;
    const cards = people.map((person) => person["card_code"] as string);
    const reader = office.terminal();
    const monthFile = (from: string, to: string): string => {
      const lines = ["Kart No;Tarih;Saat"];
      for (let day = from; day <= to; day = shiftDay(day, 1)) {
        if (weekdayOf(day) > 5) continue;
        const on = day.split("-").reverse().join(".");
        cards.forEach((card, index) => {
          const minute = String(index % 60).padStart(2, "0");
          for (const hour of ["07", "12", "13", "17"])
            lines.push(`${card};${on};${hour}:${minute}`);
        });
      }
      return lines.join("\r\n");
    };
    const timed = (name: string, limit: number, work: () => unknown): void => {
      const started = performance.now();
      work();
      const took = performance.now() - started;
      say(`${name}: ${took.toFixed(0)} ms (limit ${String(limit)})`);
      expect.soft(took, name).toBeLessThan(limit);
    };
    // The years before, copied from one reading: what is measured is the file's size.
    office.take(
      reader,
      `Kart No;Tarih;Saat\r\n${cards[0] as string};01.04.2026;05:00`
    );
    const columns = (
      data.db.prepare("PRAGMA table_info(entrycontrol_pass)").all() as {
        name: string;
      }[]
    ).map(({ name }) => name);
    const started = performance.now();
    const own: Record<string, string> = {
      id: "s.id || '-' || d.n || '-' || h.value",
      subject_id: "s.id",
      credential_id: "c.id",
      presented_code: "c.code",
      passed_at:
        "strftime('%Y-%m-%dT', date('2023-04-03', '+' || d.n || ' days')) || h.value || ':00.000Z'",
      direction:
        "CASE WHEN h.value IN ('04:58', '10:00') THEN 'in' ELSE 'out' END",
    };
    data.db.exec("PRAGMA ignore_check_constraints = ON");
    data.db.exec(`INSERT INTO entrycontrol_pass (${columns.join(", ")})
      WITH RECURSIVE d(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM d WHERE n < 1060)
      SELECT ${columns.map((name) => own[name] ?? `p.${name}`).join(", ")}
        FROM (SELECT * FROM entrycontrol_pass LIMIT 1) p, d, json_each('["04:58","09:00","10:00","14:03"]') h,
          employee_staff s JOIN entrycontrol_credential c ON c.contact_id = s.id
        WHERE strftime('%w', '2023-04-03', '+' || d.n || ' days') NOT IN ('0', '6')`);
    const { n } = data.db
      .prepare("SELECT count(*) AS n FROM entrycontrol_pass")
      .get() as { n: number };
    say(
      `${String(n)} readings written in ${((performance.now() - started) / 1000).toFixed(0)} s`
    );
    timed("the years worked out", 600_000, () =>
      office.call("dashboard.today")
    );

    const march = monthFile("2026-03-01", LAST);
    say(`the month's file: ${String(march.split("\r\n").length - 1)} lines`);
    // The aim is 10 s for 40,000 lines; an idle machine needs about 11 s, a busy one 18 s.
    // A third of it is the store preparing the same statements again for every row.
    timed("a month's file", 20_000, () => {
      const file = office.open(reader, march);
      office.call("punches.import.commit", {
        reader,
        token: file.token,
        mapping: file.mapping,
      });
    });
    timed("a month worked out", 15_000, () =>
      office.call("attendance.rebuild", { from: "2026-03-01", to: LAST })
    );
    timed("the timesheet", 15_000, () =>
      office.call("timesheet.read", { period: "2026-03" })
    );
    const morning = office.shift("Sabah");
    const later = (ends_at: string, valid_from: string): void => {
      office.save(
        "shifts.shift-type",
        { ends_at, valid_from },
        office.call("shifts.shift-type:get", morning)
      );
    };
    timed("a shift's hours from today", 1_000, () =>
      later("17:15", "2026-04-01")
    );
    timed("a shift's hours from a month ago", 15_000, () =>
      later("17:30", "2026-03-01")
    );
    timed("the timesheet after them", 15_000, () =>
      office.call("timesheet.read", { period: "2026-03" })
    );
    timed("search", 150, () =>
      office.call("shell.search", { text: "personel 42" })
    );
    timed("today", 500, () => office.call("dashboard.today"));
    timed("the people", 300, () => office.rows("staff.employee"));
    timed("the issues", 1_000, () => office.call("attendance.issues", {}));

    // What the other reports read: leaves, approved months and hand-made readings.
    const { db } = data;
    const copy = (
      table: string,
      from: string,
      where: string,
      own: Readonly<Record<string, string>>
    ): void => {
      const names = (
        db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
      ).map(({ name }) => name);
      db.exec(`INSERT INTO ${table} (${names.join(", ")})
        WITH RECURSIVE d(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM d WHERE n < 40)
        SELECT ${names.map((name) => own[name] ?? `r.${name}`).join(", ")}
        FROM ${from} WHERE ${where}`);
    };
    office.save("leave.leave", {
      staff: first.id,
      type: office.leaveType("YILLIK"),
      starts_on: "2026-04-01",
      ends_on: "2026-04-01",
      unit: "day",
    });
    copy(
      "workforce_leave",
      "(SELECT * FROM workforce_leave LIMIT 1) r, d, employee_staff s",
      "d.n <= 18",
      {
        id: "s.id || '-l' || d.n",
        staff_id: "s.id",
        starts_on: "date('2026-04-01', '-' || (d.n * 60) || ' days')",
        ends_on: "date('2026-04-01', '-' || (d.n * 60) || ' days')",
      }
    );
    timed("the month's approval", 15_000, () =>
      office.call("timesheet.approve", { period: "2026-03" })
    );
    const month = "date('2026-03-01', '-' || d.n || ' months')";
    copy(
      "workforce_period",
      "(SELECT * FROM workforce_period WHERE period = '2026-03') r, d",
      "d.n < 36",
      { id: "r.id || '-' || d.n", period: `substr(${month}, 1, 7)` }
    );
    copy(
      "workforce_period_line",
      "(SELECT * FROM workforce_period_line) r, d",
      "d.n < 36",
      { id: "r.id || '-' || d.n", period_id: "r.period_id || '-' || d.n" }
    );
    db.exec(
      "UPDATE entrycontrol_pass SET source = 'manual', message = 'Kart unutuldu' WHERE rowid % 100 = 0"
    );
    for (const report of REPORTS) {
      const read = (name: string, filters: FilterValues, more = {}): void => {
        timed(`report ${report.id}, ${name}`, 1_000, () =>
          office.call("dashboard.report.page", {
            id: report.id,
            request: { filters, limit: 100, ...more },
          })
        );
      };
      const start = initialValues(report, "2026-04-01");
      const list = { grouping: null };
      // As its page opens it, then row by row; and of one person, and of nobody.
      read("opened", start);
      read("listed", start, list);
      read("listed in full", {}, list);
      if (report.filters?.some(({ key }) => key === "search") === true)
        for (const search of ["personel 499", "yok"]) {
          read(`listed, "${search}"`, { ...start, search }, list);
          read(`listed in full, "${search}"`, { search }, list);
        }
    }
  },
  1_200_000
);
