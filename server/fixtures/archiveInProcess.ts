// `npm run archive -- …` in the test's own process (archive/command.ts's archiveCommand), as a test of a command calls
// it: what it printed and the status it ended with, as a process of its own would give them, without the half second
// (three seconds and more on a busy machine) a new Node costs to start and load the modules. A test file keeps one test
// that starts the command as a real process for each family of commands (the entry's own work: --data read before
// anything loads, the settings, the status the process ends with); the rest call it here (docs/running.md's "Tests").
//
// It does what the entry does before the command: --data names the archive's folder (LIFE_ARCHIVE_DATA, as
// onDataFlag.ts sets it), with any variables the test gives, for the call alone. What the command prints to the
// console or writes to standard output and error is kept, not shown. A command that throws past its own handling ends
// as the process would, its error on standard error and status 1. Calls run one at a time: the console is the
// process's. Another command a test runs so goes through runHere, the same keeping of the
// console, the variables and the folder it runs in.

import { resolve } from "node:path";
import { parseArgs, format } from "node:util";
import { archiveCommand } from "../archive/command.ts";

/** What a command printed, and its exit status. */
export interface CommandRun {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

let running = false;

/** `npm run archive -- <args>` in this process, with `env` set for the call (a variable set to undefined is taken away). */
export async function runArchive(args: readonly string[], { env = {} }: { env?: Readonly<Record<string, string | undefined>> } = {}): Promise<CommandRun> {
  const { values } = parseArgs({ args: [...args], options: { data: { type: "string" } }, strict: false, allowPositionals: true });
  return runHere(() => archiveCommand(args), { env: { ...env, ...(typeof values.data === "string" ? { LIFE_ARCHIVE_DATA: resolve(values.data) } : {}) } });
}

/**
 * A command's `work` in this process as a process of its own would run it: with `env` set for the call (a variable set
 * to undefined is taken away), in the folder `cwd` (this process's own, unless named), what it printed kept, and its
 * status the number `work` gives (1, its error on standard error, when it throws).
 */
export async function runHere(work: () => Promise<number>, { env = {}, cwd }: { env?: Readonly<Record<string, string | undefined>>; cwd?: string } = {}): Promise<CommandRun> {
  if (running) throw new Error("runArchive and runHere run one command at a time: the console they keep is the process's (await each before the next)");
  const before = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  const was = process.cwd();
  const out: string[] = [];
  const err: string[] = [];
  const kept = { log: console.log, info: console.info, debug: console.debug, warn: console.warn, error: console.error, stdout: process.stdout.write, stderr: process.stderr.write };
  const into = (lines: string[]) => (...parts: unknown[]) => void lines.push(`${format(...parts)}\n`);
  const written = (lines: string[]) =>
    ((chunk: string | Uint8Array, ...rest: unknown[]) => {
      lines.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
      const done = rest.find((part) => typeof part === "function") as (() => void) | undefined;
      done?.();
      return true;
    }) as typeof process.stdout.write;
  running = true;
  try {
    setEnv(env);
    if (cwd !== undefined) process.chdir(cwd);
    console.log = console.info = console.debug = into(out);
    console.warn = console.error = into(err);
    process.stdout.write = written(out);
    process.stderr.write = written(err);
    let code: number;
    try {
      code = await work();
    } catch (error) {
      err.push(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
      code = 1;
    }
    return { code, stdout: out.join(""), stderr: err.join("") };
  } finally {
    Object.assign(console, { log: kept.log, info: kept.info, debug: kept.debug, warn: kept.warn, error: kept.error });
    process.stdout.write = kept.stdout;
    process.stderr.write = kept.stderr;
    process.chdir(was);
    setEnv(before);
    running = false;
  }
}

function setEnv(values: Readonly<Record<string, string | undefined>>): void {
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}
