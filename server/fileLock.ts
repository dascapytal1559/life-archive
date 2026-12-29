// One exclusive lock on one file, between processes on one machine: who holds it goes, the others wait their turn, each
// up to a limit. The heavy-run queue (heavyLock.ts: test runs and the big local models) and the export browser's hold
// (exportBrowser/hold.ts: the jobs that drive it) are its two, each with its own file and its own words.
//
// The lock is held by the system's own tool, whichever is there: lockf -k (macOS, the BSDs) or flock (Linux). It runs a
// small holder that says when it has the lock and keeps it until its input closes: when the run lets it go, and when
// the process that took it ends however it ends, so a crashed run never leaves the lock taken. With neither tool, a
// run goes at once and says so. A wait has a limit, and a run that waited past it fails saying so (LockNotTaken, its
// timedOut set), so a stuck holder shows up as a failure rather than a silent queue; a limit of 0 tries once. A wait
// given up (its signal aborted) takes nothing. A run started under the lock already (wrapped in `lockf -k <the same
// file>` by whoever started it: without -k the file goes with that lock, and two runs can then hold locks on two
// different files) sees, after a second, that a process it runs under holds it, and goes on in that turn instead of
// waiting on itself.

import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { accessSync, constants, mkdirSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";

/** A lock's words, for the lines it prints and its failures' messages. */
export interface LockWords {
  /** Its name, after "the": "heavy-run lock". */
  readonly name: string;
  /** Whose turn it waits for, in its wait's line: "another heavy run". */
  readonly other: string;
  /** Who still holds it when a wait runs out: "another heavy run (a test run or a big local model)". */
  readonly holder: string;
}

/** The exit status each tool is made to give when the wait ran out (lockf's own EX_TEMPFAIL; flock's set with -E). */
const TIMED_OUT = 75;

/** The holder the tool runs once it has the lock: it says so, then keeps the lock until its input closes. */
const HOLDER = ["/bin/sh", "-c", "echo held && cat >/dev/null"];

/** A wait's limit in words: seconds under two minutes, minutes above. */
const span = (seconds: number): string => (seconds < 120 ? `${seconds} s` : `${Math.round(seconds / 60)} min`);

/** A lock tool found on the PATH, and the arguments that wait at most `seconds` for `file` and then run `command`. */
interface LockTool {
  readonly path: string;
  readonly args: (file: string, seconds: number, command: readonly string[]) => string[];
}

const TOOLS: ReadonlyArray<{ readonly name: string; readonly args: LockTool["args"] }> = [
  // -k keeps the file when the lock is let go: without it two waiters can end up holding locks on two different files.
  { name: "lockf", args: (file, seconds, command) => ["-k", "-t", String(seconds), file, ...command] },
  { name: "flock", args: (file, seconds, command) => ["-w", String(seconds), "-E", String(TIMED_OUT), file, ...command] },
];

/** The first lock tool on `path` (lockf, then flock), or null when there is neither. */
export function lockTool(path = process.env.PATH ?? ""): LockTool | null {
  for (const { name, args } of TOOLS) {
    for (const folder of path.split(delimiter).filter(Boolean)) {
      const candidate = join(folder, name);
      try {
        accessSync(candidate, constants.X_OK);
        return { path: candidate, args };
      } catch {
        // not here
      }
    }
  }
  return null;
}

/**
 * A lock taken: `release` lets it go (the next run waiting takes it) and resolves once the lock is free, so whoever
 * awaits it can take the lock again at once; calling it again only waits for the same end.
 */
export interface HeldLock {
  readonly file: string;
  /** How long the run waited for it, in milliseconds. */
  readonly waitedMs: number;
  readonly release: () => Promise<void>;
}

/** The lock could not be taken: the wait ran out (timedOut), the tool failed, or the wait was given up. Its message says which, and what to do. */
export class LockNotTaken extends Error {
  /** Whether it was the wait that ran out, another run holding the lock past it. */
  readonly timedOut: boolean;
  constructor(message: string, timedOut = false) {
    super(message);
    this.timedOut = timedOut;
  }
}

export interface TakeOptions {
  /** The lock's file. Empty or unset: no lock. */
  readonly file: string | null | undefined;
  readonly words: LockWords;
  /** What is waiting, for the lines it prints ("the test run", "the Safari check", "Nemotron"). */
  readonly what: string;
  /** The longest it waits; 0 tries once. */
  readonly waitSeconds: number;
  /** Where to say that it waits and how long it waited; nothing is said of a lock taken at once. */
  readonly say?: (line: string) => void;
  /** The PATH the tool is looked for on. */
  readonly path?: string;
  /** Aborted, the wait is given up: the tool is stopped, nothing is taken, and the promise rejects with LockNotTaken. */
  readonly signal?: AbortSignal;
}

/**
 * Takes the lock, waiting for whoever holds it; null when no lock is named or no tool is there (said).
 * Rejects with LockNotTaken when the wait runs out, the tool fails or the wait is given up (`signal`).
 */
export async function takeFileLock({ file, words, what, waitSeconds, say = (line) => console.log(line), path, signal }: TakeOptions): Promise<HeldLock | null> {
  if (file === undefined || file === null || file === "") return null;
  const at = resolve(file);
  const tool = lockTool(path);
  if (tool === null) {
    say(`The ${words.name} is ${at}, but this machine has neither lockf nor flock, so ${what} runs without waiting its turn.`);
    return null;
  }
  if (signal?.aborted) throw new LockNotTaken(`The wait for the ${words.name} ${at} was given up before it began.`);
  mkdirSync(dirname(at), { recursive: true });
  const started = Date.now();
  const holder = spawn(tool.path, tool.args(at, waitSeconds, HOLDER), { stdio: ["pipe", "pipe", "pipe"] });
  // The system frees the lock as the tool ends, which is some time after its holder's input closes. Listened for from
  // the start: a holder ended from outside before its release says so only once.
  const ended = new Promise<void>((done) => holder.once("exit", () => done()));
  // Given up: the tool is stopped, and its holder, should it have started, sees its input close and ends.
  const giveUp = () => {
    holder.stdin?.end();
    holder.kill();
  };
  signal?.addEventListener("abort", giveUp, { once: true });
  // Not yet held after a second: either another run has it, or this run was started under it (a run wrapped in
  // `lockf -k <the same file>` by whoever started it), which would wait on itself for the whole limit.
  const taking = held(holder, at, waitSeconds, tool.path, words, signal);
  let timer: NodeJS.Timeout | undefined;
  const underAncestor = new Promise<number>((found) => {
    timer = setTimeout(() => {
      const ancestor = holdingAncestor(at);
      if (ancestor !== null) found(ancestor);
      else if (waitSeconds > 0) say(`Waiting for ${words.other} to finish before ${what} (the lock ${at}, at most ${span(waitSeconds)})...`);
    }, 1000);
  });
  let ancestor: number | void;
  try {
    ancestor = await Promise.race([taking, underAncestor]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", giveUp);
  }
  if (typeof ancestor === "number") {
    taking.catch(() => {});
    holder.kill();
    say(`The ${words.name} ${at} is held by process ${ancestor}, which this run was started under, so ${what} runs in that turn.`);
    return null;
  }
  // Held, the holder must not keep this process alive: the process's end closes its input, which lets the lock go.
  holder.unref();
  for (const stream of [holder.stdin, holder.stdout, holder.stderr]) (stream as unknown as { unref?: () => void } | null)?.unref?.();
  const waitedMs = Date.now() - started;
  if (waitedMs >= 1000) say(`Took the ${words.name} after ${Math.round(waitedMs / 1000)} s; ${what} starts now.`);
  return {
    file: at,
    waitedMs,
    release: () => {
      // Unreferenced, the holder would let this process end in the middle of the wait.
      holder.ref();
      holder.stdin?.end();
      return ended;
    },
  };
}

/**
 * The process this one runs under (its parent, theirs, and so on) that has `file` open, or null: one that has it open
 * holds the lock, as no command of a lock tool still waiting has started. Read with lsof and ps; null where either is
 * missing or fails, and the run then waits as any other.
 */
export function holdingAncestor(file: string, pid = process.pid): number | null {
  try {
    const open = new Set(execFileSync("lsof", ["-t", file], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\n").filter(Boolean).map(Number));
    const parents = new Map(
      execFileSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
        .split("\n")
        .map((line) => line.trim().split(/\s+/).map(Number))
        .filter((pair): pair is [number, number] => pair.length === 2 && pair.every(Number.isInteger)),
    );
    for (let at = parents.get(pid); at !== undefined && at > 1; at = parents.get(at)) if (open.has(at)) return at;
  } catch {
    // lsof says nothing (exit 1) when no process has the file open; either tool may be missing.
  }
  return null;
}

/** Resolves once `holder` says it has the lock; rejects, saying why, when it ends before that. */
function held(holder: ChildProcess, file: string, waitSeconds: number, tool: string, words: LockWords, given: AbortSignal | undefined): Promise<void> {
  return new Promise((done, failed) => {
    let out = "";
    let err = "";
    holder.stdout!.setEncoding("utf8").on("data", (chunk: string) => {
      out += chunk;
      if (out.includes("held\n")) done();
    });
    holder.stderr!.setEncoding("utf8").on("data", (chunk: string) => (err += chunk));
    holder.on("error", (error) => failed(new LockNotTaken(`${tool} could not be started to take the ${words.name} ${file}: ${error.message}`)));
    holder.on("exit", (code, signal) => {
      if (out.includes("held\n")) return;
      if (code === TIMED_OUT) {
        failed(new LockNotTaken(`Waited ${span(waitSeconds)} for the ${words.name} ${file}, which ${words.holder} still holds, and gave up. If none is going (a stuck or forgotten one), find its holder with: lsof ${file}`, true));
      } else if (given?.aborted) {
        failed(new LockNotTaken(`The wait for the ${words.name} ${file} was given up.`));
      } else {
        failed(new LockNotTaken(`${tool} could not take the ${words.name} ${file} (${signal ?? `exit ${code}`})${err.trim() ? `: ${err.trim()}` : ""}`));
      }
    });
  });
}
