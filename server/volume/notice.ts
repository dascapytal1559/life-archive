// The one notice of a locked archive, and its one reminder (docs/locked-volume.md). After a restart the owner's phone is
// told once, by the installation's way to it (notifier.ts's phoneNotes), with the page's address; if the archive is
// still locked 30 minutes after that, once more; and never otherwise, so an archive its owner locked says nothing.
//
// A note counts as told once something took it that passes it on to the phone. While nothing does it is tried again,
// and this Mac's own screen says so once meanwhile, which is the most an installation with no way to a phone has.
//
// What was told is kept in a small file off the volume, which is locked: the waiting program can itself be started again
// (its checkout moved on), and this Mac's own notifications keep no ids to hold a second one back.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { Clock, Effect } from "effect";
import type { Notes, PhoneNote } from "../notifier/notifier.ts";
import { sleepFor, sleepUntil } from "../sleepUntil.ts";
import { waitingLine } from "./words.ts";

/** How long after the notice an archive still locked is reminded of. */
export const REMINDER_MS = 30 * 60_000;

/** How soon a note the notifier did not take is sent again: Infinitary takes none until its app is open. */
const RETRY_MS = 60_000;

/** How soon a way to the phone is looked for again where there was none: each look leaves a note in Infinitary's log. */
const NO_ROUTE_MS = 10 * 60_000;

/** The hours, by this machine's clock, a note waits quietly for the morning: from 22:00 to 07:00. */
const NIGHT = { from: 22, to: 7 };

/** What this start of the machine has been told. */
interface Told {
  /** The start's own id (kern.bootsessionuuid). */
  readonly start: string;
  readonly noticedAt?: number;
  readonly remindedAt?: number;
  /** How many notes nothing passed on to the phone. */
  readonly unheard?: number;
  /** The archive was open at some time since: a lock after that is the owner's own. */
  readonly opened?: boolean;
}

/** What has been told of the start `start`, by the file `file`; nothing yet when it is of an earlier one. */
function told(file: string, start: string): Told {
  try {
    const kept = JSON.parse(readFileSync(file, "utf8")) as Told;
    if (kept.start === start) return kept;
  } catch {
    // None kept, or one that cannot be read: nothing told of this start.
  }
  return { start };
}

function keep(file: string, now: Told): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(now)}\n`);
}

/** Keeps that the archive was open since the start `start`. */
export const openedSince = (file: string, start: string): void => keep(file, { ...told(file, start), opened: true });

const isNight = (at: number): boolean => {
  const hour = new Date(at).getHours();
  return hour >= NIGHT.from || hour < NIGHT.to;
};

/** Sends the notice and the reminder this start of the machine is still owed; run while the archive is locked, and stopped as it opens. `here` is this Mac's own screen. */
export const tellOnce = ({ file, start, page, phone, here, log }: { file: string; start: string; page: string; phone: PhoneNote; here: Notes; log: (line: string) => void }): Effect.Effect<void> =>
  Effect.gen(function* () {
    let now = told(file, start);
    /** Sends one note until something takes it for the phone: when it was. */
    const send = (id: string, what: string): Effect.Effect<number> =>
      Effect.gen(function* () {
        const at = yield* Clock.currentTimeMillis;
        const text = `${what} ${waitingLine()}`;
        // A note nothing passed on is kept under its id all the same, so the next try needs one of its own to be a new note.
        const own = [id, start, ...(now.unheard ? [now.unheard] : [])].join(":");
        const went = yield* phone(own, { text, link: page, quiet: isNight(at) }).pipe(Effect.catch((error) => Effect.succeed({ refused: error.message })));
        if (went === "taken") return at;
        if (went === "no route") {
          if (!now.unheard) {
            log("nothing here passes a notice on to the owner's phone, so it is on this Mac's screen alone; looking again every 10 minutes (docs/locked-volume.md's \"The notice on the phone\")");
            yield* here.note(own, `${text} ${page}`).pipe(Effect.ignore);
          }
          keep(file, (now = { ...now, unheard: (now.unheard ?? 0) + 1 }));
        } else log(`the notice was not taken, so it is sent again in a minute: ${went.refused}`);
        yield* sleepFor(went === "no route" ? NO_ROUTE_MS : RETRY_MS);
        return yield* send(id, what);
      });
    if (now.opened) return;
    if (now.noticedAt === undefined) {
      const noticedAt = yield* send("archive-locked", "The archive is locked after a restart.");
      keep(file, (now = { ...now, noticedAt }));
    }
    if (now.remindedAt !== undefined) return;
    yield* sleepUntil(now.noticedAt! + REMINDER_MS);
    const remindedAt = yield* send("archive-still-locked", "The archive is still locked. This is the one reminder.");
    keep(file, { ...now, remindedAt });
  });
