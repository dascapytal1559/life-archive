// The notifier's Infinitary adapter (notifier.ts), for an installation whose agents Infinitary runs: configured by
// INFINITARY_AXI (.env.example, in .env.local), the path of the `infinitary-axi` command, its notes go to Infinitary's
// inbox, `infinitary-axi note --request-id`, which keeps one note for an id however often it is sent.

import { createHash } from "node:crypto";
import { basename } from "node:path";
import { Effect } from "effect";
import { run, RunFailed } from "../childProcess.ts";
import { pathSetting } from "../dataHome.ts";
import type { Notes } from "./notifier.ts";

/**
 * The command INFINITARY_AXI names (the environment, then .env.local), or null where it names none. "off" is none: an
 * environment can then turn off what .env.local names, which an empty variable cannot (dataHome.ts's envSetting).
 */
export function infinitaryCommand(command: string | undefined = pathSetting("INFINITARY_AXI")): string | null {
  return command && command !== "off" ? command : null;
}

/** The longest id the inbox takes. */
const LONGEST_ID = 128;

/**
 * `id` as the inbox takes a request id (letters, digits and `._:@/+-`, at most 128), so a note is never refused for its
 * id: each character but letters, digits and `._:-` becomes `_`, as does a leading dot, and a longer id is cut, its hash
 * at the end keeping two apart. An id already good is kept as it is. The set is narrower than the inbox's because ids
 * have been sent in this form (a time's `+11:00` as `_11:00`): a wider one would give a note sent before a new id, and
 * the inbox would take it again.
 */
export function inboxId(id: string): string {
  const safe = id.replace(/[^A-Za-z0-9._:-]/g, "_").replace(/^\./, "_");
  if (safe.length <= LONGEST_ID) return safe;
  const hash = createHash("sha256").update(id).digest("hex").slice(0, 16);
  return `${safe.slice(0, LONGEST_ID - hash.length - 1)}-${hash}`;
}

/** How many of Infinitary's rules wake on a note, from the command's `--json` answer; undefined when it does not say. */
function listening(answer: string): number | undefined {
  try {
    return (JSON.parse(answer) as { listening?: number }).listening;
  } catch {
    return undefined;
  }
}

/**
 * How long the command has to answer a note. One that never answers would otherwise hold its sender for good: the
 * recorder's hourly check (modules/location-history/server/recorderWatch.ts) waits on its notes, and would not look again.
 */
export const NOTE_ANSWER_MS = 30_000;

/**
 * Notes into Infinitary's inbox through `command`, each logged as sent. It takes a note only while the app is open and
 * its command turned on, and keeps nothing otherwise: the note fails, for its sender to send again, as one the command
 * has not answered within NOTE_ANSWER_MS does, once the command has been stopped (childProcess.ts's `run`, interrupted).
 */
export const infinitaryNotes = (command: string, log: (line: string) => void): Notes => ({
  note: (id, text) =>
    run(command, ["note", "--json", "--source", "life-archive", "--request-id", inboxId(id), "--", text]).pipe(
      Effect.timeoutOrElse({ duration: NOTE_ANSWER_MS, orElse: () => Effect.fail(new RunFailed({ message: `${basename(command)} did not answer within ${NOTE_ANSWER_MS / 1000} s` })) }),
      Effect.tap(({ stdout }) => Effect.sync(() => log(`noted infinitary: ${id}${listening(stdout) === 0 ? " (saved; no rule listens)" : ""}`))),
      // The command says why on its output, which a failed run does not keep.
      Effect.mapError((failed) => new RunFailed({ message: `${failed.message} (is Infinitary open, with its command turned on in Settings?)`, code: failed.code })),
      Effect.asVoid,
    ),
});
