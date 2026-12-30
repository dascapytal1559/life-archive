// The core's one door to the macOS Keychain for a module's secrets (AGENTS.md: a module does not call the Keychain
// itself; tools/checks/machine.ts holds it): named values of one Keychain service, each JSON kept as base64url in a
// generic password, so nothing secret is ever a process's argument, a file, a log or a commit. Read with `security
// find-generic-password -w`; written through `security -i` on its standard input. A keychain file can be named in place
// of the login keychain (a test's own).
//
// Off macOS there is no Keychain, and nothing is kept: each call fails saying so, so a module's sign-in says on Linux
// that it needs a Mac for now (SETUP.md's "Linux: what works and what does not yet").
//
// An archive on a locked volume keeps them in a file there instead (volume/signInsFile.ts), and never asks the Keychain.
//
// secretTexts is the same door for a secret kept as plain text, in a form it had before this door existed (exercise's
// polar and garmin).

import { Data, Effect } from "effect";
import { run } from "./childProcess.ts";
import { onVolume, refuseLocked } from "./dataHome.ts";
import { keepSignIn, signInKept } from "./volume/signInsFile.ts";

/** Where this archive keeps its sign-ins, in a sentence. */
export const signInsPlace = (): string => (onVolume() ? "the sign-ins file on the archive's volume" : "the Keychain");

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

/** What a text kept as it is may hold, so it is safe on `security -i`'s line: no space, quote or line break. */
const SAFE_TEXT = /^[A-Za-z0-9._~+/=:-]+$/;

/** A label or a file's path, which that line holds between double quotes: no quote, backslash or line break, which would end it there. */
const SAFE_QUOTED = /^[^"\\\p{Cc}]{1,1000}$/u;

/** Named texts of one service, each kept as it is given. */
export interface SecretTexts {
  read(name: string): Effect.Effect<string | null, SecretStoreError>;
  write(name: string, value: string): Effect.Effect<void, SecretStoreError>;
  remove(name: string): Effect.Effect<void, SecretStoreError>;
}

/** `texts` of `service`, asked by no name `security -i`'s line could not hold whole: every store's way in, so no caller can reach past it. */
function byName(service: string, texts: SecretTexts): SecretTexts {
  const named = <A>(name: string, work: Effect.Effect<A, SecretStoreError>): Effect.Effect<A, SecretStoreError> =>
    SAFE.test(name) ? work : Effect.fail(new SecretStoreError({ message: `a secret's name may hold letters, digits and @._:+- alone (service ${service})` }));
  return {
    read: (name) => named(name, texts.read(name)),
    write: (name, value) => named(name, texts.write(name, value)),
    remove: (name) => named(name, texts.remove(name)),
  };
}

function storeOf(raw: SecretTexts, service: string): SecretStore {
  return {
    get: <T>(name: string) =>
      raw.read(name).pipe(
        Effect.flatMap((value) =>
          Effect.try({
            try: () => (value === null ? null : (JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as T)),
            catch: () => new SecretStoreError({ message: `${signInsPlace()}'s ${service} item cannot be read: sign in again` }),
          }),
        ),
      ),
    set: (name, value) => raw.write(name, Buffer.from(JSON.stringify(value), "utf8").toString("base64url")),
    remove: raw.remove,
  };
}

const OFF_MAC = (service: string) => new SecretStoreError({ message: `sign-ins are kept in the macOS Keychain, and this is not a Mac: ${service} needs one for now` });

/** A service's texts in the sign-ins file `file`. */
function inFile(file: string, service: string): SecretTexts {
  const attempt = <A>(what: string, work: () => A | Promise<A>) =>
    Effect.tryPromise({
      try: async () => {
        // A locked volume's file is not there: that must never read as no sign-in.
        refuseLocked();
        return await work();
      },
      catch: (error) => new SecretStoreError({ message: `the sign-ins file ${what} (service ${service}): ${(error as Error).message}` }),
    });
  return {
    read: (name) => attempt("could not be read", () => signInKept(file, service, name)),
    write: (name, value) => attempt("did not take a secret", () => keepSignIn(file, service, name, value)),
    remove: (name) => attempt("did not remove a secret", () => keepSignIn(file, service, name, null)),
  };
}

/** What names a Keychain: a keychain file in place of the login one (a test's own), a label for a new item, and the system. */
export interface KeychainOptions {
  readonly file?: string;
  readonly label?: string;
  readonly platform?: NodeJS.Platform;
}

/** The texts of Keychain service `service`; on a system other than macOS, refusals; with the archive on a locked volume and no keychain file named, the sign-ins file's. */
export function secretTexts(service: string, { file, label, platform = process.platform }: KeychainOptions = {}): SecretTexts {
  if (!SAFE.test(service)) throw new Error(`a Keychain service's name may hold letters, digits and @._:+- alone`);
  for (const [what, value] of [["label", label], ["file", file]] as const) if (value !== undefined && !SAFE_QUOTED.test(value)) throw new Error(`a Keychain ${what} may hold no quote, backslash or line break`);
  const signIns = file === undefined && platform === "darwin" ? onVolume()?.signIns : undefined;
  if (signIns !== undefined) return byName(service, inFile(signIns, service));
  const at = file ? [file] : [];
  const labelled = label === undefined ? "" : `-l "${label}" `;
  const failed = (what: string) => () => new SecretStoreError({ message: `the Keychain ${what} (service ${service})` });
  const onMac = <A>(effect: Effect.Effect<A, SecretStoreError>) => (platform === "darwin" ? effect : Effect.fail(OFF_MAC(service)));
  const read: SecretTexts["read"] = (name) =>
    onMac(
      run("/usr/bin/security", ["find-generic-password", "-s", service, "-a", name, "-w", ...at]).pipe(
        Effect.map(({ stdout }) => stdout.trim() as string | null),
        // 44 is security's "not found".
        Effect.catchIf((error) => error.code === 44, () => Effect.succeed(null)),
        // security's own words are never passed on.
        Effect.mapError(failed("could not be read")),
      ),
    );
  return byName(service, {
    read,
    write: (name, value) =>
      onMac(
        !SAFE_TEXT.test(value)
          ? Effect.fail(failed("takes no secret with a space, a quote or a line break")())
          : run("/usr/bin/security", ["-i"], { input: `add-generic-password -U -s ${service} -a ${name} ${labelled}-w ${value}${file === undefined ? "" : ` "${file}"`}\n` }).pipe(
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
  });
}

/** The values of Keychain service `service`, in the login keychain or the keychain file `file` (secretTexts says where else), each JSON as base64url. */
export const keychainStore = (service: string, file?: string, platform: NodeJS.Platform = process.platform): SecretStore => storeOf(secretTexts(service, { file, platform }), service);

/** Values held in memory, for the tests: the same encoding and checks as the Keychain's. */
export function memoryStore(service = "memory"): SecretStore {
  const held = new Map<string, string>();
  return storeOf(
    byName(service, {
      read: (name) => Effect.sync(() => held.get(name) ?? null),
      write: (name, value) => Effect.sync(() => void held.set(name, value)),
      remove: (name) => Effect.sync(() => void held.delete(name)),
    }),
    service,
  );
}
