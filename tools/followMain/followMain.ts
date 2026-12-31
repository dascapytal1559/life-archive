// One pass of the job that keeps a serving checkout on main while its changes merge on another computer: it brings the
// checkout's main up to the newest one its sources hold, installs the packages when the lockfile changed, restarts the
// server when a file it runs changed, and tells Infinitary's inbox when it cannot. launchd starts it as main moves here
// and every five minutes (cli.ts).
//
// Temporary: it goes, with cli.ts, once the archive runs on the computer its changes merge on.
//
// It imports nothing but Node's own, and cli.ts installs a copy of it outside the checkout: a merge that breaks the
// checkout must not stop the one job that would say so.
//
// It never forces, stashes or cleans. git refuses a fast-forward over an edit not committed, a file git does not track
// or one it ignores, and the pass then leaves everything as it was. While a job of the checkout's own runs (an import,
// an export round), nothing is brought in and nothing restarted: the next pass looks again.
//
//   followMain.ts --repo <checkout> --state <file> --service <launchd label> --url <the server's page> --server-log <file>
//                 --from <remote or address> ... [--axi <command that notes Infinitary>]

import { execFileSync } from "node:child_process";
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs, parseEnv } from "node:util";

/** Failed passes in a row before it tells: a Mac waking up or a short outage tells no one. Counted, as no pass runs while it sleeps. */
const FAILURES_BEFORE_TELLING = 3;
/** How long a job of the checkout's may hold an update back before it tells: longer than a whole iPhone backup takes. */
const LONGEST_WAIT_MS = 6 * 60 * 60_000;
/** How long the server has to answer after a restart: it answers in seconds, and a new schema takes longer. */
const ANSWER_MS = 3 * 60_000;
const SOURCE = "life-archive-follow-main";
const MARKER = "[live archive follows main, automated]";

/** The files of `viewer/` the server runs too; the rest of it, and a module's `viewer/` and `page/`, reload by themselves. */
const VIEWER_RUN_BY_SERVER = new Set(["viewer/wire.ts", "viewer/editWire.ts", "viewer/sourcesWire.ts", "viewer/format.ts"]);
const NOT_RUN_BY_SERVER = [/\.md$/, /\.test\.tsx?$/, /^(docs|tools|shipped|templates|viewer)\//, /^modules\/[^/]+\/(docs|viewer|page)\//, /^modules\/[^/]+\/viewer\.tsx$/];

/** Whether a change to `file` takes a restart. A file no rule names does: a restart too many costs seconds, one too few leaves old code answering. */
export const needsRestart = (file: string): boolean => VIEWER_RUN_BY_SERVER.has(file) || !NOT_RUN_BY_SERVER.some((rule) => rule.test(file));

/** What a pass asks of the computer, but git: what a test stands in for. */
export interface Machine {
  /** What runs in the checkout beside its server, in a few words, or null. */
  readonly busy: () => string | null;
  /** When the running server started; null when it is not running. */
  readonly startedAt: () => Date | null;
  readonly installPackages: () => void;
  readonly restart: () => void;
  /** What is wrong with the server, once it has had its time to answer, or null. */
  readonly trouble: () => Promise<string | null>;
  /** Tells whoever looks after the archive; false when no one could be reached. */
  readonly say: (id: string, text: string) => boolean;
  readonly log: (line: string) => void;
  readonly now: () => Date;
}

interface State {
  /** The commit the running server is known to run. */
  served?: string;
  /** Set from a restart the server did not come back well from, until it is well. */
  unwell?: boolean;
  failures?: number;
  waitingSince?: number;
  /** The sources that did not answer the last pass, so the log says it once. */
  silent?: string;
  /** The id of the note that said it is failing, until it is over. */
  told?: string;
}

/** What a failure says in one line, with the files git lists under its own, a tab in. */
const firstLine = (error: unknown): string => {
  const { stderr, message } = error as { stderr?: unknown; message: string };
  const said = String(stderr ?? "").split("\n").filter((line) => line.trim());
  const at = said.findIndex((line) => /^(!|error:|fatal:|ssh:)/.test(line));
  if (at < 0) return (said.at(-1) ?? message.split("\n")[0]!).slice(0, 300);
  const rest = said.slice(at + 1);
  const listed = rest.findIndex((line) => !line.startsWith("\t"));
  return [said[at]!, ...rest.slice(0, listed < 0 ? undefined : listed)].map((line) => line.trim()).join(" ").slice(0, 300);
};

/** git in `repo`, asking nothing, running no hook. */
function gitIn(repo: string) {
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
    GIT_TERMINAL_PROMPT: "0",
    GIT_SSH_COMMAND: "ssh -o BatchMode=yes -o ConnectTimeout=15",
  };
  const git = (...args: string[]): string =>
    execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], { cwd: repo, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 2 * 60_000 }).trim();
  const holds = (...args: string[]): boolean => {
    try {
      git(...args);
      return true;
    } catch {
      return false;
    }
  };
  return { git, has: (commit: string) => holds("cat-file", "-e", `${commit}^{commit}`), leadsTo: (older: string, newer: string) => holds("merge-base", "--is-ancestor", older, newer) };
}

