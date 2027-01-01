// npm run module -- ai-usage <command>: the AI usage module's own command: the LLM warehouse (docs/events.md's "The LLM warehouse"),
// T3's usage and the transcripts. Structure only: no command prints a word of a prompt, a reply or a transcript.
//
//   import [--again]         read every LLM tool's sessions on this Mac into the index (warehouse.ts), the files
//                            changed since the last pass (every one with --again, those on the NAS alone brought back
//                            a part at a time), then retag
//   import --from <folder> --tool <claude-code|claude-profiles|claude-infinitary|codex|grok|pi|infinitary> --computer <name>   the same, after taking
//                            a tool's sessions from another computer into the archive (server/otherComputers.ts): <folder>
//                            is that tool's home there (its .claude, folder of Claude Code profiles, .codex, .grok or
//                            .pi/agent; for claude-infinitary the home folder, for infinitary its data folder), or a
//                            copy of it, which is only read
//   retag                    every rule over the whole history again (tags.ts), after a rule changed
//   save-records [--briefs <folder>]   what the rules read of T3's database and FirstMate's home saved into the archive, or
//                            added to (saveRecords.ts), before either is deleted; --briefs is a copy of FirstMate's data/
//                            kept elsewhere, for the briefs its home no longer has
//   tags [--json]            how many sessions and prompts have each chosen tag, and how many of them are guesses
//   summary [--by <family>] [--grain day|week|month] [--json]
//                            prompts over time, split by a family's chosen tag (who unless said)
//   rules                    the rules, what each reads
//   tag <event> <family> <value> --why "<words>"     the captain's own tag on a session or prompt (its event number)
//   untag <event> <family>   take his tag off again
//   causes [--json]          which prompt caused the work (causes.ts): what is kept, and the tokens split by origin
//   t3 [--dry-run] [--since <day>]   T3 Code's usage records, limits log and kinds of work filed (t3Pass.ts), as each night does;
//                            --since takes the usage again from that day, --dry-run says what it would file
//   infinitary [--dry-run]   Infinitary's own ledger of its model calls filed (infinitaryUsage.ts), with its first mate's
//                            turns (firstMateTurns.ts; not with --dry-run), and the words of the captain's calls
//                            with it kept (words/calls.ts; not with --dry-run or --core), which `words` then makes findable, as
//                            each night does
//   t3 doubles               the days whose records may be one call filed twice (t3Usage.ts's possibleDoubles), read only
//   transcripts [--dry-run]  every LLM transcript taken into the archive's folder now (server/transcripts.ts), as each
//                            night does before its snapshot, then what Infinitary leaves on the other computers the
//                            settings name (server/nightlyComputers.ts); --dry-run says what it would take, by size
//                            and time
//   transcripts check        reads back every transcript kept, against its index and its tool's file
//   transcripts restore <stored file> <to>  writes the file a stored version (.zst or .pages.zst) was taken from to <to>,
//                            from this Mac's transcripts/ or a folder restored from the NAS (server/databaseVersions.ts)
//   transcripts staged <session> <folder> [<which>]  writes the files Infinitary staged for a session into <folder>, by
//                            their paths (server/stagedFiles.ts): the last set it had, or the first, second, ... by <which>
//   transcripts leave [--dry-run]  the earlier versions of the databases kept leave this Mac for the NAS, all but each
//                            newest and what it is read from, and the files a source lets leave whole once unchanged
//                            for a month (every tool's sessions, OpenSuperWhisper's recordings) (server/transcriptVersions.ts),
//                            as each night does after its other work; --dry-run says how many and how big, without
//                            reaching the NAS
//   transcripts status       the transcripts' last pass
//   transcripts to-copies    the way back to the code from before the staged files were kept once each: a copy of each
//                            written out under its session again, and the shared contents removed (server/stagedFiles.ts)
//   transcripts to-json      the way back to the code from before 31 December 2026: what is recorded of the transcripts
//                            written out of transcripts/index.sqlite to the JSON files that code reads, and the database
//                            removed (server/transcriptIndex.ts); that code is then put back before the next pass
//   words [--again]          the word index of what was said (server/words/) brought up to date with every session and
//                            every call kept, as each night's pass does (--again: every turn read again); words
//                            status: how many turns it holds
// Options: --data <dir> the archive's folder (as npm run archive's); --core <file> another database of the module's to
// write, for a trial (the archive's folder is then only read, for its copies of transcripts deleted by their tools, but
// that one on the NAS alone is there while it is read); transcripts and save-records take none, being about folders of
// the archive's own.
// Every pass opens the module's database as the server's core does (server/db.ts's openForPass); never core.sqlite.

