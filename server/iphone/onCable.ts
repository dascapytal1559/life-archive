// The iPhone's cable trigger (docs/iphone.md's "On the cable"): one launchd agent, local.life-archive-iphone, started
// when the owner's iPhone is plugged in (plugged.ts, by launchd's own USB event) and at the times of day its commands
// name (their "looks", below), for a phone left on the cable. It runs each module command settings.json's
// `iphone.onCable` names, in order: friend map's daily backup of the phone, say. Each decides for itself whether anything is due and says nothing when not. Nothing runs, and nothing is
// said, when the phone is not on the cable.
//
// A run goes round again, until nothing is left to wait for:
//
// - A command that is due while the phone is locked says so by its exit code (PHONE_LOCKED_EXIT). The run then waits,
//   at next to no cost, for the phone's own signal that it was unlocked (lock.ts) and runs every command again (hours
//   may have passed, and another may be due by then); it ends when the phone is unplugged.
// - launchd drops a start asked for while the job is running, of a plug-in or of a look alike, so the run itself hears
//   the phone plugged in again (cable.ts) and knows when a look passed while its commands ran.
//
// One run at a time (its lock in the archive's folder's iphone/). Its launcher, life-archive-iphone, is the program a
// job it runs is given macOS's permissions through (Full Disk Access, for the phone's backup folder).
//
// Looks: a phone left on the cable is plugged in no more, so a command whose answer changes at a time of day names that
// time itself, asked with `--looks` (the backup's is just past midnight, when the day's is due). The agent is installed with them.

import { execFile } from "node:child_process";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { Clock, Effect, Option, type Scope } from "effect";
import { run, type RunFailed } from "../childProcess.ts";
import { MODULE_COMMAND } from "../commandFiles.ts";
import { jobPath, REPO } from "../dataHome.ts";
import { launchdPlist, takeLock } from "../jobs.ts";
import { settings } from "../settings.ts";
import { type Cable, type OnCable, sameUdid, watchCable } from "./cable.ts";
import { ownersPhone, type PairedPhone, phoneUnlocked } from "./device.ts";
import { lockSignals, untilUnlocked } from "./lock.ts";

/** The trigger's launchd agent; its launcher is named after it (jobs.ts's launcherPath). */
export const LAUNCHD_LABEL = "local.life-archive-iphone";
/** Its lock, in the archive's folder. */
export const STATE_FOLDER = "iphone";
/** How long the phone may take to be on the cable: launchd's USB event comes up to a second before usbmuxd lists it, and a phone setting itself up may go and come back. */
export const ATTACH_WAIT_MS = 10_000;

/**
 * What a command the trigger runs exits with when something is due but the phone is locked (or locked part way through
 * it): the trigger runs it again once the phone is unlocked. 75 is sysexits.h's EX_TEMPFAIL, "try again later".
 */
export const PHONE_LOCKED_EXIT = 75;

/** A time of day a phone left on the cable is looked at. */
export interface Look {
  hour: number;
  minute: number;
}

