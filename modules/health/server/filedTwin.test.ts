// A PDF filed by an agent and the same bytes in a health export are one document, whichever came first (filed.ts's
// readTwin when it is filed second, import.ts's "twin" when it is exported second): its results reach the record once,
// from the filed copy. Made-up PDFs only (their bytes are words); an export that differs by a byte imports as ever.

import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { madeUpByHand, madeUpReports } from "../fixtures/health.ts";
import { addResults, fileDocument, FilingRefused, readFiled, removeFiled, type DocumentAsk } from "./filed.ts";
import { importAgainForRemoved, importHealth } from "./import.ts";
import { healthAnswer } from "./judge.ts";
import type { PdfLine } from "./pdf.ts";
import { healthDir, readImported, writeImported } from "./store.ts";

const [report] = madeUpReports();
const SAME = Buffer.from("made-up: the same lab report, exactly");
const DIFFERENT = Buffer.from("made-up: the same lab report, exactly!");

let dataDir: string;
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "health-filed-twin-"));
  await mkdir(healthDir(dataDir), { recursive: true });
});
afterEach(() => rm(dataDir, { recursive: true, force: true }));

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** Puts `bytes` in the export at `report.file`, which the made-up reader reads as that made-up report. */
async function exportIt(bytes: Buffer): Promise<void> {
  await mkdir(dirname(join(dataDir, report.file)), { recursive: true });
  await writeFile(join(dataDir, report.file), bytes);
}

const reader = async (paths: readonly string[]) => new Map<string, PdfLine[][]>(paths.map((path) => [path, report.pages]));
const importNow = async () => importHealth({ dataDir, byHand: madeUpByHand(), filed: await readFiled(dataDir), read: reader, now: new Date("2026-11-17T00:00:00Z") });

const ask = (bytes: Buffer): DocumentAsk => ({
  read: { bytes, original: "Downloaded report.pdf", sha256: sha256(bytes) },
  source: "Sample Pathology",
  date: "2022-08-10",
  kind: "lab-report",
  notes: null,
  attachTo: null,
  today: "2026-11-17",
  by: "sample-agent",
  at: "2026-11-17T00:00:00.000Z",
});

