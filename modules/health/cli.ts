// The archive's health results (docs/features.md's "Health"):
//
//   npm run module -- health import      reads every health export (Everlab's and My Health Record's, each in
//                                        platform-exports/<platform>/<export date>/) and writes imported.json beside
//                                        by-hand.json (modules/health/; server/store.ts); says what each file gave and what by-hand.json holds,
//                                        never the results
//   npm run module -- health import --dry-run
//                                        the same, writing nothing
//   npm run module -- health measured    what the owner measured himself (measured.json, logged at the agents' door:
//                                        server/measured.ts), each by number, test, day and time, never a value
//   npm run module -- health measured remove <n ...>
//                                        takes those measurements out: the undo of health_measurement_add
//   npm run module -- health filed       what agents filed (filed.json: server/filed.ts): each document, result,
//                                        treatment and attachment by number, with what it is, never a value
//   npm run module -- health filed remove <n ...>
//                                        takes those out (a document with its results and its copy in the
//                                        exports): the undo of health_document_file, health_results_add and
//                                        health_treatment_add; an export that was a document's twin is read again
//   npm run module -- health ranges      the one authority on range (ranges.ts, with the labs' intervals in
//                                        lab-intervals.json, beside them): each test, its source and bands, and its grades
//                                        past the line, each source with its stars
//
// The archive's folder is found as every entry point finds it (the core's dataHome.ts, through the SDK). It never opens
// archive.sqlite. A module's command: sdk/command.ts first (the pinned Node, the settings), then the SDK for the rest.

import { DATA_OPTION, onlyFor } from "life-archive/sdk/command.ts";
import { mkdir } from "node:fs/promises";
import { parseArgs } from "node:util";
import { archiveFolder } from "life-archive/sdk/server.ts";
import { TESTS, testOf } from "./server/catalogue.ts";
import { FILED_FILE, filedReadings, readFiled, removeFiled } from "./server/filed.ts";
import { importAgainForRemoved, importHealth } from "./server/import.ts";
import { MEASURED_FILE, readMeasured, removeMeasurements } from "./server/measured.ts";
import { rangesWith, readLabIntervals, sourcesWith } from "./server/labIntervals.ts";
import { gradingFor, RANGES_VERSION, type SourceKey } from "./server/ranges.ts";
import { byHandReadings, fileOf, healthDir, healthFileText, onlyTranscribed, printedDifferently, readByHand, writeImported, BY_HAND_FILE, LAB_INTERVALS_FILE } from "./server/store.ts";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { ...DATA_OPTION, "dry-run": { type: "boolean" } } });
const command = positionals[0] ?? "help";
onlyFor(["import"], "--dry-run", values["dry-run"], positionals[0]);

