// What a made-up agent filed for the made-up man (health.ts's), for the tests and the testing data: a skin-prick sheet
// from a made-up clinic, written as a real PDF (pdfFile.ts), with its controls, wheals, an unclear mark and a doctor's
// estimates of immunotherapy's chance written beside them; an immunotherapy recorded for the dust mites; and a made-up
// dosing sheet's photo (a one-pixel PNG) attached to it. Every value is invented; none is anyone's.

import { createHash } from "node:crypto";
import { join } from "node:path";
import { pdfFile } from "./pdfFile.ts";
import { FILED_EXPORTS, type Filed, type FiledResult } from "../server/filed.ts";
import type { PdfLine } from "../server/pdf.ts";

/** The made-up clinic. */
export const MADE_UP_CLINIC = "Sample Allergy Clinic";

/** The made-up sheet's day, and the folder it was filed in, from the archive's folder. */
export const MADE_UP_PRICK_DAY = "2025-06-10";
const FOLDER = join(FILED_EXPORTS, "2026-03-01", `${MADE_UP_PRICK_DAY}_Sample_Allergy_Clinic`);

/** The made-up skin-prick sheet and dosing sheet, from the archive's folder. */
export const MADE_UP_FILED_FILES = { sheet: join(FOLDER, "Skin prick test.pdf"), dosing: join(FILED_EXPORTS, "2026-03-01", "2025-10-02_Sample_Allergy_Clinic", "dosing sheet.png") };

/** The made-up sheet's rows: test, printed name, wheal (or a mark), and what is written beside it. */
const ROWS: Array<{ test: string; printed: string; value?: number; text?: string; uncertain?: string; immunotherapy?: number; note?: string }> = [
  { test: "spt-histamine", printed: "Histamine", value: 6 },
  { test: "spt-negative", printed: "Negative control", value: 0 },
  { test: "spt-rye-grass", printed: "Perennial rye", value: 7, immunotherapy: 80 },
  { test: "spt-timothy-grass", printed: "Timothy", value: 5, immunotherapy: 80 },
  { test: "spt-birch", printed: "Birch", text: "NA", uncertain: "hand-written mark, unclear: NA or a number" },
  { test: "spt-dust-mite", printed: "European dust mite", value: 9, immunotherapy: 60 },
  { test: "spt-cat", printed: "Cat", value: 2 },
  { test: "spt-dog", printed: "Dog", value: 0, note: "a crossed-out mark beside it" },
];

/** The made-up sheet's one page, as the clinic lays it out. */
export function madeUpPrickSheet(): PdfLine[][] {
  return [
    [
      [[MADE_UP_CLINIC, 62]],
      [["Skin prick test", 62], ["Date: 10/06/2025", 380]],
      [["Allergen", 62], ["Wheal (mm)", 300]],
      ...ROWS.map((row): PdfLine => [[row.printed, 62], [String(row.value ?? row.text), 300]]),
      [["Consent: Y   Antihistamines < 48 hrs: N", 62]],
    ],
  ];
}

/** A one-pixel PNG, the made-up dosing sheet's photo. */
export const MADE_UP_DOSING_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==", "base64");

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** The made-up agent's filed.json: the sheet (#1), its results (#2 on), the immunotherapy and the dosing sheet attached to it. */
export function madeUpFiled(): Filed {
  const stamp = { by: "sample-agent", at: "2026-03-01T09:00:00.000Z" };
  const results: FiledResult[] = ROWS.map((row, i) => ({
    id: 2 + i,
    document: 1,
    test: row.test,
    printed: row.printed,
    date: MADE_UP_PRICK_DAY,
    value: row.value ?? null,
    qualifier: null,
    text: row.text ?? null,
    unit: row.value === undefined ? null : "mm",
    reference: null,
    note: row.note ?? null,
    page: null,
    uncertain: row.uncertain ?? null,
    immunotherapy: row.immunotherapy ?? null,
    ...stamp,
  }));
  const treatment = 2 + ROWS.length;
  return {
    version: 1,
    next: treatment + 3,
    documents: [
      { id: 1, file: MADE_UP_FILED_FILES.sheet, source: MADE_UP_CLINIC, date: MADE_UP_PRICK_DAY, kind: "test", original: "Skin prick test.pdf", sha256: sha256(pdfFile(madeUpPrickSheet())), notes: "Consent: Y. Antihistamines in the 48 hours before: N.", ...stamp },
      { id: treatment + 1, file: MADE_UP_FILED_FILES.dosing, source: MADE_UP_CLINIC, date: "2025-10-02", kind: "treatment", original: "dosing sheet.png", sha256: sha256(MADE_UP_DOSING_PNG), notes: null, ...stamp },
    ],
    results,
    treatments: [{ id: treatment, system: "allergy", tests: ["spt-dust-mite", "ige-dust-mite"], what: "Sample immunotherapy, dust mite", since: "2025-09", ...stamp }],
    attachments: [{ id: treatment + 2, document: treatment + 1, to: treatment, ...stamp }],
  };
}
