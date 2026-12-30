// The sign-ins of an archive on a locked volume (keychain.ts, archive/nasPassword.ts): one file beside the archive's
// folder on the volume, its owner's alone, in place of the login Keychain, which is open whenever the account is signed
// in. Outside the archive's folder, so no backup of the folder holds it. `{service: {name: value}}`, each value the
// string the Keychain keeps under that service and account, so one copied from a Keychain is used as it is.

import { chmodSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { takeFileLock } from "../fileLock.ts";

type Kept = Record<string, Record<string, string>>;

function read(file: string): Kept {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Kept;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    // JSON's own message quotes what it could not read.
    throw new Error("the sign-ins' file cannot be read", { cause: (error as NodeJS.ErrnoException).code });
  }
}

export const signInKept = (file: string, service: string, name: string): string | null => read(file)[service]?.[name] ?? null;

/** Which are kept, by service and name, never a value. */
export const signInsKept = (file: string): Array<{ service: string; name: string }> =>
  Object.entries(read(file)).flatMap(([service, names]) => Object.keys(names).map((name) => ({ service, name })));

/** Keeps `value` under a service and name, or with null forgets it: whole or not at all, one process at a time. */
export async function keepSignIn(file: string, service: string, name: string, value: string | null): Promise<void> {
  const lock = await takeFileLock({ file: `${file}.lock`, words: { name: "sign-ins' lock", other: "another sign-in", holder: "another sign-in" }, what: "keeping a sign-in", waitSeconds: 10, say: () => {} });
  const partial = `${file}.${process.pid}.partial`;
  try {
    const kept = read(file);
    const { [name]: _gone, ...others } = kept[service] ?? {};
    writeFileSync(partial, `${JSON.stringify({ ...kept, [service]: value === null ? others : { ...others, [name]: value } }, null, 2)}\n`, { mode: 0o600 });
    chmodSync(partial, 0o600);
    renameSync(partial, file);
  } finally {
    rmSync(partial, { force: true });
    await lock?.release();
  }
}

/** The command that prints a value and nothing else, for a program that asks for its password by a command (restic). plutil is macOS's own, and a name's dots would read as its path's. */
export function printCommand(file: string, service: string, name: string): string {
  if (/[.'"\\]/.test(`${service}${name}`) || file.includes("'")) throw new Error(`no command prints the sign-in ${service} ${name}`);
  return `/usr/bin/plutil -extract ${service}.${name} raw -o - '${file}'`;
}
