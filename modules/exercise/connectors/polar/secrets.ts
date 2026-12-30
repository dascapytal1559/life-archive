// Polar's secrets, kept through the core's door (sdk/server.ts's secretTexts): in this Mac's login Keychain, or with the
// archive on a locked volume in its sign-ins file there; never in a log or a commit. Two texts of the service
// KEYCHAIN_SERVICE:
//   client  the API client the captain registered at admin.polaraccesslink.com: "<client id>:<client secret>"
//   token   the access token his login gave, and his Polar user id: "<user id>:<access token>"
// A keychain file can be named instead of the login keychain (the tests' own). Off macOS there is no Keychain: each call
// fails saying Polar needs a Mac for now (SETUP.md's "Linux: what works and what does not yet").

import { Data, Effect } from "effect";
import { secretTexts, signInsPlace } from "life-archive/sdk/server.ts";

export const KEYCHAIN_SERVICE = "life-archive-polar";

/** The API client the captain registered. */
export interface PolarClient {
  id: string;
  secret: string;
}

/** The access token of the captain's login, and his Polar user id. */
export interface PolarToken {
  userId: string;
  accessToken: string;
}

/** The Keychain could not be read or written; never says a secret. */
export class PolarSecretsError extends Data.TaggedError("PolarSecretsError")<{ readonly message: string }> {}

/** Where Polar's secrets are kept. */
export interface PolarSecrets {
  client: Effect.Effect<PolarClient | null, PolarSecretsError>;
  setClient(client: PolarClient): Effect.Effect<void, PolarSecretsError>;
  token: Effect.Effect<PolarToken | null, PolarSecretsError>;
  setToken(token: PolarToken): Effect.Effect<void, PolarSecretsError>;
}

/** What a secret's part may hold, so it is safe on `security -i`'s line and parts from the other at the colon: no space, quote or colon. */
const SAFE = /^[A-Za-z0-9._~+/=-]+$/;

/** The secrets in the login keychain, or in the keychain file `keychainFile`; on `platform` other than macOS, refusals. */
export function keychainSecrets(keychainFile?: string, platform: NodeJS.Platform = process.platform): PolarSecrets {
  if (platform !== "darwin") {
    const offMac = Effect.fail(new PolarSecretsError({ message: "Polar's secrets are kept in the macOS Keychain, and this is not a Mac: the polar connector needs one for now" }));
    return { client: offMac, setClient: () => offMac, token: offMac, setToken: () => offMac };
  }
  const kept = secretTexts(KEYCHAIN_SERVICE, { file: keychainFile, platform });
  const read = (account: string): Effect.Effect<[string, string] | null, PolarSecretsError> =>
    kept.read(account).pipe(
      Effect.map((value) => {
        const colon = value?.indexOf(":") ?? -1;
        return value !== null && colon > 0 ? ([value.slice(0, colon), value.slice(colon + 1)] as [string, string]) : null;
      }),
      Effect.mapError(() => new PolarSecretsError({ message: `${signInsPlace()} could not be read (service ${KEYCHAIN_SERVICE}, ${account})` })),
    );
  const write = (account: string, first: string, second: string): Effect.Effect<void, PolarSecretsError> =>
    SAFE.test(first) && SAFE.test(second)
      ? kept.write(account, `${first}:${second}`).pipe(Effect.mapError(() => new PolarSecretsError({ message: `${signInsPlace()} did not take Polar's ${account} (service ${KEYCHAIN_SERVICE})` })))
      : Effect.fail(new PolarSecretsError({ message: `Polar's ${account} holds a character this archive does not keep (only letters, digits and . _ ~ + / = -)` }));
  return {
    client: read("client").pipe(Effect.map((found) => found && { id: found[0], secret: found[1] })),
    setClient: (client) => write("client", client.id, client.secret),
    token: read("token").pipe(Effect.map((found) => found && { userId: found[0], accessToken: found[1] })),
    setToken: (token) => write("token", token.userId, token.accessToken),
  };
}

/** Secrets held in memory, for the tests. */
export function memorySecrets(start: { client?: PolarClient; token?: PolarToken } = {}): PolarSecrets & { held: { client?: PolarClient; token?: PolarToken } } {
  const held = { ...start };
  return {
    held,
    client: Effect.sync(() => held.client ?? null),
    setClient: (client) => Effect.sync(() => void (held.client = client)),
    token: Effect.sync(() => held.token ?? null),
    setToken: (token) => Effect.sync(() => void (held.token = token)),
  };
}
