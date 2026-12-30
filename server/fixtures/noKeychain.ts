// Keeps a test off this Mac's own Keychain, which would answer for the archive's real sign-ins: childProcess.ts with
// macOS's `security` refused and noted in place of run. In the test, before what it tests:
//
//   vi.mock("../childProcess.ts", async (original) => (await import("../fixtures/noKeychain.ts")).withNoKeychain(await original()));
//   afterEach(() => expect(keychainAsked.splice(0)).toEqual([]));

import { Effect } from "effect";

type ChildProcess = typeof import("../childProcess.ts");

/** The arguments of each `security` a test would have run. */
export const keychainAsked: string[][] = [];

export function withNoKeychain(real: ChildProcess): ChildProcess {
  const run: ChildProcess["run"] = (program, args, ...rest) => {
    if (program !== "/usr/bin/security") return real.run(program, args, ...rest);
    return Effect.suspend(() => {
      keychainAsked.push(args);
      return Effect.fail(new real.RunFailed({ message: "a test asks no Keychain" }));
    });
  };
  return { ...real, run };
}
