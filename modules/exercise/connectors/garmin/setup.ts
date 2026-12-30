// `npm run module -- exercise garmin setup`: connects the archive to the captain's Garmin account through his Personal API
// key (docs/events.md's "Workouts from Garmin"). Only he can make the key, on Garmin Connect's own page:
//
//   1. With a key already in the Keychain (and no --replace), that key is checked: exchanged for an access token and
//      one page of his activities asked for. A key Garmin refuses (expired, deleted) asks for a new one, as --replace does.
//   2. Otherwise: the steps to make one (Garmin Connect on the web, Profile & Account, Account Settings, Personal API
//      Key, Create Key: accept Garmin's conditions, choose how long it lasts, and copy it, as it is shown once), its page
//      opened in his browser, and the key asked for at the terminal, unseen, then checked as above before it is kept.
//   3. The key kept where secrets.ts says, never printed or written anywhere else; the connector switched on in its
//      settings (data/connectors/garmin.json), so the server fetches from its next look; and the trust rule explained
//      while there is none.

import { Data, Effect } from "effect";
import { signInsPlace } from "life-archive/sdk/server.ts";
import { familyOfType, type GarminSummary } from "./activity.ts";
import { PERSONAL_API, personalApi, type GarminError } from "./api.ts";
import { GarminSecretsError, type GarminSecrets } from "./secrets.ts";
import { readSettings, updateSettings } from "./settings.ts";

/** The page where the captain makes his key. */
export const KEY_PAGE = "https://connect.garmin.com/app/settings/personalApiToken";

export const KEY_STEPS = [
  "Make a Personal API key on Garmin Connect (it is shown once, so copy it before closing the page):",
  "  1. Garmin Connect on the web: Profile & Account (your picture, top right), Account Settings, Personal API Key.",
  "  2. Create Key: read and accept Garmin's conditions, and choose how long it lasts (30, 90 or 180 days, or a year).",
  "  3. Copy the key, and paste it here.",
  `  The page: ${KEY_PAGE}`,
];

/** Why the setup did not connect Garmin, in words for the captain; never the key. */
export class GarminSetupFailed extends Data.TaggedError("GarminSetupFailed")<{ readonly message: string }> {}

export interface SetupOptions {
  secrets: GarminSecrets;
  /** data/connectors/garmin.json. */
  settingsFile: string;
  /** Asks the captain a question at the terminal; `secret` keeps his answer unseen. */
  ask: (question: string, options?: { secret?: boolean }) => Effect.Effect<string>;
  /** Opens a page in his browser. */
  open: (url: string) => Effect.Effect<void>;
  log: (line: string) => void;
  /** Asks for a new key even when the Keychain holds one. */
  replace?: boolean;
  /** The Personal API, a made-up one in the tests. */
  apiUrl?: string;
}

/** What the check of a key found: its access token's end, and the newest activity Garmin has, if any. */
export interface KeyCheck {
  tokenUntil: number;
  newest: GarminSummary | null;
}

/** Checks a key: an access token for it, and the first page of the activities. */
export const checkKey = (key: string, apiUrl = PERSONAL_API): Effect.Effect<KeyCheck, GarminError> =>
  Effect.gen(function* () {
    const api = personalApi(apiUrl, key);
    const access = yield* api.accessToken;
    const page = yield* api.search({ start: 0 });
    const newest = [...page].sort((a, b) => (b.startTimeGMT ?? "").localeCompare(a.startTimeGMT ?? ""))[0] ?? null;
    return { tokenUntil: access.expiresAt, newest };
  });

/** Connects Garmin (see the top of this file); fails with why it could not. */
export const garminSetup = (options: SetupOptions): Effect.Effect<{ kept: "new" | "existing"; check: KeyCheck }, GarminSetupFailed> =>
  Effect.gen(function* () {
    const { secrets, log } = options;
    const failed = (message: string) => new GarminSetupFailed({ message });
    const keychain = <A>(effect: Effect.Effect<A, GarminSecretsError>) => effect.pipe(Effect.mapError((error) => failed(error.message)));
    const check = (key: string) =>
      checkKey(key, options.apiUrl).pipe(
        Effect.mapError((error) => failed(error._tag === "GarminKeyRefused" ? `${error.message}; make another (npm run module -- exercise garmin setup --replace)` : `Garmin did not answer as it should: ${error.message}`)),
      );

    let kept: "new" | "existing" = "existing";
    let result: KeyCheck | null = null;
    const held = options.replace ? null : yield* keychain(secrets.key);
    if (held) {
      log(`Checking the Personal API key ${signInsPlace()} holds (--replace to give another).`);
      const checked = yield* Effect.result(check(held));
      if (checked._tag === "Success") result = checked.success;
      else log(`${checked.failure.message.replace(/; make another.*$/, "")}. Give a new one.`);
    }
    if (!result) {
      for (const line of KEY_STEPS) log(line);
      yield* options.open(KEY_PAGE);
      const key = (yield* options.ask("Personal API key (not shown): ", { secret: true })).trim();
      if (!key) return yield* failed("no key was given");
      result = yield* check(key);
      yield* keychain(secrets.setKey(key));
      kept = "new";
      log(`Kept the key in ${signInsPlace()}.`);
    }

    const settings = yield* Effect.tryPromise({ try: () => readSettings(options.settingsFile), catch: (error) => failed((error as Error).message) });
    yield* Effect.tryPromise({ try: () => updateSettings(options.settingsFile, { enabled: true }), catch: (error) => failed((error as Error).message) });
    const newest = result.newest;
    log(
      `Connected: Garmin took the key${newest ? `, and its newest activity is a ${familyOfType(newest.activityType?.typeKey)} on ${(newest.startTimeLocal ?? newest.startTimeGMT ?? "").slice(0, 10)}` : ", and has no activities yet"}. ` +
        "The garmin connector is switched on: the archive's server fetches at its next look (restart it to fetch now), or run npm run archive -- import garmin.",
    );
    if (settings.trustedHeartRate === undefined) {
      log(
        `Its heart rate is trusted only once you say so, a strap's paired with the watch and the wrist's alike: ` +
          `add "trustedHeartRate": [{"device": "Forerunner 965", "sensor": "Polar H10"}] to ${options.settingsFile} (docs/events.md's "Workouts from Garmin").`,
      );
    }
    return { kept, check: result };
  });