/** Brings the checkout and its server up to date: null once they are, or what it waits for. Throws what stopped it. */
async function bringUp(repo: string, from: readonly string[], state: State, save: () => void, machine: Machine): Promise<string | null> {
  const { git, has, leadsTo } = gitIn(repo);
  const branch = git("rev-parse", "--abbrev-ref", "HEAD");
  if (branch !== "main") throw new Error(`the checkout is on ${branch}, not main`);
  const head = git("rev-parse", "HEAD");

  let target = head;
  const silent: string[] = [];
  for (const source of from) {
    let theirs: string | undefined;
    try {
      theirs = git("ls-remote", source, "refs/heads/main").split(/\s/)[0];
      if (!theirs) throw new Error("it has no main");
      if (!has(theirs)) git("fetch", "--quiet", "--no-tags", "--no-write-fetch-head", source, "refs/heads/main");
    } catch (error) {
      silent.push(`${source}: ${firstLine(error)}`);
      continue;
    }
    if (leadsTo(target, theirs)) target = theirs;
    else if (!leadsTo(theirs, target)) throw new Error(`main here and main at ${source} have gone different ways, at ${target.slice(0, 9)} and ${theirs.slice(0, 9)}`);
  }

  if (silent.join("; ") !== (state.silent ?? "")) machine.log(silent.length > 0 ? `no answer from ${silent.join("; ")}` : "every source answers");
  state.silent = silent.join("; ");

  // Someone may have restarted it by hand after main moved here.
  const moved = Number(/\{(\d+)\}/.exec(git("log", "-g", "-1", "--date=unix", "--format=%gd", "HEAD"))?.[1] ?? Infinity) * 1000;
  if ((machine.startedAt()?.getTime() ?? 0) > moved) state.served = head;
  const changed = state.served && has(state.served) ? git("diff", "--name-only", state.served, target).split("\n").filter(Boolean) : null;
  const packages = changed?.includes("package-lock.json") ?? false;
  const restart = changed === null || changed.some(needsRestart);

  if (target !== head || restart) {
    const busy = machine.busy();
    if (busy) return busy;
  }
  if (target !== head) {
    // --no-overwrite-ignore: git otherwise writes over an ignored file (the owner's orders, .env.local) without a word.
    git("-c", "merge.autoStash=false", "merge", "--quiet", "--ff-only", "--no-overwrite-ignore", target);
    machine.log(`main ${head.slice(0, 9)} -> ${target.slice(0, 9)}${restart ? "" : ", which needs no restart"}`);
  }
  if (packages) {
    machine.installPackages();
    machine.log("installed the packages");
    const busy = machine.busy();
    if (busy) return busy;
  }
  if (restart) {
    machine.restart();
    state.unwell = true;
    machine.log(`restarted the server on ${target.slice(0, 9)}`);
  }
  state.served = target;
  save();
  if (state.unwell) {
    const trouble = await machine.trouble();
    if (trouble) throw new Error(trouble);
    state.unwell = false;
  }
  if (silent.length === from.length) throw new Error(`main could not be read anywhere: ${state.silent}`);
  return null;
}

