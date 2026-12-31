// FirstMate's provenance (provenance.ts), for an installation whose agents FirstMate runs: configured by FIRSTMATE_HOME
// (its home; none when unset). Read only, never changed. Once the archive has saved its records (savedRecords.ts), they are
// read there, by the paths they have in its home, and its home itself is never read again: only its path is asked of, as that is
// where its sessions ran.
//
// Its prompt shapes, as its own code writes them, each kept as a marker:
//   - its operational input (bin/fm-operational-input.sh): U+2063 "FIRSTMATE_OP: v1 <kind>: <body>", which some
//     harnesses strip of its U+2063, a launch brief when its kind is launch-brief; its record-backed doorbell,
//     ": Firstmate operational input waiting: read '<record>' and handle ...", which is what the record holds while
//     firstmate keeps it (a week); and the legacy wake-ups it still parses (the watcher's, the session start's, the
//     turn-end guard's)
//   - its steering doorbell (bin/fm-task-inbox-lib.sh): ": Firstmate instruction waiting: list ..."
//   - its words to a secondmate: the carrier "[fm-from-firstmate]"
// Nothing else is taken from the text: a worker's task comes from its records, never from what its launch brief says.
//
// Its records, in its home: each task's folder (data/<task>/, which every task keeps) and its launch brief's setup line
// (the project whose worktree it was given) and time, each live task's state/<task>.meta (its t3_thread_id), the T3
// thread that is firstmate's own (state/t3-main-thread), and the secondmates' homes (data/secondmates.md).
//
// What they give the rules: a session is a worker's (session kind `worker`, its `task`) when its T3 thread is a live
// task's, or a launch brief is among its first prompts (its task the brief written nearest its start for its project);
// firstmate's own (`firstmate-main`) on its T3 thread, or in its home; a secondmate's in a secondmate's home or begun
// with firstmate's words. Its prompts are firstmate's (`who`), by `initial-instructions`, `inbox-note` or `steer`, and
// its wake-ups the system's; the folders under its home are its projects'.
//
// An incident intake (a production alert interrupting its thread) sends each alert
// through T3's tools with the client request id `incident-<id>`, which T3 keeps in the message's id
// (`message:mcp:<client>:thread-send:incident-<id>`): the system's, by `incident`. Any other message through T3's tools
// into its own thread with no sending thread is a program's (its scripts' wakes), by guess; a worker's names its thread.
//
// And the work-cause import (causes.ts) the T3 prompt its records name as the cause of each task, steer and note
// (readFirstmateCauses), from those records' headers alone.

import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, relative } from "node:path";
import { visible } from "./markers.ts";
import { causeRefOf, type Orchestrator, type Provenance, type RecordedCause, type Said } from "./provenance.ts";
import { projectOf, under, type SessionKind, type SessionRecord } from "./rules.ts";

/** What a prompt's text can say it is, by FirstMate's shapes. */
export const FIRSTMATE_MARKERS = [
  "launch-brief", // firstmate's brief that starts a worker
  "operational", // firstmate's other operational input (a wake-up, a session start, a turn-end guard, an outcome)
  "operational-doorbell", // firstmate's doorbell for an operational record no longer there to say what it held
  "steer-doorbell", // firstmate's steering doorbell: an instruction waiting in the worker's inbox
  "from-firstmate", // firstmate's words to a secondmate
] as const;
export type FirstmateMarker = (typeof FIRSTMATE_MARKERS)[number];

/**
 * What `text` (a prompt's, whole) is by FirstMate's shapes, or null. An operational doorbell is what the record it
 * names holds, read with `openRecord` (firstmate prunes its records after about a week; one gone is
 * "operational-doorbell").
 */
