// The captain's Garmin Personal API key, in this Mac's login Keychain and nowhere else: never in a file, a log or a
// commit. One generic password, service KEYCHAIN_SERVICE, account KEYCHAIN_ACCOUNT, labelled KEYCHAIN_LABEL. It is read
// with `security find-generic-password -w` and stored through `security -i` on its standard input, so it is never a
// process's argument; `-U` replaces the one there (a new key, when the old one expires). A keychain file can be named
// instead of the login keychain (the tests' own). The access tokens the key is exchanged for are never kept: each lasts a
// day, and the connector asks for another as it needs one (api.ts). Off macOS there is no Keychain: each call fails
// saying the key needs a Mac for now (SETUP.md's "Linux: what works and what does not yet").
//
// It still calls `security` itself, not through the core's door (sdk/server.ts's keychainStore): that door keeps JSON
// as base64url, and this key is kept as it is, so moving it means the captain types the key in again
// (machine-exceptions.json beside module.ts lets it by until then).

import { Data, Effect } from "effect";
import { run } from "life-archive/sdk/server.ts";

export const KEYCHAIN_SERVICE = "life-archive-garmin-personal-api";
export const KEYCHAIN_ACCOUNT = "personal-api-key";
export const KEYCHAIN_LABEL = "Life archive: Garmin Personal API key";

/** The Keychain could not be read or written; never says the key. */
export class GarminSecretsError extends Data.TaggedError("GarminSecretsError")<{ readonly message: string }> {}

/** Where the key is kept. */
export interface GarminSecrets {
  key: Effect.Effect<string | null, GarminSecretsError>;
  setKey(key: string): Effect.Effect<void, GarminSecretsError>;
}

/** What a key may hold, so it is safe on `security -i`'s line: no space or quote. */
const SAFE = /^[A-Za-z0-9._~+/=:-]+$/;

/** The key in the login keychain, or in the keychain file `keychainFile`; on `platform` other than macOS, refusals. */
export function keychainSecrets(keychainFile?: string, platform: NodeJS.Platform = process.platform): GarminSecrets {
  if (platform !== "darwin") {
    const offMac = Effect.fail(new GarminSecretsError({ message: "the Garmin key is kept in the macOS Keychain, and this is not a Mac: the garmin connector needs one for now" }));
    return { key: offMac, setKey: () => offMac };
  }
  const keychain = keychainFile ? [keychainFile] : [];
  const key = run("/usr/bin/security", ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT, "-w", ...keychain]).pipe(
    Effect.map(({ stdout }) => stdout.trim() || null),
    // 44 is security's "not found".
    Effect.catchIf((error) => error.code === 44, () => Effect.succeed(null)),
    Effect.mapError(() => new GarminSecretsError({ message: `the Keychain could not be read (service ${KEYCHAIN_SERVICE}, account ${KEYCHAIN_ACCOUNT})` })),
  );
  return {
    key,
    setKey: (value) =>
      Effect.gen(function* () {
        if (!SAFE.test(value)) return yield* new GarminSecretsError({ message: "the key holds a character this archive does not keep (only letters, digits and . _ ~ + / = : -)" });
        yield* run("/usr/bin/security", ["-i"], {
          input: `add-generic-password -U -s ${KEYCHAIN_SERVICE} -a ${KEYCHAIN_ACCOUNT} -l "${KEYCHAIN_LABEL}" -w ${value} ${keychain.join(" ")}\n`,
        }).pipe(
          // security's own words could quote the line it was given, so they are never passed on.
          Effect.mapError(() => new GarminSecretsError({ message: `the Keychain did not take the key (service ${KEYCHAIN_SERVICE})` })),
        );
        if ((yield* key) !== value) return yield* new GarminSecretsError({ message: "the Keychain did not keep the key" });
      }),
  };
}

/** A key held in memory, for the tests. */
export function memorySecrets(start: string | null = null): GarminSecrets & { held: { key: string | null } } {
  const held = { key: start };
  return {
    held,
    key: Effect.sync(() => held.key),
    setKey: (value) => Effect.sync(() => void (held.key = value)),
  };
}
