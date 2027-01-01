// The day reconcile's command (README.md), `npm run module -- reconcile`, through the archive's server, which alone
// opens the archive (server/http.ts, from this Mac alone):
//
//   npm run module -- reconcile status   whether the nightly job is on, the latest days run and every day with a
//                                        conflict still open, and how many of its conflicts wait on each
//   npm run module -- reconcile day <day> [--to <day>] [--dry-run] [--json]
//                                        runs the reconcile over a day now (or each day of a range, the earliest
//                                        first), whether the nightly job is on or not, and says its counts; with
//                                        --dry-run, writes nothing and says, for each day, every event it would file
//                                        or change, with its time, how that time is known, its sources and how sure it
//                                        would be, what it would ask him, and what it would leave alone; --json prints
//                                        the server's answers as they are
//   npm run module -- reconcile plans <day> [--to <day>] [--json]
//                                        runs the plans of a day alone (or of each day of a range, the earliest first,
//                                        any length): the plans no name places placed from where he was, his journals'
//                                        words on them kept, each checked and kept with its standing; nothing of meals
//                                        or photos, and no run kept. Over his history: days with no plan read nothing.
//                                        Says how to answer the conflicts it found
//   npm run module -- reconcile gone [--force]
//                                        takes the photos gone from his library out of their events now; --force past
//                                        the guard against a library read wrong
//   npm run module -- reconcile nightly on|off
//                                        switches the nightly job (his journal filed, the 06:00 backstop, late photos,
//                                        the start-up catch-up); takes effect at once, no restart
//
// A run and a dry run wait for any run under way, and a run for the photos the server loads: Node's own client waits
// as long as it takes (server/post.ts).

import { parseArgs } from "node:util";
import { DATA_OPTION, onlyFor } from "life-archive/sdk/command.ts";
import { addDays, archiveUrl, isDay } from "life-archive/sdk/server.ts";
import { post } from "./server/post.ts";
import { daysPath, gonePath, nightlyPath, runPath, type DayPlan, type DayRunShown, type GoneAnswer, type NightlyAnswer, type PlansDayRun, type ReconcileDays } from "./wire.ts";

const USAGE = "Usage: npm run module -- reconcile status | day <YYYY-MM-DD> [--to <YYYY-MM-DD>] [--dry-run] [--json] | plans <YYYY-MM-DD> [--to <YYYY-MM-DD>] [--json] | gone [--force] | nightly on|off";

/** The most days one range of whole runs runs (a range of plans alone runs any length). */
const MOST_DAYS = 31;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { ...DATA_OPTION, to: { type: "string" }, "dry-run": { type: "boolean" }, json: { type: "boolean" }, force: { type: "boolean" } },
});
const [command = "status", what] = positionals;
onlyFor(["day"], "--dry-run", values["dry-run"], command);

/** POSTs `body` to the server's `path`; the answer, or throws its error. */
async function ask<T>(path: string, body: unknown): Promise<T> {
  const { status, json } = await post(`${archiveUrl()}${path}`, body);
  if (status !== 200) throw new Error((json as { error?: string }).error ?? `the server answered ${status}`);
  return json as T;
}

/** A run in lines. */
function runLines(run: Omit<DayRunShown, "day" | "at" | "done">): string[] {
  return [
    `  read: journals ${run.journals}; ${run.photos} photos ${!run.pictures ? "(not loaded: run without pictures)" : run.unlooked === null ? "gathered" : `(not looked at: models missing, ${run.unlooked})`}; ${run.calls} AI questions; ${run.seconds.toFixed(1)} s`,
    `  meals: ${run.meals} meal photos, ${run.described} described, ${run.joined} joined, ${run.made} made from his journal, ${run.alone} from photos alone, ${run.worded} given his words since`,
    `  times and titles: ${run.retimed} retimed by photos, ${run.corrected} retitled by his later words; ${run.erased} meals it had made of a kind it no longer logs erased`,
    `  plans: ${run.planWords} his journal's words, ${run.inferred} inferred from his data, ${run.folded} folded into a hangout of the same outing; ${run.attached} photos attached to workouts, plans, hangouts and calls`,
    `  walks: ${run.walks} of his phone's confirmed by his journal's words`,
    `  his holding list: ${run.heldJoined} details joined to events, ${run.heldMade} made events, ${run.heldAsked} with no event found, to ask him`,
    `  conflicts to settle: ${run.conflicts}`,
    ...(run.error === null ? [] : [`  did not finish: ${run.error}`]),
  ];
}

