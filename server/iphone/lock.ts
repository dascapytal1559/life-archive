// Whether an iPhone on the cable is locked, and the wait for it to be unlocked, through libimobiledevice: the phone's
// own word (`ideviceinfo -k PasswordProtected`, about 30 ms), and the signal its notification service sends the moment
// it is locked or unlocked (`idevicenotificationproxy observe com.apple.mobile.keybagd.lock_status`), so nothing polls
// for the unlock. The signal says that something changed, never what, so the state is read after each.

import { spawn } from "node:child_process";
import { Cause, Data, Effect, Queue, Stream } from "effect";
import { run, spawnScoped } from "../childProcess.ts";
import { jobPath } from "../dataHome.ts";
import { sleepFor } from "../sleepUntil.ts";

/** The notification the phone sends when it is locked and when it is unlocked. */
export const LOCK_SIGNAL = "com.apple.mobile.keybagd.lock_status";
/** How often the state is read anyway while waiting, in case a signal was missed. */
export const SAFETY_READ_MS = 15 * 60_000;
/** Between losing the signals and saying so: one lost because the phone was unplugged ends the wait first. */
const LOST_MS = 5_000;
/** How long one read may take. */
const READ_TIMEOUT_MS = 10_000;

export class LockUnreadable extends Data.TaggedError("LockUnreadable")<{ readonly message: string }> {}

/** The environment libimobiledevice's programs are started in: this process's PATH, then a job's (Homebrew's folder among them). */
const toolEnv = () => ({ ...process.env, PATH: [process.env.PATH, jobPath(process.execPath)].filter(Boolean).join(":") });

/** Whether the phone `udid`, on the cable, is unlocked this moment, as it says itself. */
export const unlockedOverCable = (udid: string): Effect.Effect<boolean, LockUnreadable> =>
  run("ideviceinfo", ["-u", udid, "-k", "PasswordProtected"], { env: toolEnv() }).pipe(
    Effect.timeout(READ_TIMEOUT_MS),
    Effect.mapError((error) => new LockUnreadable({ message: error.message })),
    Effect.flatMap(({ stdout }) => {
      const said = stdout.trim();
      return said === "true" || said === "false" ? Effect.succeed(said === "false") : Effect.fail(new LockUnreadable({ message: `ideviceinfo said neither true nor false of PasswordProtected` }));
    }),
  );

/** `listening` once the phone will say each change from now on, then `changed` at each. */
export type LockNews = "listening" | "changed";

/** What a line idevicenotificationproxy prints says: `! observing "<signal>"` once it listens, `> <signal>` at each. */
export const newsIn = (line: string): LockNews | null => (line.startsWith("! observing ") ? "listening" : line.trim() === `> ${LOCK_SIGNAL}` ? "changed" : null);

/** The lock signals of the phone `udid`, on the cable. It ends only by failing: the phone gone, or the program missing. */
export const lockSignals = (udid: string): Stream.Stream<LockNews, LockUnreadable> =>
  Stream.callback<LockNews, LockUnreadable>((queue) =>
    Effect.gen(function* () {
      // Line-buffered (stdbuf), or a signal would wait in the program's buffer for others to fill it.
      const { child, exited } = yield* spawnScoped(() => spawn("stdbuf", ["-oL", "idevicenotificationproxy", "-u", udid, "observe", LOCK_SIGNAL], { env: toolEnv(), stdio: ["ignore", "pipe", "pipe"] }));
      let rest = "";
      let last = "";
      let failedToStart: Error | null = null;
      child.on("error", (error) => (failedToStart ??= error));
      child.stderr!.setEncoding("utf8").on("data", (chunk: string) => (last = chunk.trim() || last));
      child.stdout!.setEncoding("utf8").on("data", (chunk: string) => {
        const lines = (rest + chunk).split("\n");
        rest = lines.pop()!;
        for (const line of lines) {
          const news = newsIn(line);
          if (news) Queue.offerUnsafe(queue, news);
          else last = line.trim() || last;
        }
      });
      const { code } = yield* exited;
      const why = failedToStart
        ? (failedToStart as NodeJS.ErrnoException).code === "ENOENT"
          ? "stdbuf is missing (macOS has it in /usr/bin, Linux in coreutils)"
          : (failedToStart as Error).message
        : last.startsWith("stdbuf:") && last.includes("No such file")
          ? "idevicenotificationproxy is missing (libimobiledevice: brew install libimobiledevice)"
          : `idevicenotificationproxy exited ${code}${last ? `: ${last}` : ""}`;
      Queue.failCauseUnsafe(queue, Cause.fail(new LockUnreadable({ message: why })));
    }),
  );

export interface UnlockWait {
  /** Reads whether the phone is unlocked now. */
  readonly unlocked: Effect.Effect<boolean, { readonly message: string }>;
  readonly signals: Stream.Stream<LockNews, { readonly message: string }>;
  /** Whether a phone found unlocked as the wait begins ends it; when not, only what is heard after does. */
  readonly readFirst: boolean;
  readonly log: (line: string) => void;
}

/**
 * Waits until the phone is unlocked: by the phone's own signal, the state read after each, and every SAFETY_READ_MS
 * besides. `heard`: whether that is how it was found, rather than unlocked already as the wait began.
 * A read that fails is left to the next: the phone has gone, and its caller sees that by the cable. Signals that cannot
 * be had are said once, and asked for again at each safety read, which then is what the unlock is found by.
 */
export const untilUnlocked = ({ unlocked, signals, readFirst, log }: UnlockWait): Effect.Effect<{ heard: boolean }> =>
  Effect.scoped(
    Effect.gen(function* () {
      const news = yield* Queue.unbounded<LockNews>();
      let said = false;
      const listen = signals.pipe(
        Stream.runForEach((one) => Queue.offer(news, one)),
        Effect.catch((error) =>
          Effect.gen(function* () {
            yield* Effect.sleep(LOST_MS);
            if (!said) log(`the iPhone's lock signal cannot be had (${error.message}): asking the phone every ${SAFETY_READ_MS / 60_000} minutes instead`);
            said = true;
            yield* Queue.offer(news, "listening");
          })),
        Effect.andThen(sleepFor(SAFETY_READ_MS)),
        Effect.forever,
      );
      yield* Effect.forkScoped(listen);
      yield* Effect.forkScoped(sleepFor(SAFETY_READ_MS).pipe(Effect.andThen(Queue.offer(news, "changed")), Effect.forever));
      let read = readFirst;
      for (;;) {
        const one = yield* Queue.take(news);
        // What it finds as it begins to listen: once, so a signal sent before it listened is not missed.
        if (one === "listening" && !read) continue;
        read = false;
        if (yield* unlocked.pipe(Effect.orElseSucceed(() => false))) return { heard: one === "changed" };
      }
    }),
  );