import { DATA_OPTION, onlyFor } from "life-archive/sdk/command.ts";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { Effect } from "effect";
import { archiveFolder, dayKey, isDay, LOCALE, localTime, openNasRestic, pathSetting, runMain } from "life-archive/sdk/server.ts";
import { aiUsageFile, openForDryRun, openForPass } from "./server/db.ts";
import { openWords, WORDS_DB } from "./server/words/db.ts";
import { syncAllWords, type WordsCounts } from "./server/words/sync.ts";
import { keptSources, takeComputers, takeTranscripts } from "./server/nightly.ts";
import { restoreVersion } from "./server/databaseVersions.ts";
import { leaveVersions } from "./server/transcriptVersions.ts";
import { holdsSessions, isComputerName, isOtherTool, OTHER_TOOLS, otherComputer, type OtherComputer } from "./server/otherComputers.ts";
import { stagedOf, writeStaged } from "./server/stagedFiles.ts";
import { openForReading } from "./server/transcriptIndex.ts";
import { bytes, captureTranscripts, checkTranscripts, readCaptureStatus, recordsToJson, recountTranscripts, stagedToCopies } from "./server/transcripts.ts";
import { partition } from "./server/warehouse/attribution.ts";
import { readContext } from "./server/warehouse/context.ts";
import { warehousePass } from "./server/warehouse/pass.ts";
import { RULES } from "./server/warehouse/rules.ts";
import { checkedRecords } from "./server/warehouse/savedRecords.ts";
import { saveRecords } from "./server/warehouse/saveRecords.ts";
import { t3Pass, t3PassLines } from "./server/warehouse/t3Pass.ts";
import { infinitaryPass, ledgerLine } from "./server/warehouse/infinitaryUsage.ts";
import { callsLine, callsPass } from "./server/words/calls.ts";
import { possibleDoubles, possibleDoublesLine } from "./server/warehouse/t3Usage.ts";
import { FAMILIES, retag, type RetagResult, tagByHand, tagCounts, untagByHand } from "./server/warehouse/tags.ts";
import { PROMPTS_SQL } from "./server/warehouse/views.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    ...DATA_OPTION, core: { type: "string" }, again: { type: "boolean" }, json: { type: "boolean" },
    by: { type: "string" }, grain: { type: "string" }, why: { type: "string" }, help: { type: "boolean", short: "h" },
    "dry-run": { type: "boolean" }, since: { type: "string" },
    from: { type: "string" }, tool: { type: "string" }, computer: { type: "string" }, briefs: { type: "string" },
  },
});
const [command, ...args] = positionals;
const HELP = readFileSync(new URL(import.meta.url), "utf8").split("\n// Options:")[0]!.split("\n").map((line) => line.slice(3)).join("\n");
if (!command || values.help) {
  console.log(HELP);
  process.exit(command || values.help ? 0 : 1);
}