/** A dry run in lines: every event, what it would ask, what it would leave alone. */
function planLines(plan: DayPlan): string[] {
  const lines = [`${plan.day} (a dry run: nothing written)`, ...runLines(plan.counts)];
  lines.push(plan.events.length === 0 ? "  No event would be filed or changed." : "  Events:");
  for (const event of plan.events) {
    const time = event.time === null ? "no time" : `${event.time}${event.basis ? ` (${event.basis}${event.timeSource ? `: ${event.timeSource}` : ""})` : ""}`;
    lines.push(`  - ${event.does.join(", ") || "as it is"}: ${event.kind} "${event.title}" at ${time}; ${event.confidence ?? "no confidence said"}${event.entry === null ? ", a new entry" : ""}`);
    if (event.note) lines.push(`      note: ${event.note}`);
    for (const source of event.sources) lines.push(`      ${source.source} (${source.role}, ${source.how}): ${source.words}`);
  }
  if (plan.conflicts.length + plan.asks.length > 0) lines.push("  It would ask him:");
  for (const one of plan.asks) lines.push(`  - ${one}`);
  for (const conflict of plan.conflicts) lines.push(`  - ${conflict.kind}: he said ${conflict.said}; the data says ${conflict.data}. ${conflict.answers.map((one) => `${one.answer}: ${one.label}`).join(" / ")}`);
  if (plan.folded.length > 0) lines.push("  It would fold into a hangout of the same outing:");
  for (const one of plan.folded) lines.push(`  - ${one}`);
  if (plan.erased.length > 0) lines.push("  It would erase:");
  for (const one of plan.erased) lines.push(`  - ${one}`);
  if (plan.leftAlone.length > 0) lines.push("  It would leave alone:");
  for (const one of plan.leftAlone) lines.push(`  - ${one}`);
  return lines;
}

try {
  if (command === "status") {
    const answer = (await (await fetch(`${archiveUrl()}${daysPath()}`)).json()) as ReconcileDays & { error?: string };
    if (answer.error) throw new Error(answer.error);
    if (values.json) console.log(JSON.stringify(answer, null, 2));
    else {
      console.log(`The nightly job is ${answer.nightly ? "on" : "off (days run by hand alone)"}.`);
      for (const { day, run, open } of answer.days) {
        const ran = run === null ? "no run of its own (its plans alone run)" : `${run.done ? "done" : "not done"}${run.error ? `, did not finish: ${run.error}` : ""}; journals ${run.journals}; ${run.pictures && run.unlooked === null ? "with" : "without"} pictures${run.unlooked === null ? "" : " (photos not looked at: models missing)"}`;
        console.log(`${day}: ${ran}; ${open} conflicts to settle`);
      }
    }
  } else if (command === "day" && what && isDay(what)) {
    const last = values.to ?? what;
    if (!isDay(last) || last < what) throw new Error("--to is a day, YYYY-MM-DD, not before the first");
    if (addDays(what, MOST_DAYS - 1) < last) throw new Error(`at most ${MOST_DAYS} days at once`);
    for (let day = what; day <= last; day = addDays(day, 1)) {
      if (values["dry-run"]) {
        const plan = await ask<DayPlan>(runPath(), { day, dryRun: true });
        console.log(values.json ? JSON.stringify(plan, null, 2) : planLines(plan).join("\n"));
      } else {
        const run = await ask<DayRunShown>(runPath(), { day });
        console.log(values.json ? JSON.stringify(run, null, 2) : [`${day}: ${run.error === null ? "reconciled" : "did not finish"}`, ...runLines(run)].join("\n"));
        if (run.error !== null) process.exitCode = 1;
      }
    }
  } else if (command === "plans" && what && isDay(what)) {
    const last = values.to ?? what;
    if (!isDay(last) || last < what) throw new Error("--to is a day, YYYY-MM-DD, not before the first");
    let found = 0;
    for (let day = what; day <= last; day = addDays(day, 1)) {
      const run = await ask<PlansDayRun>(runPath(), { day, plans: true });
      found += run.conflicts;
      if (values.json) console.log(JSON.stringify(run));
      else if (run.plans > 0 || run.error !== null) {
        const said = `${run.plans} plans; journals ${run.journals}; ${run.placesAsked} asked where${run.placed.length > 0 ? `, placed at ${run.placed.join(", ")}` : ""}${run.unreached > 0 ? `, ${run.unreached} not looked up (the map unreachable)` : ""}; ${run.planWords} his journal's words, ${run.inferred} inferred, ${run.folded} folded into hangouts; ${run.conflicts} conflicts; ${run.calls} AI questions; ${run.seconds.toFixed(1)} s`;
        console.log(`${day}: ${run.error === null ? said : `did not finish (${said}): ${run.error}`}`);
      }
      if (run.error !== null) process.exitCode = 1;
    }
    if (found > 0 && !values.json) console.log(`${found} conflicts found; each not yet answered waits for his answer: each day with one is listed on the Events page's Reconcile (and by \`npm run module -- reconcile status\`), and an agent settles one at his word with reconcile_settle.`);
  } else if (command === "gone") {
    const answer = await ask<GoneAnswer>(gonePath(), { force: values.force === true });
    if (answer === null) console.log("No library is loaded (none since the server started, the made-up library, or the photos module off): nothing is known gone.");
    else if ("skipped" in answer) console.log(answer.skipped);
    else console.log(`${answer.dropped} photos taken out of their events; ${answer.erased} meals made from photos alone erased with them, ${answer.kept} kept as he edited them.`);
  } else if (command === "nightly" && (what === "on" || what === "off")) {
    const answer = await ask<NightlyAnswer>(nightlyPath(), { on: what === "on" });
    console.log(`The nightly job is ${answer.nightly ? "on: each day runs once his journal is filed, and at 06:00 as a backstop" : "off: days run by hand alone"}.`);
  } else {
    console.log(USAGE);
    if (command !== "help") process.exitCode = 2;
  }
} catch (error) {
  console.error(`The archive's server at ${archiveUrl()}: ${(error as Error).message}`);
  process.exitCode = 1;
}
