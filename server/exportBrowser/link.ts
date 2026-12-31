// The remote holder runs in the foreground of one SSH connection. Add both forwards only after that very holder
// owns the browser: forwarding a fixed port while waiting for a turn would expose the previous agent's session.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { Effect } from "effect";
import { run, spawnScoped } from "../childProcess.ts";
import { jsonLines } from "../connectors/lines.ts";
import { type ClientSession, askSession, SOCKET_FILE } from "./agents.ts";
import { archiveSsh } from "./ssh.ts";

export const LOCAL_DOOR = 4658;
const PULSE = 10_000;

// SSH may not see a silent peer disappear until long after a round wanted the browser. A missed connection ends
// the same scope as a release, including while waiting for the previous job, not just the forwarding process.
export const whileLinked = <E>(serve: Effect.Effect<string, E>, input: Readable = process.stdin) => {
  const disconnected = Effect.gen(function* () {
    const lines = jsonLines(input);
    for (;;) {
      const pulse = yield* Effect.tryPromise(() => lines.next()).pipe(Effect.timeout(PULSE * 4), Effect.option);
      if (pulse._tag === "None" || pulse.value.done || pulse.value.value !== "here") return "the SSH client disconnected";
    }
  });
  return Effect.raceFirst(serve, disconnected).pipe(Effect.ensuring(Effect.sync(() => input.destroy())));
};

export function linkFolder(host: string): string {
  const id = createHash("sha256").update(`${process.getuid!()}:${host}`).digest("hex").slice(0, 12);
  const folder = join(tmpdir(), `la-${id}`);
  try {
    mkdirSync(folder, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const dir = lstatSync(folder);
  if (!dir.isDirectory() || dir.uid !== process.getuid!() || (dir.mode & 0o777) !== 0o700) throw new Error("the browser link needs a private folder");
  return folder;
}

export async function linkedSession(host: string): Promise<ClientSession | null> {
  const result = await askSession({ folder: linkFolder(host) }, { do: "status" }, () => {});
  return result?.ok ? { ...JSON.parse(result.message), door: LOCAL_DOOR } : null;
}

const socketSpec = (file: string) => file.replace(/[\\:]/g, "\\$&");

export const link = (host: string, words: string[], tell: (line: object) => void) => Effect.scoped(Effect.gen(function* () {
  const args = yield* Effect.try({ try: () => archiveSsh(host, "exportBrowser", ["linked", ...words]), catch: (error) => error as Error });
  const folder = linkFolder(host);
  const work = yield* Effect.acquireRelease(
    Effect.promise(() => mkdtemp(join(folder, "s"))),
    (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
  );
  const control = join(work, "c");
  const { child, exited } = yield* spawnScoped(() => spawn("ssh", ["-M", "-S", control, "-oControlPersist=no", "-oGatewayPorts=no", "-oClearAllForwardings=yes", "-oStreamLocalBindUnlink=yes", ...args], { stdio: "pipe" }));
  let reason = "the SSH connection ended before the browser was ready";
  child.on("error", (error) => { reason = error.message; });
  child.stderr.on("data", (chunk) => { reason = String(chunk).trim(); });
  child.stdin.on("error", () => child.kill());
  yield* Effect.forkScoped(Effect.sync(() => child.stdin.write("here\n")).pipe(Effect.andThen(Effect.sleep(PULSE)), Effect.forever));
  const lines = jsonLines(child.stdout);
  for (;;) {
    const next = yield* Effect.promise(() => lines.next());
    if (next.done) return yield* Effect.fail({ message: reason });
    const line = yield* Effect.try({
      try: () => JSON.parse(next.value) as { say?: string; failed?: string; ready?: ClientSession; socket?: string },
      catch: () => new Error("unexpected answer from the remote holder"),
    });
    if (line.failed) return yield* Effect.fail({ message: line.failed });
    if (line.say) tell({ say: line.say });
    if (!line.ready || !line.socket) continue;
    const local = join(folder, SOCKET_FILE);
    yield* run("ssh", ["-S", control, "-O", "forward", "-oExitOnForwardFailure=yes", "-L", `127.0.0.1:${LOCAL_DOOR}:127.0.0.1:${line.ready.door}`, "-L", `${socketSpec(local)}:${socketSpec(line.socket)}`, host]);
    // A forwarding request can succeed even when the server disallows stream-local channels. Test the full path
    // before handing out the door, otherwise even release would be unreachable.
    const session = yield* Effect.promise(() => linkedSession(host));
    if (session?.since !== line.ready.since || session.pid !== line.ready.pid) return yield* Effect.fail({ message: "the SSH link could not reach its session" });
    tell({ ready: session });
    yield* exited;
    return;
  }
}));
