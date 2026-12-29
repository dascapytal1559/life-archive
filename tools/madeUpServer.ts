// The archive's server over a made-up folder (the testing data), on a spare port of this machine, for as long as a
// scope lasts: the demo's recording (demo/record.ts) asks it every question its pages can ask, and the Safari lane
// (shipped/tools/browser/check.ts) drives its pages in real browsers. It is given nothing of this machine's but the
// folder: a bare environment, an empty HOME and no .env.local (dataHome.ts's NO_ENV_FILE), and only the first-party
// modules (FIRST_PARTY_ONLY), so no key, host, address or private module of the machine reaches it, and it never
// opens the archive's own folder.

import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";
import { Data, Effect, Schedule, type Scope } from "effect";
import { spawnScoped } from "../server/childProcess.ts";
import { NO_ENV_FILE, REPO } from "../server/dataHome.ts";
import { FIRST_PARTY_ONLY } from "../server/modules/installed.ts";
import { KINDS_API } from "../viewer/wire.ts";
import { pinnedClockEnv } from "./pinnedClock.ts";

/** The server did not come up over the made-up folder: what it wrote, at its end. */
export class ServerFailed extends Data.TaggedError("ServerFailed")<{ readonly message: string }> {}

/** A port nothing on this machine listens on now. */
export const sparePort = Effect.callback<number>((resume) => {
  const probe = createServer();
  probe.listen(0, "127.0.0.1", () => {
    const { port } = probe.address() as { port: number };
    probe.close(() => resume(Effect.succeed(port)));
  });
});

export interface MadeUpServer {
  /** Where it answers: `http://127.0.0.1:<port>`. */
  readonly base: string;
  /** What it has written so far, its output and its errors as they came. */
  readonly output: () => string;
}

/**
 * The archive's server over the made-up folder `folder`, with `home` (an empty folder) as its HOME, so nothing of this
 * machine's own (its jobs' schedules) is asked; up once its tables answer (the archive open, its calendar built), and
 * stopped when the scope closes (childProcess.ts's spawnScoped: SIGTERM, then SIGKILL after 5 s). With `clockAt` (an ISO
 * instant), its clock starts there (pinnedClock.ts), as the folder's was when it was made.
 */
export const madeUpServer = (folder: string, home: string, clockAt?: string): Effect.Effect<MadeUpServer, ServerFailed, Scope.Scope> =>
  Effect.gen(function* () {
    const port = yield* sparePort;
    const base = `http://127.0.0.1:${port}`;
    let output = "";
    const server = yield* spawnScoped(() => {
      const child = spawn(process.execPath, ["--no-warnings", join(REPO, "server", "main.ts")], {
        cwd: REPO,
        env: { PATH: process.env.PATH, HOME: home, TMPDIR: process.env.TMPDIR, LIFE_ARCHIVE_DATA: folder, LIFE_ARCHIVE_URL: base, [NO_ENV_FILE]: "1", [FIRST_PARTY_ONLY]: "1", ...(clockAt === undefined ? {} : pinnedClockEnv(clockAt)) },
        stdio: ["ignore", "pipe", "pipe"],
      });
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      return child;
    });
    yield* Effect.tryPromise({
      try: async () => {
        const response = await fetch(`${base}${KINDS_API}`);
        if (!response.ok) throw new Error(`answered ${response.status}`);
      },
      catch: (error) => new ServerFailed({ message: String(error) }),
    }).pipe(
      Effect.retry({ schedule: Schedule.spaced("250 millis"), times: 240, while: () => !server.ended() }),
      Effect.mapError(() => new ServerFailed({ message: `the archive's server did not start over ${folder}:\n${output.slice(-3000)}` })),
    );
    return { base, output: () => output };
  });
