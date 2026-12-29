// The purchases' trail, modules/purchases/trail.log in the archive's folder: one line an event, each carrying the
// SHA-256 of the line before, so an edit breaks the chain where it was made, as the vault's logins.log does
// (docs/site-host.md's "The vault"). Never a card's number, expiry or code, never a token: what happened, to which
// purchase, at which shop, for how much, and why a refusal was one. Its writers (the server's tools, the owner's
// connect and disconnect) take turns through trail.lock beside it, so two never chain to the same line.
//
// A break is repaired by acknowledging it, never by rewriting what was written (`npm run module -- purchases trail
// repair`, repairTrail), and only the breaks he saw (`--expect`, as `purchases trail` showed them: a repair that finds
// others refuses and writes nothing, as an edit's --expect does): a line `acknowledged`, chained like any other, names every line whose chain broke since the
// last acknowledgment, and carries the SHA-256 of every line before it (`sealed`). From it on the chain is read as
// holding again, and every line before it that reads as JSON still counts (a `filled` one among a purchase's fills). An
// acknowledgment holds only while what is before it is as it sealed it: a line changed afterwards, before it (even one
// beside a line cut short, which carries no hash of its own) or after it, is a break, which needs a repair of its own.

import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Data, Schedule, Semaphore } from "effect";
import { Effect, isMissingFile, moduleFolder, takeLock } from "life-archive/sdk/server.ts";
import { PURCHASES } from "../wire.ts";

/** What the trail keeps of an event. */
export interface TrailEvent {
  readonly event:
    | "connected" // the archive connected to his Link wallet
    | "disconnected" // and the connection revoked
    | "proposed" // a purchase asked of Link, waiting for his approval on Link's own screen
    | "approved" // he approved it on Link
    | "ended" // Link ended it without a purchase: denied, expired or failed (`status`)
    | "filled" // its one-time card typed into the checkout
    | "cleared" // an approved order its gift card balance pays whole cleared to be placed, no card typed and Link's unused card closed (`status`)
    | "fill-refused" // a fill refused once some of the card reached the page's boxes (`why`), each cleared or said: one of a purchase's three tries
    | "placed" // the order filed as placed
    | "cancelled" // the request cancelled at Link
    | "refused" // a step refused before any of a card reached a page (`why`): his rules, Link's status, a card Link would not hand, or a fill refused before it typed
    | "acknowledged"; // the owner acknowledged the breaks of the chain since the last acknowledgment (`breaks`, `why`): `purchases trail repair`
  readonly purchase?: number;
  readonly shop?: string;
  /** The total, in the currency's minor unit, and its currency. */
  readonly amount?: number;
  readonly currency?: string;
  readonly status?: string;
  /** The page a card was typed on (origin and path). */
  readonly page?: string;
  readonly why?: string;
  /** An acknowledgment's: the lines (from 1) whose chain broke since the last acknowledgment. */
  readonly breaks?: readonly number[];
  /** An acknowledgment's: the SHA-256 of every line before it, as written, each ended by a newline. */
  readonly sealed?: string;
}

export interface TrailLine extends TrailEvent {
  readonly at: string;
  /** The SHA-256 of the line before, as written. */
  readonly prev: string;
}

/** The hash a trail's first line follows. */
const GENESIS = "0".repeat(64);
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
/** The seal of `raws`, the lines before an acknowledgment as written. */
const sealOf = (raws: readonly string[]) => hash(raws.map((raw) => `${raw}\n`).join(""));

export const trailFile = (folder: string) => join(moduleFolder(folder, PURCHASES), "trail.log");

/** What a trail says: its lines that read as JSON, and the lines (from 1) whose chain broke since its last acknowledgment that holds. */
export interface Trail {
  readonly lines: TrailLine[];
  /** Empty when the chain holds. */
  readonly breaks: readonly number[];
  /** Those of `breaks` that are no JSON: an append cut short, which carries no chain to show the line before it changed. */
  readonly cutShort: readonly number[];
}

/** Every break of `trail`, each with what broke it: what a repair would acknowledge. */
export const breaksSaid = ({ breaks, cutShort }: Pick<Trail, "breaks" | "cutShort">): string =>
  breaks.map((at) => `line ${at} (${cutShort.includes(at) ? "no JSON: an append cut short, or the line before it changed" : "it, or the line before it, was changed after it was written"})`).join(", ");