export const lookText = ({ hour, minute }: Look): string => `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;

/** The looks in `text`, each HH:MM, between commas or blanks: each once, in the day's order. Throws on anything else. */
export function looksIn(text: string): Look[] {
  const named = new Set(text.split(/[\s,]+/).filter(Boolean));
  return [...named].sort().map((time) => {
    const [, hour, minute] = time.match(/^([01]\d|2[0-3]):([0-5]\d)$/) ?? [];
    if (hour === undefined) throw new Error(`"${time}" is not a time of day, such as 08:00`);
    return { hour: Number(hour), minute: Number(minute) };
  });
}

/** Whether one of `looks` came after `from`, by `to` (this Mac's clock). */
export const lookPassed = (looks: readonly Look[], from: number, to: number): boolean =>
  looks.some(({ hour, minute }) => {
    const next = new Date(from);
    next.setHours(hour, minute, 0, 0);
    if (next.getTime() <= from) next.setDate(next.getDate() + 1);
    return next.getTime() <= to;
  });

export interface OnCableRun {
  dataDir: string;
  log: (line: string) => void;
  /** The times of day the agent is started at too, so one that passes while a run's commands go is not missed. */
  looks: readonly Look[];
  /** The commands to run (settings.json's `iphone.onCable`). */
  commands?: ReadonlyArray<readonly string[]>;
  /** The cable, listened to for as long as the run lasts (cable.ts). */
  cable?: Effect.Effect<Cable, never, Scope.Scope>;
  /** The owner's phone, on the cable or not (device.ts). */
  phone?: Effect.Effect<PairedPhone, { message: string }>;
  /** Waits until the phone is unlocked (lock.ts's untilUnlocked): `readFirst`, whether it may be found so as the wait begins. */
  unlock?: (udid: string, readFirst: boolean) => Effect.Effect<{ heard: boolean }>;
  /** Runs one module command, its words after `npm run module --`: its exit code. */
  runCommand?: (words: readonly string[]) => Effect.Effect<number>;
}

/** Runs `npm run module -- <words>` as its own process, its output into this one's (the trigger's log): its exit code. */
const moduleCommand = (words: readonly string[]): Effect.Effect<number> =>
  Effect.callback<number>((resume, signal) => {
    const child = execFile(process.execPath, ["--no-warnings", MODULE_COMMAND, ...words], { cwd: REPO, signal, maxBuffer: 64 * 1024 * 1024 }, (error) =>
      resume(Effect.succeed(error ? (typeof error.code === "number" ? error.code : 1) : 0)));
    child.stdout?.pipe(process.stdout);
    child.stderr?.pipe(process.stderr);
  });

const ended = (code: number): string => (code === 0 ? "ok" : code === PHONE_LOCKED_EXIT ? "waits for the phone to be unlocked" : `exit ${code}`);

/** One run: the commands, when the phone is on the cable, and again for as long as one waits or the phone or a look came meanwhile. How many times round. */
export const onCableRun = ({
  dataDir, log, looks, commands = settings().iphone.onCable, cable: watched = watchCable(), phone = ownersPhone,
  unlock = (udid, readFirst) => untilUnlocked({ unlocked: phoneUnlocked(udid), signals: lockSignals(udid), readFirst, log }), runCommand = moduleCommand,
}: OnCableRun) =>
  Effect.scoped(
    Effect.gen(function* () {
      if (commands.length === 0) return 0;
      const lock = yield* takeLock(join(dataDir, STATE_FOLDER));
      if (!lock) return 0;
      const cable = yield* watched;
      const within = (test: (phones: OnCable) => boolean) => cable.until(test).pipe(Effect.timeoutOption(ATTACH_WAIT_MS));
      // Nothing on the cable ends it before devicectl is asked whose it is.
      if (Option.isNone(yield* within((phones) => phones.size > 0))) return 0;
      const found = yield* Effect.result(phone);
      if (found._tag === "Failure") return (log(`a phone is on the cable, but whose cannot be told: ${found.failure.message}`), 0);
      const { name, udid } = found.success;
      const key = sameUdid(udid);
      let readFirst = true;
      for (let rounds = 0; ; rounds++) {
        const there = yield* within((phones) => phones.has(key));
        if (Option.isNone(there)) return rounds;
        const plugIn = there.value.get(key);
        const began = yield* Clock.currentTimeMillis;
        const codes: number[] = [];
        for (const words of commands) codes.push(yield* runCommand(words));
        log(`the iPhone ${name} is on the cable: ran ${commands.map((words, i) => `${words.join(" ")}: ${ended(codes[i]!)}`).join("; ")}`);
        // Unplugged or plugged in again meanwhile, or a look passed: round again (which ends it when the phone is gone).
        if ((yield* cable.now).get(key) !== plugIn || lookPassed(looks, began, yield* Clock.currentTimeMillis)) {
          readFirst = true;
          continue;
        }
        if (!codes.includes(PHONE_LOCKED_EXIT)) return rounds + 1;
        const unlocked: { heard: boolean } | null = yield* unlock(udid, readFirst).pipe(Effect.raceFirst(cable.until((phones) => phones.get(key) !== plugIn).pipe(Effect.as(null))));
        // One found unlocked as the wait began is believed once: were a command to say again that it is locked, only a
        // signal would end the next wait, so the two never go round each other.
        readFirst = unlocked === null || unlocked.heard;
      }
    }),
  );

/** The looks `commands` name, each asked with `--looks`; and the commands that named none, with why when they could not say. */
export const looksOf = (commands: ReadonlyArray<readonly string[]>, ask: (words: readonly string[]) => Effect.Effect<{ stdout: string }, RunFailed> = askModule) =>
  Effect.gen(function* () {
    const named: string[] = [];
    const silent: string[] = [];
    for (const words of commands) {
      const said = yield* ask([...words, "--looks"]).pipe(
        Effect.flatMap(({ stdout }) => Effect.try({ try: () => looksIn(stdout), catch: (error) => error as Error })),
        Effect.result,
      );
      if (said._tag === "Success") named.push(...said.success.map(lookText));
      else silent.push(`${words.join(" ")}: ${said.failure.message.split("\n")[0]}`);
    }
    return { looks: looksIn(named.join(" ")), silent };
  });

const askModule = (words: readonly string[]) => run(process.execPath, ["--no-warnings", MODULE_COMMAND, ...words], { cwd: REPO });

/** The trigger's command line, from the checkout the agent runs in. */
export const SCRIPT = relative(REPO, join(dirname(fileURLToPath(import.meta.url)), "cli.ts"));

export function plist({ node, repo, logFile, looks }: { node: string; repo: string; logFile: string; looks: readonly Look[] }): string {
  return launchdPlist({
    label: LAUNCHD_LABEL,
    comment: `The iPhone's cable trigger (${repo}, npm run iphone -- on-cable; docs/iphone.md's "On the cable"): when the iPhone is plugged into this Mac (local.life-archive-iphone-plugged starts it), ` +
      "and at these times for one left on the cable, the module commands settings.json's iphone.onCable names. Its launcher is the program Full Disk Access is given to. Written by npm run iphone -- install.",
    program: [node, "--no-warnings", SCRIPT, "on-cable", ...(looks.length > 0 ? ["--looks", looks.map(lookText).join(",")] : [])],
    repo,
    path: jobPath(node),
    schedule: { times: looks },
    logFile,
  });
}