try {
  if (command === "import") await runImport(values["dry-run"] ?? false);
  else if (command === "ranges") await printRanges();
  else if (command === "measured") await measured(positionals.slice(1));
  else if (command === "filed") await filed(positionals.slice(1));
  else {
    console.log("Usage: npm run module -- health import [--dry-run] | measured [remove <n ...>] | filed [remove <n ...>] | ranges");
    if (command !== "help") process.exitCode = 1;
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}

async function runImport(dryRun: boolean): Promise<void> {
  const dataDir = archiveFolder();
  const [byHand, filedFile] = await Promise.all([readByHand(dataDir), readFiled(dataDir)]);
  if (byHand === null) console.log(`No ${healthFileText(dataDir, BY_HAND_FILE)} yet: every file it would transcribe is listed as unread.`);
  const imported = await importHealth({ dataDir, byHand, filed: filedFile });
  const perFile = new Map<string, number>();
  for (const reading of imported.readings) for (const source of reading.sources) perFile.set(fileOf(source), (perFile.get(fileOf(source)) ?? 0) + 1);
  const why = new Map((byHand?.skipped ?? []).map((s) => [s.file, s.why]));
  for (const file of imported.files) {
    const what = {
      report: `${perFile.get(file.path) ?? 0} results`,
      "by-hand": `transcribed in ${BY_HAND_FILE}`,
      skipped: `skipped in ${BY_HAND_FILE}: ${why.get(file.path)}`,
      filed: `filed by an agent, in ${FILED_FILE}`,
      twin: `the same file as filed document #${file.twin}, whose results count: skipped`,
      unread: "UNREAD: no report the import reads; transcribe it in by-hand.json",
    }[file.read];
    console.log(`  ${file.path}: ${what}`);
  }
  const all = [...imported.readings, ...(byHand ? byHandReadings(byHand, imported, filedFile) : []), ...filedReadings(filedFile)];
  const unknown = [...new Set(all.filter((r) => !testOf(r.test)).map((r) => r.printed))];
  if (unknown.length > 0) console.log(`Printed names no test has (add each to a test's printed names in modules/health/server/catalogue.ts): ${unknown.join(", ")}`);
  // Where two exports print one lab's result for a test on a day, the page shows it once; say where they disagree.
  for (const differ of printedDifferently(all)) console.log(`PRINTED DIFFERENTLY: ${differ.test} on ${differ.date} (${differ.lab}), by ${differ.sources.join("; ")}`);
  if (byHand) {
    const records = [...(byHand.medicare?.services ?? []), ...(byHand.medicare?.pbs ?? [])];
    console.log(
      `${BY_HAND_FILE} holds ${byHand.immunisations?.length ?? 0} immunisations, ${byHand.medicines?.length ?? 0} medicine records, ` +
        `${byHand.medicare?.services.length ?? 0} Medicare services and ${byHand.medicare?.pbs.length ?? 0} PBS items (${records.filter((r) => onlyTranscribed(r, byHand)).length} of those read from a transcription alone).`,
    );
  }
  const unread = imported.files.filter((f) => f.read === "unread").length;
  const twins = imported.files.filter((f) => f.read === "twin").length;
  console.log(`${imported.files.length} files: ${imported.readings.length} results read${unread ? `, ${unread} unread` : ""}${twins ? `, ${twins} skipped as the same file as one an agent filed` : ""}.`);
  if (dryRun) return console.log("A dry run: nothing written.");
  await mkdir(healthDir(dataDir), { recursive: true });
  console.log(`Wrote ${await writeImported(dataDir, imported)}`);
}

async function printRanges(): Promise<void> {
  const labs = await readLabIntervals(archiveFolder());
  const [RANGES, SOURCES] = [rangesWith(labs), sourcesWith(labs)];
  console.log(`The authority on range, version ${RANGES_VERSION} (modules/health/server/ranges.ts), with ${labs.length} labs' printed intervals (${healthFileText(archiveFolder(), LAB_INTERVALS_FILE)})`);
  for (const test of TESTS) {
    const authority = RANGES[test.key];
    if (!authority) {
      console.log(`  ${test.name}: NO ENTRY`);
      continue;
    }
    if ("none" in authority) {
      console.log(`  ${test.name}: none. ${authority.none}`);
      continue;
    }
    const bands = authority.bands.map((band) => {
      const who = [band.sex ?? "", band.ages ? `${band.ages[0]}${band.ages[1] === null ? "+" : `–${band.ages[1] - 1}`}` : ""].filter(Boolean).join(" ");
      const low = band.low === undefined ? "" : `${band.lowOpen ? ">" : "≥"}${band.low}`;
      const high = band.high === undefined ? "" : `${band.highOpen ? "<" : "≤"}${band.high}`;
      return `${who ? `${who}: ` : ""}${[low, high].filter(Boolean).join(" and ")}`;
    });
    const stars = (key: SourceKey) => `${SOURCES[key].name} ${"★".repeat(SOURCES[key].stars) || "no stars"}`;
    console.log(`  ${test.name}${test.unit ? ` (${test.unit})` : ""}: ${bands.join("; ") || "by its words"} [${stars(authority.source)}]${authority.note ? ` ${authority.note}` : ""}`);
    for (const side of ["above", "below"] as const) {
      if (!authority.bands.some((band) => (side === "above" ? band.high : band.low) !== undefined)) continue;
      const grading = gradingFor(authority, side);
      if (!grading) {
        console.log(`      ${side}: out past the line; no source grades further`);
        continue;
      }
      console.log(`      ${side}: ${grading.steps.map((step) => `${step.grade}: ${step.label}`).join("; ")} [${stars(grading.source)}]`);
    }
  }
}

/** The measurements the owner logged, by number, test, day and time (a value is a result, and stays in the file); or, with `remove <n ...>`, takes them out. */
async function measured([sub, ...rest]: string[]): Promise<void> {
  const dataDir = archiveFolder();
  if (sub === "remove") {
    const ids = rest.map(Number);
    if (ids.length === 0 || ids.some((id) => !Number.isInteger(id) || id < 1)) throw new Error("measured remove <n ...>: the measurements' numbers");
    const removed = await removeMeasurements(dataDir, ids);
    const missing = ids.filter((id) => !removed.some((m) => m.id === id));
    console.log(`Took out ${removed.length} measurement${removed.length === 1 ? "" : "s"}${missing.length > 0 ? `; there was none numbered ${missing.join(", ")}` : ""}.`);
    return;
  }
  if (sub !== undefined) throw new Error("measured [remove <n ...>]");
  const file = await readMeasured(dataDir);
  if (!file || file.measurements.length === 0) return console.log(`No measurements in ${healthFileText(dataDir, MEASURED_FILE)}.`);
  for (const m of file.measurements) console.log(`  #${m.id}  ${testOf(m.test)?.name ?? m.test}, ${m.date}${m.time ? ` ${m.time}${m.time_basis === "message_received" ? " (time told)" : m.time_source ? ` (from ${m.time_source})` : ""}` : ""}, logged by ${m.by}`);
}

/** What agents filed, by number: each document (its date, kind, source and file), result (its test and day), treatment and attachment, never a value; or, with `remove <n ...>`, takes them out. */
async function filed([sub, ...rest]: string[]): Promise<void> {
  const dataDir = archiveFolder();
  if (sub === "remove") {
    const ids = rest.map(Number);
    if (ids.length === 0 || ids.some((id) => !Number.isInteger(id) || id < 1)) throw new Error("filed remove <n ...>: the records' numbers");
    const { removed, deleted } = await removeFiled(dataDir, ids);
    const missing = ids.filter((id) => !removed.some((r) => r.id === id));
    console.log(`Took out ${removed.map((r) => `${r.kind} #${r.id}`).join(", ") || "nothing"}${missing.length > 0 ? `; there was none numbered ${missing.join(", ")}` : ""}.`);
    for (const file of deleted) console.log(`  deleted its copy ${file}`);
    const again = await importAgainForRemoved(dataDir, removed.filter((r) => r.kind === "document").map((r) => r.id));
    if (again) console.log(`An export was the same file as a document taken out, so the exports were read again: ${again.imported.readings.length} results read. Wrote ${again.written}`);
    return;
  }
  if (sub !== undefined) throw new Error("filed [remove <n ...>]");
  const file = await readFiled(dataDir);
  if (!file || file.next === 1) return console.log(`Nothing filed in ${healthFileText(dataDir, FILED_FILE)}.`);
  for (const d of file.documents) {
    console.log(`  #${d.id}  document: ${d.date}, ${d.kind}, ${d.source}, ${d.file}, filed by ${d.by}`);
    for (const r of file.results.filter((r) => r.document === d.id)) console.log(`    #${r.id}  ${testOf(r.test)?.name ?? r.printed}, ${r.date}${r.uncertain ? ", uncertain" : ""}`);
  }
  for (const t of file.treatments) console.log(`  #${t.id}  treatment: ${t.what}, since ${t.since}, ${t.tests ? t.tests.join(", ") : `every ${t.system} result`}, recorded by ${t.by}`);
  for (const a of file.attachments) console.log(`  #${a.id}  attachment: document #${a.document} to #${a.to}`);
}
