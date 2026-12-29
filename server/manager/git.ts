// Git as the server runs it on its own checkout (departed.ts): none of this machine's git settings (no system or global
// config, no other GIT_ variable: no hooks, filters, fsmonitor or saved logins), nothing to prompt on, and a time limit
// that kills it.
//
// Plain synchronous code (docs/effect.md).

import { spawnSync } from "node:child_process";

const TIMEOUT_MS = 60_000;

/** What git may print at most: far more than any listing of a module's files. */
const MAX_OUTPUT = 64 * 1024 * 1024;

/** What one git run gave: its exit status (null when it was stopped) and what it printed. */
export interface GitRun {
  readonly status: number | null;
  readonly stdout: string;
}

/** The settings every git run here is given on its command line, which win over any the repository's own config holds. */
const HARDENED = [
  "core.hooksPath=/dev/null", "core.fsmonitor=false", "core.autocrlf=false", "core.quotePath=false",
  "core.excludesFile=/dev/null", "core.attributesFile=/dev/null",
  "submodule.recurse=false", "protocol.allow=never",
].flatMap((setting) => ["-c", setting]);

/** This process's environment without any of git's own variables, and with what keeps git from this machine's settings and from prompting. */
function gitEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  return { ...env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", LC_ALL: "C", GIT_TERMINAL_PROMPT: "0" };
}

/** Runs git with `args` after the hardened settings, in `cwd`, with nothing on its standard input. Throws only when git cannot be started at all. */
export function runGit(args: readonly string[], { cwd }: { cwd?: string } = {}): GitRun {
  const run = spawnSync("git", [...HARDENED, ...args], {
    cwd,
    env: gitEnvironment(),
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
    timeout: TIMEOUT_MS,
    killSignal: "SIGKILL",
    maxBuffer: MAX_OUTPUT,
  });
  if (run.error && (run.error as NodeJS.ErrnoException).code !== "ETIMEDOUT") throw new Error(`git could not be run: ${run.error.message}`);
  return { status: run.status, stdout: run.stdout ?? "" };
}
