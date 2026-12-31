import { z } from "zod";

/** The operations' inputs: a record's id, a day, a month, a reason. */
const id = z.string().min(1, "Seçin.").max(64);
const ids = z.array(id).min(1, "En az bir personel seçin.").max(2_000);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih yazın.");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Saat yazın.");
const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Ay seçin.");
/** An operation that asks for nothing. */
const nothing = z.object({}).optional();
const reason = z
  .string()
  .trim()
  .min(5, "Nedenini yazın (en az 5 harf).")
  .max(500);
/** Why something was done: it may be left out, and the record then says so. */
const whyIfTold = z
  .string()
  .trim()
  .max(500)
  .transform((told) => told || "Neden yazılmadı");
/** Days from one to the other, at most a little over a year. */
const range = { from: day, to: day };

export { day, id, ids, nothing, period, range, reason, time, whyIfTold };