/** One pass over the checkout `repo`, whose main follows the newest of `from`; what it must remember is in `stateFile`. */
export async function pass({ repo, from, stateFile }: { repo: string; from: readonly string[]; stateFile: string }, machine: Machine): Promise<void> {
  const state: State = existsSync(stateFile) ? (JSON.parse(readFileSync(stateFile, "utf8")) as State) : {};
  const save = () => {
    writeFileSync(`${stateFile}.part`, JSON.stringify(state));
    renameSync(`${stateFile}.part`, stateFile);
  };
  const now = machine.now().getTime();
  let why: string | null = null;
  try {
    const waiting = await bringUp(repo, from, state, save, machine);
    if (waiting) {
      state.waitingSince ??= now;
      machine.log(`waiting: ${waiting} is running`);
      if (now - state.waitingSince >= LONGEST_WAIT_MS) why = `${waiting} has been running for hours, and it waits for that to end`;
    } else {
      state.waitingSince = undefined;
      state.failures = 0;
      if (state.told && machine.say(`${state.told}-over`, `${MARKER} The live archive is on main again (${state.served?.slice(0, 9)}).`)) state.told = undefined;
    }
  } catch (error) {
    why = firstLine(error);
    state.failures = (state.failures ?? 0) + 1;
    machine.log(`FAILED: ${why}`);
    if (state.failures < FAILURES_BEFORE_TELLING && !state.unwell) why = null;
  }
  if (why && !state.told) {
    const id = `${SOURCE}-${now}`;
    // Kept only once it was taken, so a note no one could be given is sent by the next pass.
    if (machine.say(id, `${MARKER} The live life archive needs a look: ${why}. Nothing was overwritten. The job tries again every 5 minutes; docs/running.md says how it works, and its log is follow-main.log beside the server's.`)) state.told = id;
  }
  save();
}