/** The trail in `text` (see the top): a line that is no JSON (an append cut short) is a break, and left out of the lines. */
function chainOf(text: string): Trail {
  let prev = GENESIS;
  let breaks: number[] = [];
  const noJson = new Set<number>();
  const raws = text.split("\n").filter(Boolean);
  const lines = raws.flatMap((raw, i) => {
    let line: TrailLine | null;
    try {
      const parsed: unknown = JSON.parse(raw);
      line = parsed !== null && typeof parsed === "object" ? (parsed as TrailLine) : null;
    } catch {
      line = null;
    }
    if (line === null) noJson.add(i + 1);
    if (line?.prev !== prev) breaks.push(i + 1);
    // An acknowledgment in the chain that names exactly the breaks since the last one, over the lines it sealed, repairs them.
    else if (line.event === "acknowledged" && breaks.length > 0 && JSON.stringify(line.breaks) === JSON.stringify(breaks) && line.sealed === sealOf(raws.slice(0, i))) breaks = [];
    prev = hash(raw);
    return line === null ? [] : [line];
  });
  return { lines, breaks, cutShort: breaks.filter((at) => noJson.has(at)) };
}

/** The trail's lines, and where its chain breaks (an edit, or an append cut short) since its last acknowledgment, if it does. */
export async function readTrail(folder: string): Promise<Trail> {
  try {
    return chainOf(await readFile(trailFile(folder), "utf8"));
  } catch (error) {
    if (isMissingFile(error)) return { lines: [], breaks: [], cutShort: [] };
    throw error;
  }
}

/** One writer of this process at a time, and across processes the lock file (takeLock's, which only keeps other processes out). */
const oneAtATime = Semaphore.makeUnsafe(1);

/** The lock beside the trail, waited for (a writer holds it for a read and an append), held for the scope. */
const holdTrail = (folder: string) =>
  takeLock(join(moduleFolder(folder, PURCHASES), "trail.lock")).pipe(
    Effect.flatMap((held) => (held === null ? Effect.fail("held" as const) : Effect.succeed(held))),
    Effect.retry({ schedule: Schedule.spaced(20), times: 500 }),
    Effect.orDie,
  );

/** The event `of` the trail as it is now appended to it, chained to its last line, at `now`, under the lock; none when `of` says null. */
const appendTrail = (folder: string, of: (text: string) => TrailEvent | null, now: number): Effect.Effect<TrailEvent | null> =>
  oneAtATime.withPermits(1)(
    Effect.scoped(
      Effect.andThen(
        holdTrail(folder),
        Effect.promise(async () => {
          const file = trailFile(folder);
          await mkdir(moduleFolder(folder, PURCHASES), { recursive: true });
          let text = "";
          try {
            text = await readFile(file, "utf8");
          } catch (error) {
            if (!isMissingFile(error)) throw error;
          }
          const event = of(text);
          if (event === null) return null;
          const raw = text.split("\n").filter(Boolean);
          const prev = raw.length === 0 ? GENESIS : hash(raw.at(-1)!);
          const start = text === "" || text.endsWith("\n") ? "" : "\n";
          await appendFile(file, `${start}${JSON.stringify({ at: new Date(now).toISOString(), ...event, prev })}\n`, { mode: 0o600 });
          return event;
        }),
      ),
    ),
  );

/** `event` appended to the trail, chained to the line before, at `now`. */
export const writeTrail = (folder: string, event: TrailEvent, now = Date.now()): Effect.Effect<void> => appendTrail(folder, () => event, now).pipe(Effect.asVoid);

/** The trail breaks at other lines than those he saw (`seen`): nothing was acknowledged. */
export class BreaksNotSeen extends Data.TaggedError("BreaksNotSeen")<{ readonly breaks: readonly number[]; readonly seen: readonly number[]; readonly message: string }> {}

const notSeen = (breaks: readonly number[], seen: readonly number[]): BreaksNotSeen =>
  new BreaksNotSeen({ breaks, seen, message: `the trail breaks at line${breaks.length > 1 ? "s" : ""} ${breaks.join(", ")} now, not ${seen.join(", ")} as he saw it, so nothing was acknowledged: \`npm run module -- purchases trail\` shows where it breaks now` });

/**
 * The breaks of the trail's chain since its last acknowledgment acknowledged, with the owner's `why` (see the top), when
 * they are exactly `seen`, the breaks he saw: the lines it names, or none when the chain holds and nothing was written.
 * Fails with BreaksNotSeen, writing nothing, when it breaks elsewhere.
 */
export const repairTrail = (folder: string, why: string, seen: readonly number[], now = Date.now()): Effect.Effect<readonly number[], BreaksNotSeen> => {
  let found: readonly number[] = [];
  const saw = JSON.stringify([...new Set(seen)].sort((a, b) => a - b));
  return appendTrail(folder, (text) => {
    found = chainOf(text).breaks;
    return found.length === 0 || JSON.stringify(found) !== saw ? null : { event: "acknowledged", breaks: found, why, sealed: sealOf(text.split("\n").filter(Boolean)) };
  }, now).pipe(
    Effect.flatMap((event) => (event !== null ? Effect.succeed(event.breaks ?? []) : found.length === 0 ? Effect.succeed([]) : Effect.fail(notSeen(found, seen)))),
  );
};
