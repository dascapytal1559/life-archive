// The names of the walks' stops (the captain's plan for his location, step 3, approved 13 December 2026): a stop told by
// where it was and not as a place with no name. A stop is named by the first of these that tells:
//
//   him     his word on that stop: a name, or that it was at no place with one (kept here, db.ts's `stop_word`)
//   (none)  Home or Work, when it was there (outings.ts)
//   before  his word on another stop within SAME_SPOT_M of it, when all he has said there agree, so he names a place once
//   places  the one place the open places list kept on this Mac has there (the places module's PlacesAround service,
//           ../services.ts), worked out as the walks are written and kept in `stop_place`, which what reads no service
//           (the table, its editor) reads
//
// The last two need a precise fix; with none the stop has no name until he says. A name is never a guess between two
// places: where the list has several, the stop stays unnamed and he is offered them (`choicesAt`). And a stop's name is
// the walk's alone: it never fills an entry's Where, which is empty until he says (12 December 2026).

import type { DatabaseSync } from "node:sqlite";
import { Effect, Option, transaction } from "life-archive/sdk/server.ts";
import { PlacesAround, type PlaceAround } from "../services.ts";
import { metresBetween, STOP_NAME_MAX, type StopNamedBy } from "../wire.ts";
import type { Span } from "./ground.ts";
import type { Spot, WalkStop } from "./outings.ts";

/** Two stops whose precise fixes are at most this far apart are at one place, in metres. */
const SAME_SPOT_M = 25;

/** A stop with its name, and what named it: null for Home, Work and no name. */
export interface NamedStop extends Span {
  spot: Spot | null;
  named: string | null;
  by: StopNamedBy | null;
}

/** His word on a stop, as kept. */
interface StopWord extends Span {
  name: string | null;
  lat: number | null;
  lng: number | null;
}

/** His words on stops, oldest first. */
const wordsOf = (db: DatabaseSync): StopWord[] => db.prepare("SELECT start_at AS \"from\", end_at AS \"to\", name, lat, lng FROM stop_word ORDER BY said_at, start_at").all() as unknown as StopWord[];

/** Whether a word on `one` is on `stop`: it covers at least half of it, as a late fix can move a stop's ends. */
const isOn = (one: Span, stop: Span): boolean => (Math.min(one.to, stop.to) - Math.max(one.from, stop.from)) * 2 >= stop.to - stop.from;

/** Reads what names a stop of a walk, from what is kept now. */
export function stopNamer(db: DatabaseSync): (stop: WalkStop) => NamedStop {
  const words = wordsOf(db);
  const listed = new Map((db.prepare("SELECT start_at AS \"from\", end_at AS \"to\", name FROM stop_place").all() as unknown as Array<Span & { name: string }>).map((one) => [`${one.from}-${one.to}`, one.name]));
  return ({ from, to, spot, named }) => {
    const on = words.findLast((word) => isOn(word, { from, to }));
    if (on) return { from, to, spot, named: on.name, by: "him" };
    if (named !== null || !spot?.precise) return { from, to, spot, named, by: null };
    const there = new Set(words.flatMap((word) => (word.lat !== null && word.lng !== null && metresBetween([word.lat, word.lng], spot.place) <= SAME_SPOT_M ? [word.name] : [])));
    if (there.size > 0) {
      const [name] = there.size === 1 ? there : [null];
      return { from, to, spot, named: name ?? null, by: there.size === 1 ? "before" : null };
    }
    const name = listed.get(`${from}-${to}`) ?? null;
    return { from, to, spot, named: name, by: name === null ? null : "places" };
  };
}

/** Keeps what the open places list names each of `stops`, in place of what it named any stop over the same time: whether that changed anything. */
export const keepListed = (db: DatabaseSync, stops: readonly NamedStop[]): Effect.Effect<boolean> =>
  Effect.gen(function* () {
    const places = yield* Effect.serviceOption(PlacesAround);
    const found: Array<{ stop: NamedStop; name: string | null }> = [];
    for (const stop of stops) {
      const name = Option.isSome(places) && stop.spot?.precise ? yield* places.value.named(...stop.spot.place) : null;
      found.push({ stop, name });
    }
    const overlapping = db.prepare("SELECT start_at AS \"from\", end_at AS \"to\", name FROM stop_place WHERE start_at < ? AND end_at > ?");
    const changed = found.filter(({ stop, name }) => {
      const kept = overlapping.all(stop.to, stop.from) as unknown as Array<Span & { name: string }>;
      return name === null ? kept.length > 0 : !(kept.length === 1 && kept[0]!.from === stop.from && kept[0]!.to === stop.to && kept[0]!.name === name);
    });
    transaction(db, () => {
      for (const { stop, name } of changed) {
        db.prepare("DELETE FROM stop_place WHERE start_at < ? AND end_at > ?").run(stop.to, stop.from);
        if (name !== null) db.prepare("INSERT INTO stop_place (start_at, end_at, name) VALUES (?, ?, ?)").run(stop.from, stop.to, name);
      }
    });
    return changed.length > 0;
  });

/** The places about `stop` to choose its name from; none where the phone kept no place for it, or with the places module off. */
export const choicesAt = (stop: NamedStop): Effect.Effect<readonly PlaceAround[]> =>
  Effect.gen(function* () {
    const places = yield* Effect.serviceOption(PlacesAround);
    return Option.isNone(places) || stop.spot === null ? [] : yield* places.value.around(...stop.spot.place);
  });

/** His word on a stop: its name, or null for no place with one. */
export interface Naming {
  name: string | null;
}

/** The name `given` is, its spaces put right; null for none, or one longer than a stop takes. */
export function stopNameOf(given: unknown): { name: string } | null {
  const name = typeof given === "string" ? given.trim().replace(/\s+/g, " ") : "";
  return name === "" || name.length > STOP_NAME_MAX ? null : { name };
}

/** Keeps `word` as his on `stop` at `now`, in place of any he said of it before, or takes it back (null): the word there was. */
export function sayStop(db: DatabaseSync, now: number, stop: NamedStop, word: Naming | null): Naming | null {
  return transaction(db, () => {
    const before = wordsOf(db).filter((one) => isOn(one, stop));
    for (const one of before) db.prepare("DELETE FROM stop_word WHERE start_at = ? AND end_at = ?").run(one.from, one.to);
    const [lat, lng] = stop.spot?.precise ? stop.spot.place : [null, null];
    if (word !== null) db.prepare("INSERT INTO stop_word (start_at, end_at, name, lat, lng, said_at) VALUES (?, ?, ?, ?, ?, ?)").run(stop.from, stop.to, word.name, lat, lng, now);
    const last = before.at(-1);
    return last ? { name: last.name } : null;
  });
}
