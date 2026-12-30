// The notifier: how the archive's jobs and its background work tell whoever looks after the archive something needs
// them (a job that failed, an export round that stopped for the captain). Each note has an id, and a
// note with an id sent before is not sent again where the adapter keeps ids (Infinitary's inbox does).
//
// The adapter is the installation's (notifierLayer): Infinitary's inbox where INFINITARY_AXI names its command
// (infinitary.ts), else this Mac's notifications (desktopNotes), and on a system with none the job's log. It is chosen
// at each note, so a setting changed in .env.local holds from the next one. A module reaches it through the SDK
// (sdk/server.ts): `Notifier` to yield, `notifierLayer` to provide.

import { spawnSync } from "node:child_process";
import { Context, Effect, Layer } from "effect";
import { run, type RunFailed } from "../childProcess.ts";
import { isTestingFolder, namedArchiveFolder } from "../dataHome.ts";
import { infinitaryCommand, infinitaryNotes, infinitaryPhoneNotes } from "./infinitary.ts";

/** What a notifier does: one note, by its id. */
export interface Notes {
  readonly note: (id: string, text: string) => Effect.Effect<void, RunFailed>;
}

/** The notifier a job yields: the installation's adapter (notifierLayer), or a stand-in in tests. */
export class Notifier extends Context.Service<Notifier, Notes>()("life-archive/Notifier") {}

/**
 * This Mac's notifications, titled `title`, so the owner still hears where no agent looks after the archive; on any
 * other system, the line in the job's log. They keep no ids: a job that sends one a day says so in its id and checks.
 */
export const desktopNotes = (log: (line: string) => void, title: string): Notes => ({
  note: (_id, text) =>
    process.platform === "darwin"
      ? run("/usr/bin/osascript", ["-e", `display notification ${JSON.stringify(text.slice(0, 200))} with title ${JSON.stringify(title)}`]).pipe(Effect.asVoid)
      : Effect.sync(() => log(`${title}: ${text}`)),
});

/**
 * Infinitary's inbox for this run, or on a testing folder the log: its data is made up, and a server on it in a
 * checkout whose .env.local names the command must not tell anyone of it.
 */
function infinitaryInbox(command: string, log: (line: string) => void): Notes {
  const folder = namedArchiveFolder();
  return folder && isTestingFolder(folder)
    ? { note: (id) => Effect.sync(() => log(`testing data: not noted infinitary: ${id}`)) }
    : infinitaryNotes(command, log);
}

/** The installation's notifier: Infinitary's inbox, else desktopNotes titled `title`. */
export const notifierLayer = (log: (line: string) => void, title: string) =>
  Layer.succeed(Notifier, {
    note: (id: string, text: string) => {
      const command = infinitaryCommand();
      return (command ? infinitaryInbox(command, log) : desktopNotes(log, title)).note(id, text);
    },
  });

/** One note for the owner's phone: a line, the page it opens, and whether it waits quietly for the morning. "no route" when nothing here passes it on to a phone. */
export type PhoneNote = (id: string, note: { readonly text: string; readonly link: string; readonly quiet: boolean }) => Effect.Effect<"taken" | "no route", RunFailed>;

/** The installation's way to the owner's phone: Infinitary's, or none, as this Mac's own notifications stay on its screen. */
export const phoneNotes = (log: (line: string) => void): PhoneNote => (id, note) => {
  const command = infinitaryCommand();
  return command ? infinitaryPhoneNotes(command, log)(id, note) : Effect.succeed("no route");
};

/** A macOS notification, now, for a run that failed; nothing where there is none (any other system: the job's log has it). */
export function notify(title: string, message: string): void {
  if (process.platform !== "darwin") return;
  const quote = (text: string) => JSON.stringify(text.slice(0, 200));
  spawnSync("/usr/bin/osascript", ["-e", `display notification ${quote(message)} with title ${quote(title)}`], { stdio: "ignore" });
}