export function firstmateMarkerOf(text: string, openRecord: (path: string) => string | null = (path) => readRecord(path)): FirstmateMarker | null {
  const t = visible(text);
  if (t.startsWith("FIRSTMATE_OP: v1 launch-brief:")) return "launch-brief";
  if (t.startsWith("FIRSTMATE_OP:")) return "operational";
  const doorbell = /^: Firstmate operational input waiting: read '([^']+)'/.exec(t);
  if (doorbell) {
    const record = openRecord(doorbell[1]);
    if (record === null) return "operational-doorbell";
    return firstmateMarkerOf(record, () => null) === "launch-brief" ? "launch-brief" : "operational";
  }
  if (t.startsWith(": Firstmate instruction waiting:")) return "steer-doorbell";
  if (t.startsWith("[fm-from-firstmate]")) return "from-firstmate";
  // The supervision host's wake (.pi/extensions/lib/fm-branch-dispatch.ts' branchWakePrompt), its dialog mirror at its head when there is one.
  if (t.startsWith("FIRSTMATE SUPERVISION WAKE:") || t.startsWith("MAIN DIALOG MIRROR (read-only context:")) return "operational";
  if (t.startsWith("FIRSTMATE WATCHER WAKE:") || t.startsWith("Run `bin/fm-session-start.sh` now") || t.startsWith("TURN WOULD END BLIND") || t.startsWith("Supervisor escalate (")) {
    return "operational";
  }
  return null;
}

/**
 * An operational record's envelope, read only from where firstmate keeps them (<home>/state/operational-inbox/<name>.msg);
 * null when it is not there. With `saved`, one under its home is read where its records are saved.
 */
export function readRecord(path: string, saved?: { home: string; records: string }): string | null {
  if (!/\/state\/operational-inbox\/[0-9a-z-]+\.msg$/.test(path)) return null;
  const file = saved && under(path, saved.home) ? join(saved.records, relative(saved.home, path)) : path;
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

/** firstmate's records (see the top of this file). */
export interface FirstmateRecords {
  /** Its home (FIRSTMATE_HOME). */
  home: string;
  tasks: Set<string>;
  /** Each live task's T3 thread. */
  taskOfThread: Map<string, string>;
  mainThread: string | null;
  secondmateHomes: string[];
  /** Each task's launch brief: the project it names ("a disposable git worktree of <project>") and when it was written. */
  briefs: Array<{ task: string; project: string | null; at: number }>;
}

/** No records yet, in `home`. */
export const noRecords = (home: string): FirstmateRecords => ({ home, tasks: new Set(), taskOfThread: new Map(), mainThread: null, secondmateHomes: [], briefs: [] });

/** firstmate's records in `folder` (see the top of this file), those of the home it has or had at `home`; none when the home is not there. Throws when saved ones are not. */
export function readFirstmate(home: string, folder = home): FirstmateRecords {
  if (folder !== home && !existsSync(folder)) throw new Error(`FirstMate's saved records are gone from ${folder}`);
  const records = noRecords(home);
  const data = join(folder, "data");
  const state = join(folder, "state");
  if (existsSync(data)) {
    for (const name of readdirSync(data)) {
      const brief = join(data, name, "launch-brief.md");
      if (existsSync(brief)) {
        records.tasks.add(name);
        // Only its setup line is read: which project's worktree the task was given.
        const project = /disposable git worktree of ([\w.-]+)/.exec(readFileSync(brief, "utf8").slice(0, 20_000))?.[1] ?? null;
        records.briefs.push({ task: name, project, at: statSync(brief).mtimeMs });
      } else if (existsSync(join(data, name, "brief.md"))) records.tasks.add(name);
    }
    const registry = join(data, "secondmates.md");
    if (existsSync(registry)) records.secondmateHomes = [...readFileSync(registry, "utf8").matchAll(/\bhome\s*[=:|]\s*`?([~/][^\s`|]+)/g)].map((m) => m[1].replace(/^~(?=\/)/, homedir()));
  }
  if (existsSync(state)) {
    for (const name of readdirSync(state)) {
      if (!name.endsWith(".meta")) continue;
      // Kept whole: T3's own id for a thread an agent launched begins "mcp:".
      const thread = /^t3_thread_id=(\S+)$/m.exec(readFileSync(join(state, name), "utf8"))?.[1];
      if (thread) records.taskOfThread.set(thread, name.slice(0, -".meta".length));
    }
    const main = join(state, "t3-main-thread");
    if (existsSync(main)) records.mainThread = readFileSync(main, "utf8").trim() || null;
  }
  return records;
}

