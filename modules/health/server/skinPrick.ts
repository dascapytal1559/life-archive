// Skin-prick tests read against their own sheet (catalogue.ts's `prick` tests; ranges.ts's skinPrick, the BSACI
// procedure's reading): each wheal is judged against the controls pricked beside it, on the same sheet (one clinic's
// document of one day), never against another day's. ranges.ts holds each line for a negative control of 0 mm; here it
// moves by the negative control's wheal on the result's sheet (a wheal there is dermographism, and the rest are read
// less it), and an allergen is not read at all when its sheet has no controls, or its histamine control made no wheal
// larger than the negative's (the sheet is invalid: an antihistamine may have been taken). A control written as a mark
// of no wheal ("–", "Neg"), or as under a number ("<1"), made none.

import { testOf, type TestDef } from "./catalogue.ts";
import type { Authority, Band } from "./ranges.ts";
import { fileOf, type Reading } from "./store.ts";

/** Whether two results are on one sheet: one lab's, of one day, from one document. */
export function sameSheet(a: Reading, b: Reading): boolean {
  return a.lab === b.lab && a.date === b.date && fileOf(a.sources[0]) === fileOf(b.sources[0]);
}

/** A band moved up by `by` mm: its limits, where it has them. */
function moved(band: Band, by: number): Band {
  return { ...band, ...(band.low === undefined ? {} : { low: band.low + by }), ...(band.high === undefined ? {} : { high: band.high + by }) };
}

/** The marks a sheet writes for a control that made no wheal. */
const NO_WHEAL = new Set(["–", "-", "—", "0", "neg", "negative", "nil"]);

/**
 * A control's wheal in mm, as the line is set by it: its number; none (0 mm) for a mark of no wheal ("–", "Neg") or for
 * a wheal printed as under a number ("<1"); undefined for anything else, which is not read.
 */
function whealOf(control: Reading): number | undefined {
  if (control.value !== null) return control.qualifier === "<" ? 0 : control.value;
  return control.text !== null && NO_WHEAL.has(control.text.trim().toLowerCase()) ? 0 : undefined;
}

/** A control as its sheet printed it. */
const printedAs = (control: Reading): string => (control.value !== null ? `${control.qualifier ?? ""}${control.value} mm` : `"${control.text}"`);

/**
 * The authority `reading` of `test` is judged by on its sheet, among `readings` (every result, its sheet's controls
 * among them): `authority` itself for any other test and for the negative control; for the histamine control and an
 * allergen, its line moved by the negative control's wheal, with the sheet's controls named in its note; none, and
 * why, when the sheet cannot be read.
 */
export function onItsSheet(reading: Reading, test: TestDef | undefined, authority: Authority | undefined, readings: readonly Reading[]): Authority | undefined {
  if (!test?.prick || test.prick === "negative" || !authority || "none" in authority) return authority;
  const control = (kind: "positive" | "negative") => readings.find((r) => testOf(r.test)?.prick === kind && sameSheet(r, reading) && whealOf(r) !== undefined);
  const negative = control("negative");
  if (!negative) return { none: "No negative control was transcribed from the same sheet, and a skin-prick wheal is read against it." };
  const histamine = control("positive");
  const baseline = whealOf(negative)!;
  if (test.prick === "allergen") {
    if (!histamine) return { none: "No histamine control was transcribed from the same sheet, so whether the skin could react is not known." };
    if (whealOf(histamine)! <= baseline) return { none: `The histamine control on the same sheet (${printedAs(histamine)}) made no wheal larger than the negative control's (${printedAs(negative)}), so the sheet is invalid: an antihistamine may have been taken.` };
  }
  const controls = [`negative ${printedAs(negative)}`, ...(histamine ? [`histamine ${printedAs(histamine)}`] : [])].join(", ");
  return { ...authority, bands: authority.bands.map((band) => moved(band, baseline)), note: `${authority.note ?? ""} This sheet's controls: ${controls}.`.trim() };
}