const word = command === "transcripts" && args[0] !== undefined ? `transcripts ${args[0]}` : command;
const ownFolder = command === "transcripts" ? "transcripts/" : command === "save-records" ? "records/" : null;
onlyFor(["t3", "infinitary", "transcripts", "transcripts leave"], "--dry-run", values["dry-run"], word, `Try it on ${ownFolder ? "" : "another database (--core) or "}a throwaway archive's folder (--data)`);
if (values.core !== undefined && ownFolder) {
  console.error(`${word} takes no --core, so nothing was done: it is about the archive's own ${ownFolder}. Try it on a throwaway archive's folder (--data)`);
  process.exit(1);
}

const dataDir = archiveFolder();
const n = (value: number) => value.toLocaleString(LOCALE);
const wordsLine = (w: WordsCounts) =>
  `The word index: ${n(w.read)} turns read from ${n(w.sessions)} sessions (${n(w.unread)} of them could not be), ${n(w.unchanged)} as they were, ${n(w.removed)} gone${w.onNas ? `; ${n(w.onNas)} sessions on the NAS alone keep what it had` : ""}.`;
const retagLine = (r: RetagResult & { ms: number }) =>
  `Retagged ${n(r.sessions)} sessions in ${(r.ms / 1000).toFixed(1)} s: ${n(r.added)} tags added, ${n(r.removed)} taken off, ${n(r.kept)} as they were; ${n(r.self)} prompts changed whose they are (the server pushes the calendar's rows again within a minute).`;

if (command === "import") {
  const other = values.from === undefined && values.tool === undefined && values.computer === undefined ? null : otherFolder();
  if (typeof other === "string") {
    console.error(other);
    process.exit(1);
  }
  if (other) {
    const taken = await runMain(
      captureTranscripts({ dataDir, sources: [other.source], unrecorded: true, log: (line) => console.log(line) }).pipe(
        Effect.catch((error) => Effect.sync(() => (console.error(error.message), null))),
      ),
    );
    if (!taken || taken.sources[0]!.problems.length > 0) process.exit(1);
  }
  const program = warehousePass({ dataDir, ...(values.core ? { coreFile: resolve(values.core) } : {}), again: values.again ?? false, nas: { restic: openNasRestic }, log: (line) => console.log(line) }).pipe(
    Effect.catchTag("WarehouseError", (error) => Effect.sync(() => {
      console.error(error.message);
      process.exitCode = 1;
      return null;
    })),
  );
  const done = await runMain(program);
  if (done) {
    const { imported: result, causes, retagged } = done;
    console.log(`Read ${n(result.read)} of ${n(result.files)} session files in ${(result.ms / 1000).toFixed(1)} s: ${n(result.indexed)} sessions indexed, ${n(result.measured)} of the connectors' measured.`);
    for (const [why, count] of Object.entries(result.leftOut).sort((a, b) => b[1] - a[1])) console.log(`  ${n(count)} ${why}`);
    for (const [kind, c] of Object.entries(result.counts)) if (c) console.log(`  ${kind}: ${n(c.added)} added, ${n(c.updated)} updated, ${n(c.unchanged)} unchanged`);
    if (result.onNas) console.log(`  ${n(result.onNas)} left as they were: on the NAS alone, and not brought back (each named above)`);
    if (result.removed) console.log(`  ${n(result.removed)} turns taken out, which an earlier reading took for their session's`);
    console.log(`Kept ${n(causes.prompts)} T3 prompts (${n(causes.matched)} of ${n(causes.matchable)} that ran matched to the tools' prompts), ${n(causes.turns)} provider turns, and the causes: ${Object.entries(causes.causes).map(([k, c]) => `${n(c)} ${k}`).join(", ") || "none"}.`);
    console.log(retagLine(retagged));
    if (done.words) console.log(wordsLine(done.words));
  }
  process.exit();
}

