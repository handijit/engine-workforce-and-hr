import type { JsonValue } from "@handijitcom/data";

/** A ready text of Ayarlar › Mesaj metinleri, in app-kit's `MessageTextDefinition` shape. */
type MessageText = {
  readonly kind: string;
  readonly label: string;
  readonly setting: string;
  readonly marks: readonly string[];
};

/** The engine has no ready message: nobody outside the business is written to. */
const MESSAGE_TEXTS: readonly MessageText[] = Object.freeze([]);

/** Every setting's value until the user changes it. */
const SETTING_DEFAULTS = Object.freeze({
  /** A second reading of a person at the same reader within these minutes does not count. */
  "punches.dedupMinutes": 2,
  /** Overtime counts in the timesheet only after it is approved. */
  "attendance.overtimeNeedsApproval": false,
  "attendance.nightStart": "20:00",
  "attendance.nightEnd": "06:00",
  /** How long a reading is kept, in months. */
  "consent.retentionMonths": 24,
  /** A reader that brought nothing for these hours is told on Bugün. */
  "devices.silentHours": 24,
} as const satisfies Readonly<Record<string, JsonValue>>);

type SettingKey = keyof typeof SETTING_DEFAULTS;

export type { MessageText, SettingKey };
export { MESSAGE_TEXTS, SETTING_DEFAULTS };
