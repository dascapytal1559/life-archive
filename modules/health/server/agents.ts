// Health's tools at the archive's MCP door (module.ts's `agents`; the core's server/mcp/; docs/agents.md):
//
//   health_records          facts  lists and searches the medical record as the Medical record page shows it (records.ts): each
//                                  lab's result with its value, unit, range and status, each scan's, the physical
//                                  assessment's numbers, the measurements he took, immunisations, medicines, Medicare's
//                                  services and PBS items, the treatments, and the documents of the health exports
//                                  (those agents filed with their number, kind and notes), by any of some words
//                                  (in a record's names, or a document's name or text: documents.ts), by kind and by
//                                  days; newest first, each with its day and the files it was read from
//   health_document         facts  one document of the health exports whole, as its text reads, page by page
//   health_measurement_add  write  logs what the owner measured himself (a weight, a blood pressure's two numbers), as
//                                  results of the catalogue's tests in their units, on a day and at its time by
//                                  start_here's "Times on anything you log" (the SDK's placeEntry: the time he said,
//                                  else when he told it, marked as such, else none), kept in modules/health/measured.json (measured.ts) and judged on the Medical record page
//                                  beside the labs' results; nothing logged unless every test names one test and every
//                                  unit is its test's. Answers what was logged by number, never the values, and the
//                                  command that takes them out (health keeps no changesets)
//   health_document_file, health_results_add, health_treatment_add
//                           write  file a document, add its transcribed results, record a treatment (filing.ts),
//                                  kept in modules/health/filed.json (filed.ts)
//
// The medical record is open, held back from anything public (the privacy policy's: any agent holding a key may read it), so the reads are facts, open
// to every key, and answer the results with their values. A write needs `write:health`, and neither its answer nor the
// call log holds a value: the call log keeps the day and which tests.

import { calendarDayOf, Clock, dayKey, defineTool, Effect, entryTimeFields, InvalidInputError, isDay, placedOnDay, placeEntry, Schema, statedTime, ToolRefused, UnavailableError, type ModuleAgents, type ModuleContext } from "life-archive/sdk/server.ts";
import { unitOf } from "./catalogue.ts";
import { documentTexts, healthDocuments, matchingLines, type PdfReader } from "./documents.ts";
import { readFiled } from "./filed.ts";
import { filingTools } from "./filing.ts";
import { healthAnswer } from "./judge.ts";
import { readLabIntervals } from "./labIntervals.ts";
import { addMeasurements, readMeasured, testNamed } from "./measured.ts";
import { answerRecords, byDateNewestFirst, documentRecords, matches, RECORD_KINDS, type HealthRecord } from "./records.ts";
import { BY_HAND_FILE, fileOf, healthFileText, readByHand, readImported } from "./store.ts";

const Day = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/)).annotate({ description: "The day he measured it, YYYY-MM-DD, the archive's day in its time zone (06:00 to 06:00: one in the small hours is the evening before's); today or before." });
const Time = statedTime(/^([01]\d|2[0-3]):[0-5]\d$/, "When he measured it");

const One = Schema.Struct({
  test: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "What was measured, as the Medical record page names it (\"Weight\", \"Blood pressure, systolic\") or by its key (\"weight\", \"bp-systolic\")." }),
  value: Schema.Number.annotate({ description: "The number he read." }),
  unit: Schema.optionalKey(Schema.String.annotate({ description: "Its unit, which must be the test's (kg, mmHg, mmol/L, %): convert first. Left out only for a test with none (a ratio)." })),
});

const RECORDS_DEFAULT = 50;
const RECORDS_MAX = 300;

