/** What a state's colour says (TASARIM.md section 4): the word beside it always says it too. */
type Tone = "danger" | "info" | "neutral" | "success" | "warning";

/** A value of a list with the word the user reads. */
type Choice = { readonly value: string; readonly label: string };

export type { Choice, Tone };
