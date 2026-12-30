// The Google accounts' sign-ins for reading their calendars, kept through the core's door (sdk/server.ts's
// keychainStore), service KEYCHAIN_SERVICE: in the login Keychain, or with the archive on a locked volume in its sign-ins
// file there, and nowhere else: never in a log or a commit.
//
//   accounts           the addresses signed in to
//   account:<address>  that account's refresh token, with the OAuth client it was granted to
//   client             the OAuth client the last sign-in used, for the next

import { Effect } from "effect";
import { keychainStore, memoryStore, type SecretStore, type SecretStoreError } from "life-archive/sdk/server.ts";

export const KEYCHAIN_SERVICE = "life-archive-plans";

/** The OAuth client of the owner's own Google Cloud project (type Desktop app). */
export interface OAuthClient {
  id: string;
  secret: string;
}

/** An account signed in to. */
export interface SignedIn {
  client: OAuthClient;
  refreshToken: string;
}

export interface SignIns {
  readonly accounts: Effect.Effect<string[], SecretStoreError>;
  account(address: string): Effect.Effect<SignedIn | null, SecretStoreError>;
  setAccount(address: string, signedIn: SignedIn): Effect.Effect<void, SecretStoreError>;
  removeAccount(address: string): Effect.Effect<void, SecretStoreError>;
  readonly client: Effect.Effect<OAuthClient | null, SecretStoreError>;
  setClient(client: OAuthClient): Effect.Effect<void, SecretStoreError>;
}

const ADDRESS = /^[a-z0-9._+-]+@[a-z0-9.-]+$/;

/** An account's address as the archive keeps it, lower-case; null when it is not one. */
export function accountAddress(text: string): string | null {
  const address = text.trim().toLowerCase();
  return ADDRESS.test(address) ? address : null;
}

function signInsIn(store: SecretStore): SignIns {
  const accounts = store.get<string[]>("accounts").pipe(Effect.map((kept) => kept ?? []));
  return {
    accounts,
    account: (address) => store.get<SignedIn>(`account:${address}`),
    setAccount: (address, signedIn) =>
      Effect.gen(function* () {
        yield* store.set(`account:${address}`, signedIn);
        yield* store.set("accounts", [...new Set([...(yield* accounts), address])].sort());
      }),
    removeAccount: (address) =>
      Effect.gen(function* () {
        yield* store.set("accounts", (yield* accounts).filter((kept) => kept !== address));
        yield* store.remove(`account:${address}`);
      }),
    client: store.get<OAuthClient>("client"),
    setClient: (client) => store.set("client", client),
  };
}

/** The sign-ins in the login keychain, or in the keychain file `file`. */
export const keychainSignIns = (file?: string): SignIns => signInsIn(keychainStore(KEYCHAIN_SERVICE, file));

/** Sign-ins held in memory, for the tests. */
export function memorySignIns(signedIn: Record<string, SignedIn> = {}): SignIns {
  const signIns = signInsIn(memoryStore(KEYCHAIN_SERVICE));
  for (const [address, kept] of Object.entries(signedIn)) Effect.runSync(signIns.setAccount(address, kept));
  return signIns;
}
