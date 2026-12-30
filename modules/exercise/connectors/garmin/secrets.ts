// The captain's Garmin Personal API key, kept through the core's door (sdk/server.ts's secretTexts): in this Mac's login
// Keychain, or with the archive on a locked volume in its sign-ins file there; never in a log or a commit. One text, as
// Garmin gave it, service KEYCHAIN_SERVICE, account KEYCHAIN_ACCOUNT, labelled KEYCHAIN_LABEL in a Keychain; a new key,
// when the old one expires, replaces it. A keychain file can be named instead of the login keychain (the tests' own). The
// access tokens the key is exchanged for are never kept: each lasts a day, and the connector asks for another as it needs
// one (api.ts). Off macOS there is no Keychain: each call fails saying the key needs a Mac for now (SETUP.md's "Linux:
// what works and what does not yet").

import { Data, Effect } from "effect";
import { secretTexts, signInsPlace } from "life-archive/sdk/server.ts";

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
  const kept = secretTexts(KEYCHAIN_SERVICE, { file: keychainFile, label: KEYCHAIN_LABEL, platform });
  return {
    key: kept.read(KEYCHAIN_ACCOUNT).pipe(
      Effect.map((value) => value || null),
      Effect.mapError(() => new GarminSecretsError({ message: `${signInsPlace()} could not be read (service ${KEYCHAIN_SERVICE}, account ${KEYCHAIN_ACCOUNT})` })),
    ),
    setKey: (value) =>
      SAFE.test(value)
        ? kept.write(KEYCHAIN_ACCOUNT, value).pipe(Effect.mapError(() => new GarminSecretsError({ message: `${signInsPlace()} did not take the key (service ${KEYCHAIN_SERVICE})` })))
        : Effect.fail(new GarminSecretsError({ message: "the key holds a character this archive does not keep (only letters, digits and . _ ~ + / = : -)" })),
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
