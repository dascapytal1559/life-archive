// The bridge rig's release check, as the server runs it (module.ts's `work`): once a day, what each of the rig's three
// programs says it is against its project's latest release, and a newer one told by the notifier. The rig is built from
// pinned source, so nothing else would say that it has fallen behind. Only where INFINITARY_AXI is set and the rig is
// there.
//
// A note's id holds the release, so the inbox keeps one note for a release however often the check finds it. A check
// that has failed FAILURES_TOLD times running is told too, or it would stop naming releases without a word.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Clock, dayKey, Effect, envSetting, expandHome, isTestingFolder, Notifier, run } from "life-archive/sdk/server.ts";
import { manifest } from "../connectors/matrix-bridge/manifest.ts";

const LOOK_EVERY_MS = 24 * 60 * 60_000;
const FAILURES_TOLD = 3;
const NOTE_HEAD = "[life-archive bridge rig, automated]";

const PROGRAMS = [
  { name: "the Telegram bridge", binary: "mautrix-telegram", repository: "mautrix/telegram" },
  { name: "the WhatsApp bridge", binary: "mautrix-whatsapp", repository: "mautrix/whatsapp" },
  { name: "the homeserver (tuwunel)", binary: "tuwunel", repository: "matrix-construct/tuwunel" },
];

/**
 * A version's numbers. The mautrix bridges tag v0.2612.1 (year and month, then patch) what their binaries call v26.12.1;
 * tuwunel's tag and binary agree. Null for words that hold no version.
 */
export function releaseNumbers(text: string): [number, number, number] | null {
  const month = /\bv0\.(\d\d)(\d\d)\.(\d+)/.exec(text);
  const found = month ?? /(?:^|[\sv])(\d+)\.(\d+)(?:\.(\d+))?/.exec(text);
  return found ? [Number(found[1]), Number(found[2]), Number(found[3] ?? 0)] : null;
}

const newer = (a: readonly number[], b: readonly number[]) => {
  const at = a.findIndex((n, i) => n !== b[i]);
  return at >= 0 && a[at]! > b[at]!;
};

/** The tag of a repository's latest release: where GitHub's "latest" address sends a reader, which needs no sign-in. */
const latestTag = async (repository: string): Promise<string> => {
  const response = await fetch(`https://github.com/${repository}/releases/latest`, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(30_000) });
  const tag = /\/releases\/tag\/([^/]+)$/.exec(response.headers.get("location") ?? "")?.[1];
  if (!tag) throw new Error(`${repository} named no latest release (HTTP ${response.status})`);
  return tag;
};

/** The rig's folder: the Telegram connector's `source` setting, else its default. */
const rigFolder = (dataDir: string): string => {
  const settings = join(dataDir, "connectors", `${manifest.id}.json`);
  const source = existsSync(settings) ? (JSON.parse(readFileSync(settings, "utf8")) as { source?: string }).source : undefined;
  return expandHome(source ?? manifest.defaultSource!);
};

export interface ReleaseSources {
  readonly installed: (binary: string) => Effect.Effect<string, Error>;
  readonly latest: (repository: string) => Effect.Effect<string, Error>;
}

/** One look at each program: a note for each whose project has released a newer version than the rig runs. */
export const checkBridgeReleases = (sources: ReleaseSources) =>
  Effect.gen(function* () {
    const notifier = yield* Notifier;
    for (const { name, binary, repository } of PROGRAMS) {
      const installed = yield* sources.installed(binary);
      const tag = yield* sources.latest(repository);
      const have = releaseNumbers(installed);
      const latest = releaseNumbers(tag);
      if (!have || !latest) return yield* Effect.fail(new Error(`${binary}: cannot compare "${installed.trim()}" with release "${tag}"`));
      if (!newer(latest, have)) continue;
      yield* notifier.note(
        `bridge-release-${binary}-${tag}`,
        `${NOTE_HEAD} ${name} has a new release, ${tag}; the rig runs ${have.join(".")}. Read its upgrade notes before building it (the rig's README.md): https://github.com/${repository}/releases/tag/${tag}`,
      );
    }
  });

const rigSources = (rig: string): ReleaseSources => ({
  installed: (binary) => run(join(rig, "bin", binary), ["--version"]).pipe(Effect.map(({ stdout }) => stdout)),
  latest: (repository) => Effect.tryPromise({ try: () => latestTag(repository), catch: (error) => error as Error }),
});

/** The check, daily, until the fiber is interrupted. */
export function bridgeReleaseWatch(dataDir: string, log: (line: string) => void): Effect.Effect<void, never, Notifier> {
  let failures = 0;
  // Everything a round does is inside its guards: a throw would otherwise end the watch for good.
  const round = Effect.gen(function* () {
    const command = envSetting("INFINITARY_AXI");
    if (!command || command === "off" || isTestingFolder(dataDir)) return;
    const rig = rigFolder(dataDir);
    if (!existsSync(join(rig, "bin"))) return;
    yield* checkBridgeReleases(rigSources(rig));
    failures = 0;
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.gen(function* () {
        log(`the bridge rig's releases could not be checked: ${String(cause)}`);
        if (++failures < FAILURES_TOLD) return;
        const now = yield* Clock.currentTimeMillis;
        yield* (yield* Notifier).note(`bridge-release-check-failed-${dayKey(now)}`, `${NOTE_HEAD} the check for new releases has failed ${failures} days running; the server's log says why.`);
        failures = 0;
      }),
    ),
    Effect.catchCause((cause) => Effect.sync(() => log(`the bridge rig's note could not be sent (${String(cause)}); the next check sends it`))),
  );
  return Effect.gen(function* () {
    while (true) {
      yield* round;
      yield* Effect.sleep(LOOK_EVERY_MS);
    }
  });
}