/** What `--from`, `--tool` and `--computer` name, or what is wrong with them. */
function otherFolder(): OtherComputer | string {
  const { from, tool, computer } = values;
  if (from === undefined || tool === undefined || computer === undefined) return "another computer's sessions take all three: --from <folder> --tool <tool> --computer <name>";
  if (values.core) return "--from keeps the sessions in the archive's folder, which --core only reads: try it on a throwaway archive's (--data)";
  if (!isOtherTool(tool)) return `--tool is one of ${OTHER_TOOLS.join(", ")}, not ${JSON.stringify(tool)}`;
  if (!isComputerName(computer)) return `--computer is a name of letters, digits, spaces, dots, dashes and underscores, not ${JSON.stringify(computer)}`;
  const other = otherComputer(tool, computer, resolve(from));
  if (!holdsSessions(other.source)) return `${other.source.root} holds none of what ${tool} keeps (${other.source.take.join(", ")})`;
  return other;
}

if (command === "t3" && args[0] === "doubles") {
  // Read only: the database as a dry run opens it, never written, its schema included.
  try {
    const db = openForDryRun(dataDir, values.core ? resolve(values.core) : undefined);
    try {
      const days = possibleDoubles(db);
      for (const day of days) console.log(possibleDoublesLine(day));
      if (days.length === 0) console.log("No day's records look like one call filed twice.");
    } finally {
      db.close();
    }
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
  process.exit();
}

if (command === "t3") {
  if (args.length > 0) {
    console.error(`t3 takes nothing or doubles, not ${JSON.stringify(args.join(" "))}`);
    process.exit(1);
  }
  if (values.since !== undefined && !isDay(values.since)) {
    console.error(`--since is a day, YYYY-MM-DD, not ${JSON.stringify(values.since)}`);
    process.exit(1);
  }
  const dryRun = values["dry-run"] ?? false;
  const result = await runMain(
    t3Pass({ dataDir, ...(values.core ? { coreFile: resolve(values.core) } : {}), since: values.since, dryRun }).pipe(
      Effect.catchTag("T3UsageError", (error) => Effect.sync(() => {
        console.error(error.message);
        process.exitCode = 1;
        return null;
      })),
    ),
  );
  if (result) {
    for (const { text, failed } of t3PassLines(result, dryRun)) {
      (failed ? console.error : console.log)(text);
      if (failed) process.exitCode = 1;
    }
  }
  process.exit();
}

if (command === "save-records") {
  try {
    const saved = saveRecords({
      dataDir, t3File: pathSetting("T3_CODE_STATE") ?? null, firstmateHome: pathSetting("FIRSTMATE_HOME") ?? null, briefs: values.briefs === undefined ? null : resolve(values.briefs),
    });
    for (const [table, rows] of Object.entries(saved.t3)) console.log(`  ${table}: ${n(rows)} rows held`);
    if (saved.work) console.log("  T3's work list saved whole");
    if (saved.homeGone) console.log("  FirstMate's home is gone: what was saved of it stands");
    console.log(`  FirstMate's records: ${n(saved.files.written)} files written, ${n(saved.files.held)} held`);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
  process.exit();
}

if (command === "infinitary") {
  const dryRun = values["dry-run"] ?? false;
  await runMain(
    infinitaryPass({ dataDir, ...(values.core ? { coreFile: resolve(values.core) } : {}), dryRun, nas: { restic: openNasRestic }, log: (line) => console.log(line) }).pipe(
      Effect.tap((filed) => Effect.sync(() => console.log(ledgerLine(filed, dryRun)))),
      Effect.flatMap(() => (dryRun || values.core ? Effect.succeed(null) : callsPass({ dataDir }).pipe(Effect.tap((taken) => Effect.sync(() => console.log(callsLine(taken))))))),
      Effect.catch((error) =>
        Effect.sync(() => {
          console.error(error.message);
          process.exitCode = 1;
        }),
      ),
    ),
  );
  process.exit();
}

if (command === "transcripts") {
  // As the night's job says them: each line with its time, a failure an ERROR line and exit code 1.
  const log = (line: string) => console.log(`${localTime(new Date())} ${line}`);
  const [what] = args;
  const program = Effect.gen(function* () {
    if (what === "check") {
      const result = yield* checkTranscripts({ dataDir, sources: keptSources(dataDir), log });
      log(`${result.ok} files read back whole, ${result.matchOriginal} of them byte for byte their tool's file still${result.onNas ? `, ${result.onNas} more on the NAS alone` : ""}; ${result.bad.length} wrong`);
      if (result.bad.length > 0) return yield* Effect.fail(new Error(`${result.bad.length} transcripts kept are not what was taken: see the WRONG lines`));
    } else if (what === "restore") {
      const [, file, to] = args;
      if (!file || !to || args.length > 3) return yield* Effect.fail(new Error("transcripts restore takes a stored file and where to write what it was taken from"));
      const { size, sha256 } = yield* Effect.tryPromise({ try: () => restoreVersion(resolve(file), resolve(to)), catch: (error) => error as Error });
      log(`${to}: ${size} bytes, SHA-256 ${sha256}`);
    } else if (what === "status") {
      const captured = yield* Effect.promise(() => readCaptureStatus(dataDir));
      console.log(captured ? JSON.stringify(captured, null, 2) : "No transcripts have been taken into this archive yet.");
    } else if (what === "leave") {
      const { problems } = yield* leaveVersions({ dataDir, sources: keptSources(dataDir), restic: openNasRestic, log, dryRun: values["dry-run"] ?? false });
      if (problems.length > 0) return yield* Effect.fail(new Error(`${problems.length} stored ${problems.length === 1 ? "version" : "versions"} of transcripts could not be checked: see the PROBLEM lines`));
    } else if (what === "staged") {
      const [, session, to, which] = args;
      if (!session || !to || args.length > 4) return yield* Effect.fail(new Error("transcripts staged takes a session, a folder to write its staged files into and, when it had several sets, which"));
      yield* Effect.tryPromise({
        try: async () => {
          const index = openForReading(dataDir);
          try {
            const references = stagedOf(index, session);
            const nth = which === undefined ? references.length : Number(which);
            const reference = references[nth - 1];
            if (!reference) throw new Error(`${session} had ${references.length} sets, so no set ${which}`);
            const { files, size } = await writeStaged(dataDir, index, reference, resolve(to));
            log(`${to}: ${files} files (${bytes(size)}) staged in ${reference.source}/${reference.folder}, set ${nth} of ${references.length}, first written ${localTime(new Date(reference.firstWriteMs))}`);
          } finally {
            index.close();
          }
        },
        catch: (error) => error as Error,
      });
    } else if (what === "to-copies") {
      const { folders, files } = yield* stagedToCopies(dataDir);
      log(`${files} staged files of ${folders} sessions written out as copies, each read back: put the code from before back before the next pass, as this code's brings them together again`);
    } else if (what === "to-json") {
      for (const { source, files, left } of yield* recordsToJson(dataDir)) log(`${source}: ${files} files and ${left} versions that left written out as JSON, and read back the same`);
      log("the transcripts' records are JSON files again: put the code from before 31 December 2026 back before the next pass, as this code's moves them to the database again");
    } else if (what === undefined) {
      const dryRun = values["dry-run"] ?? false;
      yield* takeTranscripts(dataDir, { log, dryRun });
      if ((yield* takeComputers(dataDir, { log, dryRun })) > 0) process.exitCode = 1;
      if (!dryRun) yield* recountTranscripts(dataDir);
    } else return yield* Effect.fail(new Error(`transcripts takes nothing, check, restore, staged, leave, status, to-copies or to-json, not ${JSON.stringify(what)}`));
  }).pipe(
    Effect.catch((error: Error) =>
      Effect.sync(() => {
        log(`ERROR ${error.message}`);
        process.exitCode = 1;
      }),
    ),
  );
  await runMain(program);
  process.exit();
}

let db: DatabaseSync;
try {
  db = openForPass(dataDir, values.core ? resolve(values.core) : undefined).db;
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

try {
  switch (command) {
    case "retag": {
      const started = Date.now();
      const context = readContext({ saved: checkedRecords(db, dataDir) });
      if (context.t3.problem) console.error(`The rules run without T3's live records: ${context.t3.problem}`);
      const result = retag(db, context);
      console.log(retagLine({ ...result, ms: Date.now() - started }));
      break;
    }
    case "tags": {
      const counts = tagCounts(db);
      if (values.json) {
        console.log(JSON.stringify(counts, null, 2));
        break;
      }
      let last = "";
      for (const row of counts) {
        const head = `${row.target === "turn" ? "turns" : "sessions"} by ${row.family}`;
        if (head !== last) console.log(`\n${head}`);
        last = head;
        console.log(`  ${row.value.padEnd(22)} ${n(row.count).padStart(9)}${row.guesses ? `  (${n(row.guesses)} guessed)` : ""}${row.hand ? `  (${n(row.hand)} by hand)` : ""}`);
      }
      break;
    }
    case "summary": {
      const by = values.by ?? "who";
      const columns = ["who", "device", "channel", "tool", "app", "session_kind", "task", "project", "origin"];
      const column = by === "session" ? "session_kind" : by;
      if (!columns.includes(column)) throw new Error(`summary splits by one of ${[...FAMILIES, "origin"].join(", ")}`);
      const grain = values.grain ?? "month";
      if (!["day", "week", "month"].includes(grain)) throw new Error("--grain is day, week or month");
      const rows = db.prepare(`SELECT at, ${column} AS value FROM (${PROMPTS_SQL})`).all() as Array<{ at: number; value: string }>;
      const bucket = (at: number) => {
        const day = dayKey(at);
        if (grain === "day") return day;
        if (grain === "month") return day.slice(0, 7);
        const date = new Date(`${day}T00:00:00Z`);
        date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
        return `week of ${date.toISOString().slice(0, 10)}`;
      };
      const table = new Map<string, Map<string, number>>();
      const totals = new Map<string, number>();
      for (const row of rows) {
        const b = bucket(row.at);
        const value = row.value || "(none)";
        const counts = table.get(b) ?? new Map<string, number>();
        counts.set(value, (counts.get(value) ?? 0) + 1);
        table.set(b, counts);
        totals.set(value, (totals.get(value) ?? 0) + 1);
      }
      const order = [...totals].sort((a, b) => b[1] - a[1]).map(([value]) => value);
      if (values.json) {
        console.log(JSON.stringify({ by, grain, values: order, buckets: [...table].sort().map(([b, counts]) => ({ bucket: b, ...Object.fromEntries(counts) })) }, null, 2));
        break;
      }
      console.log(`Prompts by ${by}, a ${grain} at a time (${n(rows.length)} in all)`);
      console.log(["".padEnd(20), ...order.map((v) => v.padStart(14))].join(""));
      for (const [b, counts] of [...table].sort()) console.log([b.padEnd(20), ...order.map((v) => n(counts.get(v) ?? 0).padStart(14))].join(""));
      console.log(["all".padEnd(20), ...order.map((v) => n(totals.get(v)!).padStart(14))].join(""));
      break;
    }
    case "rules":
      for (const rule of RULES) console.log(`${rule.id}: ${rule.about}`);
      break;
    case "words": {
      // Beside the module's database it was opened as: a trial's (--core) has its own.
      const words = openWords(join(dirname(values.core ? resolve(values.core) : aiUsageFile(dataDir)), WORDS_DB));
      try {
        if (args[0] === "status") {
          const rows = words.prepare("SELECT origin, count(*) AS turns, count(text) AS kept, sum(length(text)) AS chars FROM said GROUP BY origin ORDER BY origin").all() as Array<{ origin: string; turns: number; kept: number; chars: number | null }>;
          for (const row of rows) console.log(`${row.origin}: ${n(row.turns)} turns, ${n(row.kept)} with their words (${n(row.chars ?? 0)} characters)`);
          const unread = words.prepare("SELECT unread, count(*) AS n FROM said WHERE unread IS NOT NULL GROUP BY unread ORDER BY 2 DESC").all() as Array<{ unread: string; n: number }>;
          for (const row of unread) console.log(`  ${n(row.n)} not read: ${row.unread}`);
          if (rows.length === 0) console.log("The word index is empty: npm run module -- ai-usage words builds it.");
          break;
        }
        if (args.length > 0) throw new Error(`words takes nothing or status, not ${JSON.stringify(args.join(" "))}`);
        const synced = await runMain(syncAllWords(db, words, dataDir, { again: values.again ?? false, nas: { restic: openNasRestic }, log: (line) => console.log(line) }).pipe(
          Effect.catch((error) => Effect.sync(() => {
            console.error(error.message);
            process.exitCode = 1;
            return null;
          })),
        ));
        if (synced) console.log(wordsLine(synced));
      } finally {
        words.close();
      }
      break;
    }
    case "tag": {
      const [event, family, ...value] = args;
      if (!event || !family || value.length === 0) throw new Error('tag <event> <family> <value> --why "<the captain\'s words>"');
      if (!values.why) throw new Error("give the captain's words for it with --why");
      tagByHand(db, Number(event), family, value.join(" "), values.why);
      console.log(`Tagged event ${event} ${family} ${value.join(" ")} by hand; npm run module -- ai-usage untag ${event} ${family} takes it off.`);
      break;
    }
    case "untag": {
      const [event, family] = args;
      if (!event || !family) throw new Error("untag <event> <family>");
      console.log(untagByHand(db, Number(event), family) ? `Took the hand tag in ${family} off event ${event}.` : `Event ${event} had no hand tag in ${family}.`);
      break;
    }
    case "causes": {
      const kept = {
        causes: db.prepare("SELECT source, effect, method, confidence, count(*) AS count FROM llm_cause GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4").all(),
        usage: db.prepare("SELECT usage_status, count(*) AS count FROM llm_t3_turn GROUP BY 1 ORDER BY 2 DESC").all(),
        matches: db.prepare("SELECT coalesce(match_method, '(none)') AS method, coalesce(confidence, '') AS confidence, count(*) AS count FROM llm_t3_prompt WHERE session IS NOT NULL GROUP BY 1, 2").all(),
      };
      const split = partition(db);
      if (values.json) {
        console.log(JSON.stringify({ ...kept, ...split }, null, 2));
        break;
      }
      const rows = (list: unknown[]) => (list as Array<Record<string, unknown>>).map((r) => `  ${Object.entries(r).filter(([k]) => k !== "count").map(([, v]) => v).join(" ").padEnd(40)} ${n(r.count as number).padStart(9)}`);
      console.log(["Causes kept", ...rows(kept.causes), "T3 provider turns by usage status", ...rows(kept.usage), "T3 prompts that ran, by match to the tools' prompts", ...rows(kept.matches)].join("\n"));
      const pct = (part: number, whole: number) => (whole ? `${((100 * part) / whole).toFixed(1)}%` : "-");
      console.log(`\nTokens by the prompt that started the work (the warehouse's totals: ${n(split.control.output)} output, ${n(split.control.input)} input; ${n(split.unmeasured)} sessions unmeasured)`);
      for (const b of split.buckets) {
        const label = [b.origin, b.basis, b.via ? `via ${b.via}` : "", b.confidence ?? ""].filter(Boolean).join(" ");
        console.log(`  ${label.padEnd(44)} ${n(b.output).padStart(14)} out ${pct(b.output, split.control.output).padStart(7)} ${n(b.input).padStart(16)} in ${pct(b.input, split.control.input).padStart(7)}  ${n(b.replies)} replies`);
      }
      break;
    }
    default:
      throw new Error(`no command ${JSON.stringify(command)}: npm run module -- ai-usage --help`);
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  db.close();
}
