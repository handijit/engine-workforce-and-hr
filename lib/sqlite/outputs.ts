import type { DocumentCompany } from "@handijitcom/document-theme";
import {
  DAY_LIST,
  DAY_STATES,
  dayOf,
  dayText,
  DOCUMENT_RULES,
  durationText,
  ISSUES,
  LEAVE,
  LEAVE_FORM,
  LEAVE_TYPE,
  minuteOf,
  OUTPUT_NAMES,
  periodDays,
  periodTotals,
  PRIVACY_NOTICE,
  PURGE_REPORT,
  QR_CARD,
  QR_CARD_SHEET,
  shiftDay,
  STAFF_MONTH,
  TIMESHEET,
  timeOf,
  workforceError,
} from "@handijitcom/engine-workforce-and-hr";
import type { OutputCode } from "@handijitcom/engine-workforce-and-hr";
import { createStore } from "@handijitcom/data/sqlite";
import { z } from "zod";

import { readDays } from "./day-view";
import type { DayView } from "./day-view";
import { day, id, period } from "./input";
import { readBalance } from "./modules/leave";
import type { LeaveBalance } from "./modules/leave";
import { activeCards, needStaff } from "./modules/staff";
import { readTimesheet } from "./modules/timesheet";
import { periodText } from "./periods";
import { readPlans } from "./planner";
import { WORKFORCE_TABLE } from "./schema";
import { timesheetTable } from "./timesheet-table";
import type { WorkforceWorld } from "./world";

const read = <T>(schema: z.ZodType<T>, given: unknown): T => {
  const result = schema.safeParse(given);
  if (result.success) return result.data;
  const [issue] = result.error.issues;
  throw workforceError(
    "INVALID",
    (issue as z.core.$ZodIssue).message,
    (issue as z.core.$ZodIssue).path.join(".")
  );
};

const labelOf = (
  choices: readonly { readonly value: string; readonly label: string }[],
  value: string
): string =>
  (choices.find((each) => each.value === value) as { label: string }).label;

const clockText = (instant: string | null): string =>
  instant === null ? "–" : timeOf(minuteOf(instant));

const minutesText = (minutes: number): string =>
  minutes === 0 ? "–" : durationText(minutes);

/** A day's state with what happened besides, in words. */
const stateText = ({ issues, lateMin, state }: DayView): string =>
  [
    labelOf(DAY_STATES, state),
    ...(state === "late" || lateMin === 0 ? [] : ["geç geldi"]),
    ...issues
      .filter((issue) => issue !== "single_punch")
      .map((issue) => labelOf(ISSUES, issue).toLocaleLowerCase("tr")),
  ].join(", ");

const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"] as const;
const weekdayText = (on: string): string =>
  WEEKDAYS[(new Date(`${on}T00:00:00Z`).getUTCDay() + 6) % 7] as string;

const document = (code: OutputCode, subtitle = "") => ({
  title: OUTPUT_NAMES[code] as string,
  subtitle,
});

const cells = (row: readonly (string | number | null)[]) => ({
  cells: row.map((cell) => String(cell ?? "")),
});

