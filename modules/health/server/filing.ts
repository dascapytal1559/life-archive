// Health's writes for filing at the archive's MCP door (agents.ts lists them with its reads; docs/agents.md), each a
// write needing `write:health`, kept in modules/health/filed.json (filed.ts):
//
//   health_document_file   files a document the owner handed the agent (a PDF or a picture, by its path on this
//                          computer) into the health exports, with its source, date and kind, and its notes that are
//                          no result; the same file again is the same document; attached to a filed result or
//                          treatment when asked
//   health_results_add     adds the results transcribed from a filed document, each a catalogue test's by its key or
//                          name (or one the catalogue lacks, under its printed name), exactly as printed, uncertain
//                          readings marked
//   health_treatment_add   records a treatment (its system, the tests it answers, what it is, since when), with the
//                          filed documents that belong to it
//
// Nothing is kept unless all of a call is right, and the answer names what is wrong. Neither an answer nor the call
// log holds a value or a note: the log keeps the operation, the day and the tests, as health_measurement_add's does.
// Health keeps no changesets, so each answer gives its undo: `npm run module -- health filed remove <n ...>`.

import { Clock, dayKey, defineTool, Effect, isDay, Schema, ToolRefused, UnavailableError, type AgentTool, type ModuleContext } from "life-archive/sdk/server.ts";
import { SYSTEMS, testOf, unitOf, unknownKey, type System } from "./catalogue.ts";
import { addResults, addTreatment, DOCUMENT_EXTENSIONS, DOCUMENT_KINDS, documentAt, fileDocument, FilingRefused, type ResultAsk } from "./filed.ts";
import { testNamed } from "./measured.ts";

const Day = (what: string) => Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/)).annotate({ description: `${what}, YYYY-MM-DD; today or before.` });
const Number_ = Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0));
/** Text with something in it but spaces. */
const Words = Schema.String.check(Schema.isPattern(/\S/));

const OneResult = Schema.Struct({
  test: Schema.optionalKey(
    Words.annotate({
      description:
        "The catalogue test, by its key or the Medical record page's name (\"spt-cat\", \"Cat (skin prick)\", \"ige-cat\", \"ferritin\"); a name several tests share is refused with the candidates. Leave it out only for a test the catalogue lacks: the result is then kept under its printed name, shown but not judged.",
    }),
  ),
  printed: Words.annotate({ description: "The test's name exactly as the document prints it (\"Cat\", \"Felis catus\")." }),
  value: Schema.optionalKey(Schema.Number.annotate({ description: "The number, as printed (a wheal of 8 mm is 8). Give a value or a text, not both." })),
  qualifier: Schema.optionalKey(Schema.Literals(["<", ">"]).annotate({ description: "When printed as less or more than the value (\"<0.1\")." })),
  text: Schema.optionalKey(Words.annotate({ description: "A result in words or marks, as written (\"Negative\", \"NA\"), when it is no number." })),
  unit: Schema.optionalKey(Schema.String.annotate({ description: "The unit, which must be the test's (mm for a skin prick, kU/L for a specific IgE). Left out only for a test with none." })),
  reference: Schema.optionalKey(Schema.String.annotate({ description: "The document's own reference range or interval for it, as printed, where it prints one." })),
  note: Schema.optionalKey(Schema.String.annotate({ description: "Anything written beside it that is no result, as written: a hand-written mark, a comment." })),
  uncertain: Schema.optionalKey(
    Words.annotate({ description: "Why this reading is not certain (\"handwriting unclear: 6 or 8\"), when you cannot read it with certainty. Never guess without saying so." }),
  ),
  immunotherapy: Schema.optionalKey(
    Schema.Number.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(100)).annotate({
      description: "The doctor's stated chance, in percent, that immunotherapy for this allergen would succeed, where it is written beside the result (\"90%\" is 90).",
    }),
  ),
  page: Schema.optionalKey(Number_.annotate({ description: "The page it is on (from 1), for a document of several." })),
  date: Schema.optionalKey(Day("The day it was tested or collected, when not the document's own date")),
});

/** A refusal of the store's (FilingRefused) as the agent is told it; any other failure as unavailable. */
const told = (what: string) => (error: unknown) =>
  error instanceof FilingRefused ? new ToolRefused({ message: `${what}: ${error.message}` }) : new UnavailableError(`${what}: ${(error as Error).message}`);

/** A system as the owner or a page names it: its key ("allergy") or its name ("Allergy"), without case. */
function systemNamed(name: string): System | null {
  const wanted = name.trim().toLowerCase();
  return (Object.entries(SYSTEMS).find(([key, shown]) => key === wanted || shown.toLowerCase() === wanted)?.[0] as System | undefined) ?? null;
}

/**
 * The test a name names, by its key or the Medical record page's name, or the words for why it names none (several, or none).
 * Never by a name a lab prints: an allergen's printed name ("Perennial rye grass") is its specific IgE's, and would
 * take a skin prick's wheal written in words, which no unit checks, to the wrong test.
 */