/** The medical record as the Medical record page has it today, and its documents; a refusal when the archive keeps none. */
const healthRecord = (folder: string, now: number) =>
  Effect.gen(function* () {
    const unreadable = (error: unknown) => new UnavailableError(`the medical record cannot be read: ${(error as Error).message}`);
    const byHand = yield* Effect.tryPromise({ try: () => readByHand(folder), catch: unreadable });
    if (byHand === null) return yield* new ToolRefused({ message: `there are no medical records in this archive: ${healthFileText(folder, BY_HAND_FILE)} names whose they are` });
    const [imported, measured, filed, labs] = yield* Effect.tryPromise({ try: () => Promise.all([readImported(folder), readMeasured(folder), readFiled(folder), readLabIntervals(folder)]), catch: unreadable });
    const kinds = new Map((filed?.documents ?? []).map((d) => [d.file, d.kind]));
    const records = answerRecords(healthAnswer({ byHand, imported, measured, filed, labs, today: dayKey(now), peak: null, exercise: false }), (file) => kinds.get(file) ?? null);
    return { records, documents: healthDocuments(imported, byHand, records, filed) };
  });

/** Health's tools, over the archive's folder `folder`; `read` reads PDFs (pdf.ts's unless a test gives its own). */
export function healthAgents(context: ModuleContext, { read }: { read?: PdfReader } = {}): ModuleAgents {
  const { folder } = context;
  return {
    about: [
      "The owner's medical record: his lab results (blood tests, allergy tests, skin-prick tests, infection screens), scans, physical assessments, the measurements he took himself, immunisations, medicines, Medicare's claims, the treatments that answer results and the documents they were read from, judged against their ranges on the Medical record page. Read it with `health_records` (search by test name, words in the documents, kind and days) and `health_document`; log a measurement with `health_measurement_add`.",
      "To add a document he gives you and its results: (1) file it with `health_document_file` and take its number; (2) add what it prints with `health_results_add`; (3) record a treatment with `health_treatment_add`, attaching its documents, and file later ones (a dosing sheet) with `attachTo`. The rules: file original documents only (the clinic's or lab's own file, a scan or a photo of the paper), never a summary or a copy you made; transcribe exactly what is printed or written, in the test's unit, never what you infer; mark every reading you cannot read with certainty `uncertain`, saying why, and never guess a number; keep written notes as notes, and a doctor's stated chance immunotherapy would succeed as `immunotherapy`. Ask the owner when a test, a date or a mark is unclear. Each answer gives the undo, `npm run module -- health filed remove <n>`, which is his to run.",
    ].join(" "),
    tools: [
      ...filingTools(context),
      defineTool({
        name: "health_records",
        title: "Search the medical record",
        description: `Lists and searches the owner's medical record as the Medical record page shows it, newest first. Each record has its \`kind\` (lab: a lab's result; scan: a body or bone scan's; assessment: a physical assessment's; measurement: one he took himself; immunisation; medicine: prescribed or dispensed; service: a Medicare service; pbs: a PBS item; treatment: one that answers results, dated when it began; document: a file of the health exports), its \`date\`, its \`name\` and \`sources\` (the files it was read from, with their page, and the documents attached to it). A result has its \`result\` with unit as printed, its \`status\` (far, out, mild: past the range by that much; edge; in; treated; unjudged), the \`range\` it was judged by and the lab's own (\`labRange\`), its \`system\` (Allergy, Heart and cholesterol, ...) and lab, and where they apply its \`note\`, why it is \`uncertain\`, the doctor's stated chance \`immunotherapy\` would succeed, and its \`filed\` number (a document, result or treatment an agent filed, which \`attachTo\` and the undo name). \`query\` keeps the records holding any of its words or phrases, without case and where a word begins ("ferr" finds Ferritin, "IgE" does not find antigen), in their names (a test's name, key, system and printed name, the lab, the file) or, for a document, in its text: such a document comes with its matching \`lines\` and page. Give several words at once to cover how a report may say it: ["allerg", "IgE", "RAST", "prick"] finds allergy tests, the Medicare service for a skin-prick test and any report that mentions them. Narrow with \`kind\` and \`from\`/\`to\` (YYYY-MM-DD). At most ${RECORDS_DEFAULT} unless \`limit\` (to ${RECORDS_MAX}); \`found\` says how many matched. Read a document whole with health_document.`,
        access: "facts",
        input: {
          query: Schema.optionalKey(
            Schema.Union([Schema.String, Schema.Array(Schema.String)]).annotate({ description: "A word or phrase, or several (any of them): a test or marker's name (\"ferritin\", \"specific IgE\"), a body system (\"Allergy\"), a lab, a vaccine, a medicine, or words in a document." }),
          ),
          kind: Schema.optionalKey(Schema.Array(Schema.Literals(RECORD_KINDS)).annotate({ description: "Only these kinds." })),
          from: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/)).annotate({ description: "The first date, YYYY-MM-DD, as records' `date`: a calendar date, so a measurement at 00:15 is on the date it was taken." })),
          to: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/)).annotate({ description: "The last date, YYYY-MM-DD, as records' `date`." })),
          limit: Schema.optionalKey(Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0)).annotate({ description: `How many records at most (default ${RECORDS_DEFAULT}, at most ${RECORDS_MAX}).` })),
        },
        run: (input) =>
          Effect.gen(function* () {
            const query = (typeof input.query === "string" ? [input.query] : (input.query ?? [])).map((word) => word.trim()).filter((word) => word !== "");
            const filter = { query, kinds: input.kind ?? [], from: input.from ?? null, to: input.to ?? null };
            if (filter.from !== null && filter.to !== null && filter.to < filter.from) return yield* new ToolRefused({ message: `to (${filter.to}) is before from (${filter.from})` });
            const { records, documents } = yield* healthRecord(folder, yield* Clock.currentTimeMillis);
            // A document's text is read only when its words are asked for and documents are among the kinds asked.
            const wantText = query.length > 0 && (filter.kinds.length === 0 || filter.kinds.includes("document"));
            const texts = wantText ? yield* Effect.result(Effect.tryPromise({ try: () => documentTexts(folder, documents.map((d) => d.file), read), catch: (error) => error as Error })) : null;
            const lines = texts !== null && texts._tag === "Success" ? matchingLines(texts.success, query) : new Map<string, Array<{ page: number; line: string }>>();
            const found: HealthRecord[] = [...records, ...documentRecords(documents, records, lines)].filter((record) => matches(record, filter)).sort(byDateNewestFirst);
            const limit = Math.min(input.limit ?? RECORDS_DEFAULT, RECORDS_MAX);
            return {
              found: found.length,
              records: found.slice(0, limit),
              ...(found.length > limit ? { more: `${found.length - limit} more: narrow with kind, from or to, or raise limit (to ${RECORDS_MAX})` } : {}),
              ...(texts !== null && texts._tag === "Failure" ? { documentText: `the documents' text could not be read, so only their names were searched: ${texts.failure.message}` } : {}),
            };
          }),
      }),
      defineTool({
        name: "health_document",
        title: "Read a health document",
        description:
          "One document of the owner's health exports (a lab report, a scan's report, a physical assessment, a My Health Record page) whole, as its text reads: its day, lab, how the archive read it (report: imported; by-hand: transcribed; skipped; filed; twin: the same bytes as a filed document, whose results count; unread), how many records were read from it, and its pages, each its lines (a table's cells two spaces apart). `file` is as health_records' `sources` and documents name it (a trailing \" p2\" is fine); `page` reads that page alone.",
        access: "facts",
        input: {
          file: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "The document's file, from the archive's folder, as health_records names it." }),
          page: Schema.optionalKey(Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0)).annotate({ description: "Only this page (from 1)." })),
        },
        run: (input) =>
          Effect.gen(function* () {
            const { records, documents } = yield* healthRecord(folder, yield* Clock.currentTimeMillis);
            const file = fileOf(input.file.trim());
            const document = documents.find((d) => d.file === file);
            if (!document) return yield* new ToolRefused({ message: `${file} is no document of the medical record; health_records with kind document lists them` });
            const texts = yield* Effect.tryPromise({ try: () => documentTexts(folder, [file], read), catch: (error) => new UnavailableError(`its text cannot be read: ${(error as Error).message}`) });
            const pages = texts.get(file);
            if (pages === undefined) return yield* new ToolRefused({ message: `${file} has no text the archive can read (it is gone, or no PDF)` });
            if (input.page !== undefined && input.page > pages.length) return yield* new ToolRefused({ message: `${file} has ${pages.length} page${pages.length === 1 ? "" : "s"}` });
            const [entry] = documentRecords([document], records, new Map());
            return {
              ...entry,
              pages: pages.length,
              text: pages.map((lines, i) => ({ page: i + 1, lines })).filter((p) => input.page === undefined || p.page === input.page),
            };
          }),
      }),
      defineTool({
        name: "health_measurement_add",
        title: "Log a measurement",
        description:
          "Logs what the owner measured himself and told you (on the scale, a home blood-pressure cuff, a glucose meter) as results of the Medical record page's tests: each a `test` (its name or key: weight, bp-systolic, bp-diastolic, glucose-fasting, body-fat, ...), the `value` and its `unit`, which must be the test's (kg, mmHg, mmol/L, %; convert pounds and the like first). A blood pressure of 120/80 is two: bp-systolic 120 and bp-diastolic 80. On a `day` (today or before), its time by start_here's \"Times on anything you log\" (`time`, `untimed`, `told`). Logs nothing unless every test names one test and every unit is its test's, and answers the candidates when one does not. The Medical record page shows each as a result from \"Self-measured\", judged against its range. Answers what was logged, by number, and how to take it out.",
        access: "write",
        input: {
          measurements: Schema.Array(One).check(Schema.isMinLength(1)).annotate({ description: "What he measured, one test each." }),
          day: Day,
          time: Schema.optionalKey(Time),
          ...entryTimeFields,
        },
        scope: (input, at) => ({ op: "measurement_add", ...placedOnDay(input, at), tests: input.measurements.map((m) => m.test).join(", ") }),
        run: (input, call) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            if (!isDay(input.day)) return yield* new ToolRefused({ message: `nothing logged: ${input.day} is no day of the calendar` });
            if (input.day > calendarDayOf(now)) return yield* new ToolRefused({ message: `nothing logged: ${input.day} is after today; a measurement is one he has taken` });
            // Its time by the one rule: the time he said, else when he told it (marked so), else none on its day.
            const placed = yield* Effect.try({ try: () => placeEntry(input, now), catch: (error) => error }).pipe(
              Effect.catch((error) => (error instanceof InvalidInputError ? Effect.fail(new ToolRefused({ message: `nothing logged: ${error.message}` })) : Effect.die(error))),
            );
            const wrong: string[] = [];
            const kept = input.measurements.flatMap((m) => {
              const named = testNamed(m.test);
              if (named.found === null) {
                const might = named.candidates.map((t) => `${t.key} (${t.name}${t.unit ? `, ${t.unit}` : ""})`);
                wrong.push(`"${m.test}" names ${might.length > 1 ? "several tests" : "no test"}${might.length > 0 ? `; it might be: ${might.join("; ")}` : ""}`);
                return [];
              }
              const test = named.found;
              const unit = m.unit === undefined || m.unit.trim() === "" ? null : unitOf(m.unit);
              if (unit !== test.unit) {
                wrong.push(test.unit === null ? `${test.key} has no unit: give none` : `${test.key} is in ${test.unit}, not ${unit ?? "no unit"}: convert it, and give its unit`);
                return [];
              }
              if (!Number.isFinite(m.value)) {
                wrong.push(`${test.key}'s value is a number`);
                return [];
              }
              return [{ test: test.key, date: placed.day, time: placed.time, time_basis: placed.basis, ...(placed.timeSource === null ? {} : { time_source: placed.timeSource }), value: m.value, unit: test.unit, by: call.agent, at: new Date(placed.toldAt).toISOString() }];
            });
            if (wrong.length > 0) return yield* new ToolRefused({ message: `nothing logged: ${wrong.join(". ")}.` });
            const logged = yield* Effect.tryPromise({ try: () => addMeasurements(folder, kept), catch: (error) => new UnavailableError(`the measurements could not be kept: ${(error as Error).message}`) });
            const ids = logged.map((m) => m.id);
            return {
              logged: logged.map((m) => ({ measurement: m.id, test: m.test, date: m.date, time: m.time, time_basis: m.time_basis ?? null, ...(m.time_source ? { time_source: m.time_source } : {}) })),
              undo: `npm run module -- health measured remove ${ids.join(" ")}`,
            };
          }),
      }),
    ],
  };
}