/** The engine's printed outputs (engine document section 6.3). */
const registerOutputs = (world: WorkforceWorld): void => {
  const { clock, data, outputs, record } = world;

  const personOf = (staffId: string) => {
    const person = needStaff(world, staffId);
    const department =
      person.departmentId === null
        ? ""
        : world.services.employee.departments.get(person.departmentId)?.name;
    return {
      name: person.name,
      code: person.code,
      department,
      hiredOn: dayText(person.hiredOn as string),
    };
  };

  outputs.register({
    code: "timesheet",
    layouts: { "A4-landscape": TIMESHEET },
    choices: DOCUMENT_RULES.timesheet,
    title: (month) =>
      `${OUTPUT_NAMES["timesheet"] as string} · ${periodText(month)}`,
    data: (month, company) => {
      const sheet = readTimesheet(world, read(period, month));
      const { columns, rows } = timesheetTable(sheet, "paper");
      return {
        company,
        document: document(
          "timesheet",
          sheet.approvedAt === null
            ? `${sheet.title} · onaylanmadı`
            : sheet.title
        ),
        columns: columns.map(({ header }) => header),
        rows: rows.map((row) => cells(row as (string | number | null)[])),
        legend: [
          "X çalıştı",
          "H hafta tatili",
          "G genel tatil",
          "D devamsız",
          ...sheet.letters.map(
            ({ letter, name }) => `${letter} ${name.toLocaleLowerCase("tr")}`
          ),
        ].join(" · "),
        approvedOn:
          sheet.approvedAt === null
            ? ""
            : dayText(dayOf(minuteOf(sheet.approvedAt))),
      };
    },
    excel: (month) => ({
      fileName: `puantaj-${month}.xlsx`,
      tables: [
        timesheetTable(readTimesheet(world, read(period, month)), "file"),
      ],
    }),
    // An approval's sheet is what was signed; a new approval has its own.
    frozen: (month) => {
      const { approvalNo, approvedAt } = readTimesheet(world, month);
      return approvedAt === null ? false : String(approvalNo);
    },
  });

  outputs.register({
    code: "staff-month",
    layouts: { A4: STAFF_MONTH },
    title: (staffId, params) =>
      `${periodText(read(z.object({ period }), params).period)} · ${needStaff(world, staffId).name}`,
    data: (staffId, company, params) => {
      const { period: month } = read(z.object({ period }), params);
      const { from, to } = periodDays(month);
      const days = readDays(world, "d.staff_id = ? AND d.day BETWEEN ? AND ?", [
        staffId,
        from,
        to,
      ]).filter(({ status }) => status !== "not_employed");
      const totals = periodTotals(
        days.map((row) => ({ ...row, overtimeMin: row.countedOvertimeMin }))
      );
      return {
        company,
        document: document("staff-month", periodText(month)),
        person: personOf(staffId),
        columns: [
          "Gün",
          "",
          "Vardiya",
          "Giriş",
          "Çıkış",
          "Çalışma",
          "Fazla",
          "Geç",
          "Durum",
        ],
        rows: days.map((row) =>
          cells([
            dayText(row.day),
            weekdayText(row.day),
            row.shift ?? "–",
            clockText(row.firstIn),
            clockText(row.lastOut),
            minutesText(row.workedMin),
            minutesText(row.countedOvertimeMin),
            minutesText(row.lateMin),
            stateText(row),
          ])
        ),
        summary: `Çalıştığı gün ${String(totals.workedDays)} · Çalışma ${durationText(totals.workedMin)} · Fazla çalışma ${durationText(totals.overtimeMin)} · Tatilde çalışma ${durationText(totals.holidayWorkMin)} · Devamsız ${String(totals.absent)} gün`,
      };
    },
  });

  outputs.register({
    code: "day-list",
    layouts: { A4: DAY_LIST },
    data: (on, company, params) => {
      const { department } = read(
        z.object({ department: id.nullable().default(null) }),
        params
      );
      const rows = readDays(
        world,
        "d.day = ? AND (? IS NULL OR s.department_id = ?)",
        [read(day, on), department, department]
      ).filter(({ state }) => state !== "not_employed");
      const count = (states: readonly string[]): string =>
        String(rows.filter(({ state }) => states.includes(state)).length);
      return {
        company,
        document: document("day-list", `${dayText(on)} ${weekdayText(on)}`),
        columns: [
          "Sicil no",
          "Ad soyad",
          "Departman",
          "Vardiya",
          "Giriş",
          "Çıkış",
          "Durum",
        ],
        rows: rows.map((row) =>
          cells([
            row.code,
            row.name,
            row.department,
            row.shift ?? "–",
            clockText(row.firstIn),
            clockText(row.lastOut),
            stateText(row),
          ])
        ),
        summary: `Toplam ${String(rows.length)} kişi · Gelen ${String(
          rows.filter((row) => row.firstIn !== null || row.lastOut !== null)
            .length
        )} · Gelmeyen ${count(["absent"])} · İzinli ${count(["leave"])}`,
      };
    },
  });

  /** The first day after a leave the person's pattern has work on. */
  const backOn = (staffId: string, endsOn: string): string => {
    const plans = readPlans(data);
    const { planOf } = plans.of(staffId);
    let on = shiftDay(endsOn, 1);
    for (let step = 0; step < 31; step += 1) {
      const holiday = plans.holidayOf(on);
      if (
        planOf(on).kind !== "off" &&
        (holiday === null || holiday.kind === "half_day")
      )
        return on;
      on = shiftDay(on, 1);
    }
    return shiftDay(endsOn, 1);
  };

  outputs.register({
    code: "leave-form",
    layouts: { A4: LEAVE_FORM },
    title: (_leaveId, _params, { person }) =>
      `${OUTPUT_NAMES["leave-form"] as string} · ${(person as { name: string }).name}`,
    data: (leaveId, company) => {
      const leave = record(LEAVE.id).get(leaveId);
      if (leave === null) throw workforceError("NOT_FOUND", "İzin bulunamadı.");
      const staffId = leave["staff"] as string;
      const isHour = leave["unit"] === "hour";
      const isAnnual =
        record(LEAVE_TYPE.id).get(leave["type"] as string)?.["annual"] === true;
      const balance = readBalance(world, staffId) as LeaveBalance;
      const days = leave["work_days"] as number;
      const hours = isHour
        ? ` ${leave["from_time"] as string}–${leave["to_time"] as string}`
        : "";
      return {
        company,
        document: document("leave-form", dayText(clock.today())),
        person: personOf(staffId),
        leave: {
          type: leave["type_name"],
          from: `${dayText(leave["starts_on"] as string)}${hours}`,
          to: dayText(leave["ends_on"] as string),
          length: isHour
            ? durationText(leave["minutes"] as number)
            : `${String(days)} iş günü`,
          back: isHour
            ? dayText(leave["ends_on"] as string)
            : dayText(backOn(staffId, leave["ends_on"] as string)),
          note: leave["note"] ?? "",
        },
        isAnnual: isAnnual,
        balance: {
          right: balance.right,
          used: balance.used - days,
          left: balance.left,
        },
      };
    },
  });

  outputs.register({
    code: "qr-card",
    layouts: { "card-cr80": QR_CARD, A4: QR_CARD_SHEET },
    // The record is one person, or several joined with commas: a sheet holds ten cards.
    data: (staffIds, company) => ({
      company,
      cards: staffIds.split(",").map((staffId, index) => {
        const { code, department, name } = personOf(staffId);
        const card = activeCards(world, staffId).find(
          ({ kind }) => kind === "qr"
        );
        if (card === undefined)
          throw workforceError(
            "INVALID",
            `${name} için QR kodu yok; önce QR verin.`
          );
        return { name, code, department, qr: card.code, isNext: index > 0 };
      }),
    }),
  });

  /** Who is responsible for the data, as the notice names them; an empty part is not printed. */
  const controllerOf = ({
    address,
    legalName,
    name,
    phone,
  }: DocumentCompany): string => {
    if (!address)
      throw workforceError(
        "INVALID",
        "Aydınlatma metninde firmanın adresi yazar; Ayarlar › Firma'dan doldurun."
      );
    return [legalName || name, address, phone].filter(Boolean).join(", ");
  };
  outputs.register({
    code: "privacy-notice",
    layouts: { A4: PRIVACY_NOTICE },
    choices: DOCUMENT_RULES["privacy-notice"],
    title: (staffId) =>
      `${OUTPUT_NAMES["privacy-notice"] as string} · ${needStaff(world, staffId).name}`,
    data: (staffId, company) => ({
      company,
      document: {
        title: "Kişisel verileriniz hakkında bilgilendirme",
        subtitle: "",
      },
      controller: controllerOf(company),
      person: personOf(staffId),
      today: dayText(clock.today()),
    }),
  });

  outputs.register({
    code: "purge-report",
    layouts: { A4: PURGE_REPORT },
    data: (purgeId, company) => {
      const purge = createStore(data, WORKFORCE_TABLE.purge).get(purgeId);
      if (purge === undefined)
        throw workforceError("NOT_FOUND", "Tutanak bulunamadı.");
      return {
        company,
        document: document("purge-report"),
        number: purgeId.slice(-12).toUpperCase(),
        purgedOn: dayText(dayOf(minuteOf(purge["purged_at"] as string))),
        from: dayText(purge["from_day"] as string),
        to: dayText(purge["to_day"] as string),
        count: purge["passes"],
        months: purge["retention_months"],
      };
    },
    frozen: () => true,
  });
};

export { registerOutputs };