function testOrWhy(name: string): { key: string } | { why: string } {
  const named = testNamed(name, { printed: false });
  if (named.found) return { key: named.found.key };
  const might = named.candidates.map((t) => `${t.key} (${t.name}${t.unit ? `, ${t.unit}` : ""})`);
  return { why: `"${name}" names ${might.length > 1 ? "several tests" : "no test"}${might.length > 0 ? `; it might be: ${might.join("; ")}` : ""}` };
}

/** Health's tools for filing, over the archive's folder `folder`. */
export function filingTools({ folder }: ModuleContext): AgentTool[] {
  return [
    defineTool({
      name: "health_document_file",
      title: "File a health document",
      description: `Files a health document the owner gave you (a clinic's or lab's report, a test's sheet, a letter, a prescription, a photo of a dosing sheet) into the archive's health exports, where the Medical record page and health_records find it: \`path\` is the file on this computer (a PDF or a picture: ${DOCUMENT_EXTENSIONS.join(", ")}), copied byte for byte, never changed. Give its \`source\` (the clinic, lab or doctor as the document names it), its own \`date\` (the day tested or written) and its \`kind\`; \`notes\` for what it says that is no result (consent given, no antihistamines in 48 hours), as written. File the original only, never a summary or a copy you made. The same file again is the same document (\`replayed\`). \`attachTo\` attaches it to a filed result or treatment by number (a month's dosing sheet to the immunotherapy). Then add its results with health_results_add. Answers the document's number, where it was filed, and the undo.`,
      access: "write",
      input: {
        path: Words.annotate({ description: "The document's full path on this computer (\"/Users/…/Allergy test results.pdf\", or from ~/)." }),
        source: Words.annotate({ description: "Who made it, as it names itself: the clinic, lab or practitioner." }),
        date: Day("The document's own date: the day tested, collected or written"),
        kind: Schema.Literals(DOCUMENT_KINDS).annotate({
          description: "What it is: lab-report, test (a test's own sheet, such as a skin-prick sheet), scan, assessment, letter, prescription, treatment (a record of a treatment given, such as a dosing sheet), or other.",
        }),
        notes: Schema.optionalKey(Schema.String.annotate({ description: "What the document says that is no result, as written." })),
        attachTo: Schema.optionalKey(Number_.annotate({ description: "A filed result's or treatment's number, which this document belongs to." })),
      },
      scope: ({ date, kind, attachTo }) => ({ op: "document_file", date, kind, ...(attachTo === undefined ? {} : { attachTo }) }),
      run: (input, call) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis;
          const today = dayKey(now);
          if (!isDay(input.date) || input.date > today) return yield* new ToolRefused({ message: `nothing filed: ${input.date} is no day before tomorrow` });
          const read = yield* Effect.tryPromise({ try: () => documentAt(input.path.trim(), folder), catch: told("nothing filed") });
          const filed = yield* Effect.tryPromise({
            try: () =>
              fileDocument(folder, {
                read,
                source: input.source.trim(),
                date: input.date,
                kind: input.kind,
                notes: input.notes?.trim() || null,
                attachTo: input.attachTo ?? null,
                today,
                by: call.agent,
                at: new Date(now).toISOString(),
              }),
            catch: told("nothing filed"),
          });
          const { document } = filed;
          return {
            document: document.id,
            file: document.file,
            ...(filed.replayed ? { replayed: `the same file was filed already, as #${document.id} (${document.date}, ${document.kind}, ${document.source})` } : {}),
            ...(filed.attachment ? { attachedTo: filed.attachment.to } : {}),
            undo: `npm run module -- health filed remove ${document.id}`,
          };
        }),
    }),
    defineTool({
      name: "health_results_add",
      title: "Add a document's results",
      description:
        "Adds the results transcribed from a document filed with health_document_file (its `document` number), so the Medical record page shows each under its test, judged against its range. Transcribe exactly what the document prints, never what you infer: each result's catalogue `test` (by key or name: a skin prick's wheal is a spt-* test in mm, read against the same sheet's histamine and negative controls, so add those too), its `printed` name, its `value` and `unit` (or its `text` for words or marks), the document's own `reference` where it prints one, and `note` for anything written beside it. Mark a reading you cannot read with certainty `uncertain`, saying why, rather than guess; a doctor's stated chance immunotherapy would succeed goes in `immunotherapy`. Adds nothing unless every result is right, and answers the candidates for a test name several tests share. Answers the results' numbers (never a value) and the undo.",
      access: "write",
      input: {
        document: Number_.annotate({ description: "The filed document's number, as health_document_file answered it (health_records lists documents with their `filed` number)." }),
        results: Schema.Array(OneResult).check(Schema.isMinLength(1)).annotate({ description: "Its results, one test each." }),
      },
      scope: ({ document, results }) => ({ op: "results_add", document, tests: results.map((r) => r.test ?? "(printed)").join(", ") }),
      run: (input, call) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis;
          const wrong: string[] = [];
          const asked = input.results.flatMap((r): ResultAsk[] => {
            const named = r.test === undefined ? { key: unknownKey(r.printed) } : testOrWhy(r.test);
            if ("why" in named) return void wrong.push(named.why), [];
            const test = testOf(named.key);
            const unit = r.unit === undefined || r.unit.trim() === "" ? null : unitOf(r.unit);
            if ((r.value === undefined) === (r.text === undefined)) wrong.push(`${named.key}: give its value or its text, one of them`);
            else if (r.value !== undefined && !Number.isFinite(r.value)) wrong.push(`${named.key}: its value is a number`);
            if (test && r.value !== undefined && unit !== test.unit) wrong.push(test.unit === null ? `${test.key} has no unit: give none` : `${test.key} is in ${test.unit}, not ${unit ?? "no unit"}: give it in its test's unit`);
            if (r.date !== undefined && (!isDay(r.date) || r.date > dayKey(now))) wrong.push(`${named.key}: ${r.date} is no day before tomorrow`);
            return [
              {
                test: named.key,
                printed: r.printed.trim(),
                date: r.date ?? null,
                value: r.value ?? null,
                qualifier: r.qualifier ?? null,
                text: r.text?.trim() ?? null,
                unit: r.value === undefined ? null : test ? test.unit : unit,
                reference: r.reference?.trim() || null,
                note: r.note?.trim() || null,
                page: r.page ?? null,
                uncertain: r.uncertain?.trim() || null,
                immunotherapy: r.immunotherapy ?? null,
              },
            ];
          });
          if (wrong.length > 0) return yield* new ToolRefused({ message: `nothing added: ${wrong.join(". ")}.` });
          const added = yield* Effect.tryPromise({ try: () => addResults(folder, input.document, asked, { by: call.agent, at: new Date(now).toISOString() }), catch: told("nothing added") });
          return {
            added: added.map((r) => ({ result: r.id, test: r.test, date: r.date, ...(r.uncertain ? { uncertain: true } : {}) })),
            undo: `npm run module -- health filed remove ${added.map((r) => r.id).join(" ")}`,
          };
        }),
    }),
    defineTool({
      name: "health_treatment_add",
      title: "Record a treatment",
      description:
        "Records a treatment the owner is having (allergen immunotherapy, a course of medicine) that answers results on the Medical record page: its body `system` (Allergy, Iron and vitamins, ...), what it is (`what`), since when (`since`, YYYY-MM or YYYY-MM-DD), and the `tests` it answers by key or name (\"spt-dust-mite\", \"ige-dust-mite\"; leave out for every test of its system). Its results out of range then show as under treatment. `documents` attaches filed documents to it (its prescription, a dosing sheet); later ones attach with health_document_file's `attachTo`. The same treatment again is the same one (`replayed`). Answers its number and the undo.",
      access: "write",
      input: {
        system: Words.annotate({ description: `The body system whose results it answers, by key or name: ${Object.entries(SYSTEMS).map(([key, name]) => `${key} (${name})`).join(", ")}.` }),
        what: Words.annotate({ description: "What it is, in a few words, as the owner or the document says it." }),
        since: Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}(-\d{2})?$/)).annotate({ description: "When it began, YYYY-MM or YYYY-MM-DD; today or before." }),
        tests: Schema.optionalKey(Schema.Array(Words).check(Schema.isMinLength(1)).annotate({ description: "The tests it answers, each of its system; leave out for all of them." })),
        documents: Schema.optionalKey(Schema.Array(Number_).annotate({ description: "Filed documents' numbers that belong to it." })),
      },
      scope: ({ system, since, tests }) => ({ op: "treatment_add", system, since, ...(tests === undefined ? {} : { tests: tests.join(", ") }) }),
      run: (input, call) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis;
          const wrong: string[] = [];
          const system = systemNamed(input.system);
          if (system === null) wrong.push(`"${input.system}" is no system; one of: ${Object.keys(SYSTEMS).join(", ")}`);
          const sinceDay = input.since.length === 7 ? `${input.since}-01` : input.since;
          if (!isDay(sinceDay) || input.since > dayKey(now)) wrong.push(`${input.since} is no month or day before tomorrow`);
          const tests = (input.tests ?? []).flatMap((name) => {
            const named = testOrWhy(name);
            if ("why" in named) return void wrong.push(named.why), [];
            if (system !== null && testOf(named.key)!.system !== system) return void wrong.push(`${named.key} is no ${SYSTEMS[system]} test`), [];
            return [named.key];
          });
          if (wrong.length > 0 || system === null) return yield* new ToolRefused({ message: `nothing recorded: ${wrong.join(". ")}.` });
          const recorded = yield* Effect.tryPromise({
            try: () => addTreatment(folder, { system, tests: input.tests ? [...new Set(tests)] : null, what: input.what.trim(), since: input.since }, input.documents ?? [], { by: call.agent, at: new Date(now).toISOString() }),
            catch: told("nothing recorded"),
          });
          return {
            treatment: recorded.treatment.id,
            ...(recorded.replayed ? { replayed: `the same treatment was recorded already, as #${recorded.treatment.id}` } : {}),
            ...(recorded.attachments.length > 0 ? { documents: recorded.attachments.map((a) => a.document) } : {}),
            undo: `npm run module -- health filed remove ${recorded.treatment.id}`,
          };
        }),
    }),
  ];
}