/** What each of its markers says of who sent a prompt and how. */
const SAID: Record<FirstmateMarker, Said> = {
  "launch-brief": { who: "firstmate", channel: "initial-instructions" },
  operational: { who: "system", channel: "wake-up" },
  "operational-doorbell": { who: "system", channel: "wake-up", guess: true },
  "steer-doorbell": { who: "firstmate", channel: "inbox-note" },
  "from-firstmate": { who: "firstmate", channel: "steer" },
};

/** Whether a session's prompts (their markers, in order) hold a launch brief among the first three: a worker's session. */
export const begunByBrief = (markers: ReadonlyArray<string | undefined>): boolean => markers.slice(0, 3).includes("launch-brief");

/** A session's first prompt a doorbell whose record is gone: its launch brief, most likely. */
const RANG_FIRST: Said = { who: "firstmate", channel: "initial-instructions", guess: true };

const MAIN = "firstmate-main";

/** A T3 message an incident intake sent (with the client request id `incident-<id>`), by the id T3 gives it. */
const INCIDENT_MESSAGE = /^message:mcp:[^:]+:thread-send:incident-/;

/** What the rules ask firstmate, answered from its records. */
export function firstmateOrchestrator(records: FirstmateRecords): Orchestrator {
  const { home } = records;
  /** The task whose launch brief was written nearest the session's start, within five minutes, for the project it ran in. */
  const briefMatching = (s: SessionRecord): string | undefined => {
    const project = projectOf(s.project, orchestrator);
    let best: { task: string; off: number } | undefined;
    for (const brief of records.briefs) {
      if (brief.project === null || brief.project !== project) continue;
      const off = Math.abs(brief.at - s.at);
      if (off <= 5 * 60_000 && (!best || off < best.off)) best = { task: brief.task, off };
    }
    return best?.task;
  };
  const worker = (task: string | undefined, guess: boolean): SessionKind => ({ kind: "worker", ...(task ? { task } : {}), guess });
  const orchestrator: Orchestrator = {
    said: (marker, index) => (index === 0 && marker === "operational-doorbell" ? RANG_FIRST : Object.hasOwn(SAID, marker) ? SAID[marker as FirstmateMarker] : undefined),
    recordedKind(s, thread) {
      const briefed = begunByBrief(s.prompts.map((p) => p.facts.marker));
      const known = thread ? records.taskOfThread.get(thread) : undefined;
      if (known || briefed) return worker(known ?? briefMatching(s), false);
      // A doorbell first, its record gone: the launch brief of a worker on a harness that strips firstmate's marker.
      if (s.prompts[0]?.facts.marker === "operational-doorbell") return worker(briefMatching(s), true);
      if (thread && thread === records.mainThread) return { kind: MAIN, guess: false };
      return undefined;
    },
    placedKind: (s) =>
      records.secondmateHomes.some((peer) => under(s.project, peer)) || s.prompts[0]?.facts.marker === "from-firstmate" ? { kind: "secondmate", guess: false } : undefined,
    homeKind: (s) => (s.project === home ? MAIN : undefined),
    senderOf: (thread) => (thread === records.mainThread ? { who: "firstmate", guess: false } : records.taskOfThread.has(thread) ? { who: "worker", guess: true } : undefined),
    steererOf: (kind) => (kind.kind === MAIN ? { who: "system", guess: true, channel: "wake-up" } : { who: "firstmate", guess: false, channel: "steer" }),
    messageSaid: (messageId) => (INCIDENT_MESSAGE.test(messageId) ? { who: "system", channel: "incident" } : undefined),
    workerPrompt: { who: "firstmate", channel: "steer", guess: true },
    projectOf(path) {
      if (under(path, `${home}/projects`)) return path.slice(home.length + "/projects/".length).split("/")[0] || null;
      if (under(path, home)) return "firstmate";
      return undefined;
    },
  };
  return orchestrator;
}