describe("a PDF filed and exported alike", () => {
  it("filed first, then exported: the import skips the export, naming the filed document, and reads its results from nowhere twice", async () => {
    const { document } = await fileDocument(dataDir, ask(SAME));
    await exportIt(SAME);
    const imported = await importNow();
    expect(imported.files).toContainEqual({ path: report.file, read: "twin", twin: document.id });
    expect(imported.files).toContainEqual({ path: document.file, read: "filed" });
    expect(imported.readings).toEqual([]);
  });

  it("exported first, then filed: the filing is refused, naming the export, and keeps nothing", async () => {
    await exportIt(SAME);
    await writeImported(dataDir, await importNow());
    expect((await importNow()).files).toEqual([{ path: report.file, read: "report" }]);
    await expect(fileDocument(dataDir, ask(SAME))).rejects.toThrow(FilingRefused);
    await expect(fileDocument(dataDir, ask(SAME))).rejects.toThrow(`as ${report.file}`);
    expect((await readFiled(dataDir))?.documents ?? []).toEqual([]);
  });

  it("filed first, then exported and transcribed in by-hand.json as well: the filed copy still wins, the export named its twin, its result on the page once", async () => {
    const { document } = await fileDocument(dataDir, ask(SAME));
    const glucose = { test: "glucose-fasting", printed: "Glucose (fasting)", value: 5.9, qualifier: null, text: null, unit: "mmol/L", reference: "3.0-6.0", note: null, page: 1, uncertain: null, immunotherapy: null };
    await addResults(dataDir, document.id, [{ ...glucose, date: null }], { by: "sample-agent", at: "2026-11-17T00:00:00.000Z" });
    await exportIt(SAME);
    const byHand = madeUpByHand();
    // The same result transcribed by hand from the export, which is the filed document byte for byte.
    byHand.documents = [...byHand.documents, { file: report.file, lab: "Sample Pathology", date: "2022-08-10", readings: [{ test: "glucose-fasting", value: 5.9, unit: "mmol/L", printed: "Glucose (fasting)", page: 1 }] }];
    const filed = await readFiled(dataDir);
    const imported = await importHealth({ dataDir, byHand, filed, read: reader, now: new Date("2026-11-17T00:00:00Z") });
    expect(imported.files).toContainEqual({ path: report.file, read: "twin", twin: document.id });
    expect(imported.files.some((f) => f.path === report.file && f.read === "by-hand")).toBe(false);
    const page = healthAnswer({ byHand, imported, filed, labs: [], today: "2026-11-17", peak: null, exercise: false });
    const points = page.tests.find((t) => t.key === "glucose-fasting")!.points.filter((p) => p.date === "2022-08-10");
    expect(points).toHaveLength(1);
  });

  it("counts the by-hand transcription again once the filed twin is taken out, though the import that named the twin is older", async () => {
    const { document } = await fileDocument(dataDir, ask(SAME));
    await exportIt(SAME);
    const byHand = madeUpByHand();
    byHand.documents = [...byHand.documents, { file: report.file, lab: "Sample Pathology", date: "2022-08-10", readings: [{ test: "glucose-fasting", value: 5.9, unit: "mmol/L", printed: "Glucose (fasting)", page: 1 }] }];
    await writeImported(dataDir, await importHealth({ dataDir, byHand, filed: await readFiled(dataDir), read: reader, now: new Date("2026-11-17T00:00:00Z") }));
    await removeFiled(dataDir, [document.id]);
    const imported = await readImported(dataDir);
    expect(imported?.files).toContainEqual({ path: report.file, read: "twin", twin: document.id });
    const page = healthAnswer({ byHand, imported, filed: await readFiled(dataDir), labs: [], today: "2026-11-17", peak: null, exercise: false });
    const points = page.tests.find((t) => t.key === "glucose-fasting")?.points.filter((p) => p.date === "2022-08-10") ?? [];
    expect(points).toHaveLength(1);
  });

  it("an export that is not byte for byte a filed document imports as ever, beside the one that is", async () => {
    const { document } = await fileDocument(dataDir, ask(SAME));
    await exportIt(DIFFERENT);
    const imported = await importNow();
    expect(imported.files).toContainEqual({ path: report.file, read: "report" });
    expect(imported.files.some((f) => f.read === "twin")).toBe(false);
    expect(imported.readings.length).toBeGreaterThan(0);
    expect(imported.files).toContainEqual({ path: document.file, read: "filed" });
  });

  it("taking the filed twin out reads the exports again, so imported.json counts the export's results with no import run by hand", async () => {
    const { document } = await fileDocument(dataDir, ask(SAME));
    await exportIt(SAME);
    await writeImported(dataDir, await importNow());
    expect((await readImported(dataDir))?.readings).toEqual([]);
    await removeFiled(dataDir, [document.id]);
    const options = { read: reader, now: new Date("2026-11-17T00:00:00Z") };
    expect(await importAgainForRemoved(dataDir, [document.id + 100], options)).toBeNull();
    expect(await importAgainForRemoved(dataDir, [document.id], options)).not.toBeNull();
    const imported = await readImported(dataDir);
    expect(imported?.files).toEqual([{ path: report.file, read: "report" }]);
    expect(imported?.readings.length).toBeGreaterThan(0);
    expect(await importAgainForRemoved(dataDir, [document.id], options)).toBeNull();
  });

  it("reads the export again once its filed twin is taken out", async () => {
    const { document } = await fileDocument(dataDir, ask(SAME));
    await exportIt(SAME);
    expect((await importNow()).readings).toEqual([]);
    await removeFiled(dataDir, [document.id]);
    const again = await importNow();
    expect(again.files).toEqual([{ path: report.file, read: "report" }]);
    expect(again.readings.length).toBeGreaterThan(0);
  });
});
