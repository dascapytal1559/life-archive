// The core's one door to the macOS Keychain for a module's secrets (AGENTS.md: a module does not call the Keychain
// itself; tools/checks/machine.ts holds it): named values of one Keychain service, each JSON kept as base64url in a
// generic password, so nothing secret is ever a process's argument, a file, a log or a commit. Read with `security
// find-generic-password -w`; written through `security -i` on its standard input. A keychain file can be named in place
// of the login keychain (a test's own).
//
// Off macOS there is no Keychain, and nothing is kept: each call fails saying so, so a module's sign-in says on Linux
// that it needs a Mac for now (SETUP.md's "Linux: what works and what does not yet").
//
// The modules that kept their own Keychain code before this door existed, exercise's polar and garmin, still do
// (modules/exercise/machine-exceptions.json lets them by): they keep their secrets in another form than this door's, so
// moving them means the captain enters those secrets again.

import { Data, Effect } from "effect";
import { run } from "./childProcess.ts";

/** The Keychain could not be read or written; never says a secret, nor what `security` said. */
export class SecretStoreError extends Data.TaggedError("SecretStoreError")<{ readonly message: string }> {}

/** Named values of one service: each read as it was written, null when none is kept under that name. */
export interface SecretStore {
  get<T>(name: string): Effect.Effect<T | null, SecretStoreError>;
  set(name: string, value: unknown): Effect.Effect<void, SecretStoreError>;
  remove(name: string): Effect.Effect<void, SecretStoreError>;
}

/** A name or service safe on `security -i`'s line: no space, quote or line break. */
const SAFE = /^[A-Za-z0-9@._:+-]{1,200}$/;

/** Where the raw values are kept by name. */
interface Raw {
  read(name: string): Effect.Effect<string | null, SecretStoreError>;
  write(name: string, value: string): Effect.Effect<void, SecretStoreError>;
  remove(name: string): Effect.Effect<void, SecretStoreError>;
}

function storeOf(raw: Raw, service: string): SecretStore {
  const named = (name: string): Effect.Effect<string, SecretStoreError> =>
    SAFE.test(name) ? Effect.succeed(name) : Effect.fail(new SecretStoreError({ message: `a secret's name may hold letters, digits and @._:+- alone (service ${service})` }));
  return {
    get: <T>(name: string) =>
      named(name).pipe(
        Effect.flatMap(raw.read),
        Effect.flatMap((value) =>
          Effect.try({
            try: () => (value === null ? null : (JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as T)),
            catch: () => new SecretStoreError({ message: `the Keychain's ${service} item cannot be read: sign in again` }),
          }),
        ),
      ),
    set: (name, value) => named(name).pipe(Effect.flatMap((ok) => raw.write(ok, Buffer.from(JSON.stringify(value), "utf8").toString("base64url")))),
    remove: (name) => named(name).pipe(Effect.flatMap(raw.remove)),
  };
}

const OFF_MAC = (service: string) => new SecretStoreError({ message: `sign-ins are kept in the macOS Keychain, and this is not a Mac: ${service} needs one for now` });

/** The values of Keychain service `service`, in the login keychain or the keychain file `file`; on `platform` other than macOS, refusals. */
export function keychainStore(service: string, file?: string, platform: NodeJS.Platform = process.platform): SecretStore {
  if (!SAFE.test(service)) throw new Error(`a Keychain service's name may hold letters, digits and @._:+- alone`);
  const at = file ? [file] : [];
  const failed = (what: string) => () => new SecretStoreError({ message: `the Keychain ${what} (service ${service})` });
  const onMac = <A>(effect: Effect.Effect<A, SecretStoreError>) => (platform === "darwin" ? effect : Effect.fail(OFF_MAC(service)));
  const read: Raw["read"] = (name) =>
    onMac(
      run("/usr/bin/security", ["find-generic-password", "-s", service, "-a", name, "-w", ...at]).pipe(
        Effect.map(({ stdout }) => stdout.trim() as string | null),
        // 44 is security's "not found".
        Effect.catchIf((error) => error.code === 44, () => Effect.succeed(null)),
        // security's own words are never passed on.
        Effect.mapError(failed("could not be read")),
      ),
    );
  return storeOf(
    {
      read,
      write: (name, value) =>
        onMac(
          run("/usr/bin/security", ["-i"], { input: `add-generic-password -U -s ${service} -a ${name} -w ${value} ${at.join(" ")}\n` }).pipe(
            Effect.andThen(read(name)),
            Effect.mapError(failed("did not take a secret")),
            Effect.flatMap((kept) => (kept === value ? Effect.void : Effect.fail(failed("did not keep a secret")()))),
          ),
        ),
      remove: (name) =>
        onMac(
          run("/usr/bin/security", ["delete-generic-password", "-s", service, "-a", name, ...at]).pipe(
            Effect.asVoid,
            Effect.catchIf((error) => error.code === 44, () => Effect.void),
            Effect.mapError(failed("did not remove a secret")),
          ),
        ),
    },
    service,
  );
}

/** Values held in memory, for the tests: the same encoding and checks as the Keychain's. */
export function memoryStore(service = "memory"): SecretStore {
  const held = new Map<string, string>();
  return storeOf(
    {
      read: (name) => Effect.sync(() => held.get(name) ?? null),
      write: (name, value) => Effect.sync(() => void held.set(name, value)),
      remove: (name) => Effect.sync(() => void held.delete(name)),
    },
    service,
  );
}