/**
 * A record's header lines (key=value, up to its `--`), read from its first 8 KB only: its body is never read. A record
 * with a body and no `--` there has no header read; a task's .meta, all header, is read whole (`bodied` false).
 */
export function headerOf(path: string, { bodied = true } = {}): Map<string, string> {
  const header = new Map<string, string>();
  let fd: number | undefined;
  try {
    fd = openSync(path, "r");
    const buffer = Buffer.alloc(8192);
    const text = buffer.subarray(0, readSync(fd, buffer, 0, buffer.length, 0)).toString("utf8");
    const lines = text.split("\n");
    const end = lines.indexOf("--");
    if (bodied && end < 0) return new Map();
    for (const line of end < 0 ? lines : lines.slice(0, end)) {
      const eq = line.indexOf("=");
      if (eq > 0 && !header.has(line.slice(0, eq))) header.set(line.slice(0, eq), line.slice(eq + 1));
    }
  } catch {
    return new Map();
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  return header;
}

const filesIn = (dir: string, suffix: string): string[] => {
  try {
    return readdirSync(dir).filter((name) => name.endsWith(suffix)).map((name) => join(dir, name));
  } catch {
    return [];
  }
};

/**
 * The T3 prompts firstmate's records name as the causes of its work (bin/fm-t3-cause-lib.sh writes them, each the
 * JSON {"threadId", "runId"?, "messageId"}): each live task's (state/<task>.meta's caused_by, with its T3 thread), each
 * steer's (caused-by in its record in state/<task>.inbox/, handled/ too) and each note's (caused-by in
 * state/inbox/<id>.note, handled/ too). Only the records' headers are read, never a steer's or a note's words. A task's
 * record goes when the task does, so the archive keeps what each import finds (causes.ts).
 */
export function readFirstmateCauses(home: string): RecordedCause[] {
  const state = join(home, "state");
  const causes: RecordedCause[] = [];
  const add = (effect: RecordedCause["effect"], effectId: string, raw: string | undefined, more: { effectThread?: string; at?: number } = {}) => {
    const cause = raw === undefined ? null : causeRefOf(raw);
    if (cause) causes.push({ source: "firstmate", effect, effectId, cause, method: "recorded", confidence: "exact", ...more });
  };
  const threadOfTask = new Map<string, string>();
  for (const path of filesIn(state, ".meta")) {
    const task = basename(path, ".meta");
    const meta = headerOf(path, { bodied: false });
    const thread = meta.get("t3_thread_id");
    if (thread) threadOfTask.set(task, thread);
    const brief = join(home, "data", task, "launch-brief.md");
    add("task", task, meta.get("caused_by"), { ...(thread ? { effectThread: thread } : {}), ...(existsSync(brief) ? { at: statSync(brief).mtimeMs } : {}) });
  }
  for (const inbox of filesIn(state, ".inbox")) {
    const task = basename(inbox, ".inbox");
    const thread = threadOfTask.get(task);
    for (const path of [...filesIn(inbox, ".msg"), ...filesIn(join(inbox, "handled"), ".msg")]) {
      add("steer", `${task}/${basename(path, ".msg")}`, headerOf(path).get("caused-by"), { ...(thread ? { effectThread: thread } : {}), at: statSync(path).mtimeMs });
    }
  }
  const notes = join(state, "inbox");
  for (const path of [...filesIn(notes, ".note"), ...filesIn(join(notes, "handled"), ".note")]) {
    const header = headerOf(path);
    const at = Date.parse(header.get("at") ?? "");
    add("note", header.get("id") || basename(path, ".note"), header.get("caused-by"), Number.isFinite(at) ? { at } : {});
  }
  return causes;
}

/** FirstMate's provenance, for the home it has or had at `home`, its records read in `records`. */
export const firstmateProvenance = (home: string, records = home): Provenance => ({
  markerOf: (text) => firstmateMarkerOf(text, (path) => readRecord(path, { home, records })),
  begunAsWorker: begunByBrief,
  read: () => firstmateOrchestrator(readFirstmate(home, records)),
  causes: () => readFirstmateCauses(records),
});