/** The computer itself: launchd's server `service`, and the checkout's jobs as the process list has them. */
function thisMac(options: { repo: string; service: string; url: string; serverLog: string; axi?: string }): Machine {
  const { repo, service, url, serverLog, axi } = options;
  if (process.platform !== "darwin") throw new Error("this job runs under launchd, which only macOS has");
  const uid = process.getuid!();
  const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);
  const output = (program: string, ...args: string[]) => execFileSync(program, args, { encoding: "utf8", env: { ...process.env, LC_ALL: "C" }, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024, timeout: 60_000 });
  const serverPid = (): number | null => Number(/^\s*pid = (\d+)$/m.exec(output("/bin/launchctl", "print", `gui/${uid}/${service}`))?.[1]) || null;
  return {
    log,
    now: () => new Date(),
    startedAt: () => {
      const pid = serverPid();
      return pid === null ? null : new Date(output("/bin/ps", "-o", "lstart=", "-p", String(pid)).trim());
    },
    busy: () => {
      const running = output("/bin/ps", "-axwwo", "pid=,ppid=,command=").split("\n").flatMap((line) => {
        const [, pid, parent, command] = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line) ?? [];
        return pid ? [{ pid: Number(pid), parent: Number(parent), command: command! }] : [];
      });
      const server = new Set([serverPid() ?? -1]);
      for (let before = 0; before !== server.size;) {
        before = server.size;
        for (const { pid, parent } of running) if (server.has(parent)) server.add(pid);
      }
      const here = new Set<number>();
      let pid = 0;
      for (const field of output("/usr/sbin/lsof", "-w", "-a", "-d", "cwd", "-u", String(uid), "-Fpn").split("\n")) {
        if (field.startsWith("p")) pid = Number(field.slice(1));
        else if (field === `n${repo}`) here.add(pid);
      }
      // A job's command names its script, by its path from the checkout or from the root; an editor or a shell open here does not.
      const script = /(?:^|[\s/])((?:server|modules|sdk|tools|shipped)\/\S+\.ts)(?=\s|$)/;
      for (const each of running) {
        const name = here.has(each.pid) && !server.has(each.pid) && each.pid !== process.pid ? script.exec(each.command)?.[1] : undefined;
        if (name) return name;
      }
      const holder = join(browserFolderOf(repo), "holder.json");
      if (existsSync(holder)) {
        const { pid: holding, job } = JSON.parse(readFileSync(holder, "utf8")) as { pid: number; job: string };
        if (running.some((each) => each.pid === holding)) return `the export browser's ${job}`;
      }
      return null;
    },
    installPackages: () => void execFileSync("npm", ["ci"], { cwd: repo, stdio: ["ignore", "ignore", "pipe"], timeout: 15 * 60_000 }),
    restart: () => void output("/bin/launchctl", "kickstart", "-k", `gui/${uid}/${service}`),
    trouble: async () => {
      const until = Date.now() + ANSWER_MS;
      let answer = "nothing";
      while (Date.now() < until) {
        await sleep(2000);
        answer = await fetch(url, { signal: AbortSignal.timeout(10_000) }).then(({ status }) => String(status), () => "nothing");
        if (answer === "200") break;
      }
      if (answer !== "200") return `the server was restarted on it and answers ${answer}; its log says why`;
      const modules = tail(serverLog).split("\n").filter((line) => line.startsWith("Modules on:")).at(-1);
      const broken = modules?.split("; broken: ")[1];
      return broken ? `the server was restarted on it and runs without these modules: ${broken.slice(0, 600)}` : null;
    },
    say: (id, text) => {
      if (!axi) {
        log(`no one to tell: ${text}`);
        return false;
      }
      try {
        execFileSync(axi, ["note", "--source", SOURCE, "--request-id", id, "-"], { input: text, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], timeout: 60_000 });
        log(`noted infinitary: ${id}`);
        return true;
      } catch (error) {
        // The command says why on its output, not its error.
        log(`not noted: ${String((error as { stdout?: string }).stdout ?? "").split("\n")[0] || firstLine(error)}`);
        return false;
      }
    },
  };
}

/** Match storage.ts without importing the checkout: this job runs from its own installed copy. */
function browserFolderOf(repo: string): string {
  const env = parseEnv(readFileSync(join(repo, ".env.local"), "utf8"));
  const named = env.LIFE_ARCHIVE_DATA;
  if (!named) throw new Error("the checkout's .env.local names no archive's folder");
  if (env.LIFE_ARCHIVE_VOLUME && env.LIFE_ARCHIVE_BROWSER_FOLDER) return env.LIFE_ARCHIVE_BROWSER_FOLDER;
  return join(named.startsWith("~/") ? join(process.env.HOME!, named.slice(2)) : named, "export-browser");
}

/** The end of a log that may be large. */
function tail(file: string, bytes = 256 * 1024): string {
  const open = openSync(file, "r");
  try {
    const { size } = fstatSync(open);
    const buffer = Buffer.alloc(Math.min(bytes, size));
    readSync(open, buffer, 0, buffer.length, size - buffer.length);
    return buffer.toString("utf8");
  } finally {
    closeSync(open);
  }
}

if (import.meta.main) {
  const text = { type: "string" } as const;
  const list = { type: "string", multiple: true } as const;
  const { values } = parseArgs({ options: { repo: text, state: text, service: text, url: text, "server-log": text, axi: text, from: list } });
  const { repo, state, service, url, "server-log": serverLog, axi, from } = values;
  if (!repo || !state || !service || !url || !serverLog || !from?.length) throw new Error("say --repo, --state, --service, --url, --server-log and --from");
  // launchd starts the archive's jobs with a umask of 077, which git and npm would write the checkout's files under.
  process.umask(0o022);
  mkdirSync(dirname(state), { recursive: true });
  await pass({ repo, from, stateFile: state }, thisMac({ repo, service, url, serverLog, axi }));
}
