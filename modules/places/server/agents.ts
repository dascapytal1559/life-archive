// The places' tools at the archive's MCP door (module.ts's `agents`; the core's server/mcp/; docs/agents.md):
//
//   places_find   facts  what his words for a place find: his place book first, then the open places list kept on
//                        his Mac; exactly one, several to ask him between, or none
//   places_set    write  sets where an entry of the calendar happened (its Where): a place of his book, one of the open
//                        list, or a new one he names; who said so and his words
//   places_remove  write  takes an entry's Where off: the undo of a set made in error
//   places_list   facts  where the entries of a day, or one entry, happened
//   places_book   facts  his place book: every place, with how many entries were there
//
// Where is empty until he says: an agent sets one only when he names the place (he says it, or answers which of
// several), or when the entry's own record states it (a calendar event's location); never from where his phone or
// Timeline had him, and never a guess. A lookup only turns his words into a place; several of one name are asked
// about, never picked between.

import { addDays, calendarDayStart, Clock, defineTool, Effect, isDay, isoAt, Schema, ToolRefused, UnavailableError, type ModuleAgents, type ModuleLive, type ModuleStore } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import { PLACE_KINDS, type Candidate, type PlaceFacts, type WhereFacts } from "../wire.ts";
import { findPlaces } from "./find.ts";
import { OvertureCopy, overtureFile } from "./overture.ts";
import { PlaceBook } from "./store.ts";
import { MOST_ADDRESS, MOST_NAME, MOST_WORDS, Refused, Where, type PlaceChoice } from "./where.ts";

const Entry = Schema.Struct({
  module: Schema.String.check(Schema.isMinLength(1)),
  origin: Schema.String.check(Schema.isMinLength(1)),
  native_id: Schema.String.check(Schema.isMinLength(1)),
}).annotate({ description: "An entry of the calendar by its key, exactly as calendar_day gives it for the row (its `entry`: module, origin and native_id)." });

const NewPlace = Schema.Struct({
  name: Schema.String.annotate({ description: `The place's name exactly as he said it ("Lantern Noodle Bar", "Mum's place"); at most ${MOST_NAME} characters, with no comma (what he said after one is its area or address). Never a name read off Google.` }),
  area: Schema.optionalKey(Schema.NullOr(Schema.String).annotate({ description: "Its suburb or town, when he said it or the record states it." })),
  address: Schema.optionalKey(Schema.NullOr(Schema.String).annotate({ description: `Its street address, when he said it or the record states it; at most ${MOST_ADDRESS} characters. Never one read off Google.` })),
  pin: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        lat: Schema.Number,
        lon: Schema.Number,
        from: Schema.String.annotate({ description: "Where the pin came from, in words: his own words, or which record of his (\"his phone's visit 7:53–8:02 pm\"). Never Google's coordinates." }),
      }),
    ).annotate({ description: "Its pin, only from his own words or his own records (his phone's visit while he was there, when he named the place); left out, it has none, and it still opens in Google Maps by its name." }),
  ),
  kind: Schema.optionalKey(Schema.Literals(PLACE_KINDS).annotate({ description: "What it is: venue (the default), his_home, someones_home (someone else's home: its pin and address are personal) or other." })),
});

const Place = Schema.Struct({
  book: Schema.optionalKey(Schema.Number.annotate({ description: "A place of his book, by its number (places_find's or places_book's `place`)." })),
  overture: Schema.optionalKey(Schema.String.annotate({ description: "A place of the open places list kept on his Mac, by its id as places_find answered it (`overture`): copied into his book as it is first used." })),
  new: Schema.optionalKey(NewPlace),
}).annotate({ description: "The place, one of three: `book` (his own), `overture` (the open list's, once places_find named exactly one, or he chose it), or `new` (one he names that neither knows)." });

/** A place of his book as the tools answer it. */
const toldPlace = (place: PlaceFacts) => ({
  place: place.id,
  name: place.name,
  area: place.area,
  address: place.address,
  pin: place.pin === null ? null : { lat: place.pin[0], lon: place.pin[1], from: place.pinFrom },
  kind: place.kind,
  google_place_id: place.googlePlaceId,
  maps: place.maps,
});

const toldWhere = (where: WhereFacts) => ({
  entry: { module: where.entry.module, origin: where.entry.origin, native_id: where.entry.nativeId },
  ...toldPlace(where.place),
  said_by: where.saidBy,
  words: where.words,
  set_at: isoAt(where.setAt),
  set_by: where.setBy,
});

const toldCandidate = (candidate: Candidate) =>
  candidate.from === "book"
    ? { from: "his place book", ...toldPlace(candidate.place) }
    : {
        from: "the open places list",
        overture: candidate.overture.id,
        name: candidate.overture.name,
        category: candidate.overture.category,
        locality: candidate.overture.locality,
        address: candidate.overture.address,
        postcode: candidate.overture.postcode,
        pin: { lat: candidate.overture.pin[0], lon: candidate.overture.pin[1] },
        ...(candidate.overture.closed ? { closed: true } : {}),
      };

const keyOf = (entry: { module: string; origin: string; native_id: string }): EntryKey => ({ module: entry.module, origin: entry.origin, nativeId: entry.native_id });

/** The place asked for, one of the three. */
function choiceOf(place: typeof Place.Type): PlaceChoice | Refused {
  const given = [place.book, place.overture, place.new].filter((one) => one !== undefined).length;
  if (given !== 1) return new Refused("give the place one way: book, overture or new");
  if (place.book !== undefined) return { book: place.book };
  if (place.overture !== undefined) return { overture: place.overture };
  const made = place.new!;
  return { name: made.name, area: made.area ?? null, address: made.address ?? null, pin: made.pin ?? null, ...(made.kind === undefined ? {} : { kind: made.kind }) };
}

/** The tools, over the module's database, the open list in its folder and the calendar the core lends it. */
export function placesAgents({ db, folder, calendar }: ModuleStore & ModuleLive): ModuleAgents {
  const where = new Where(new PlaceBook(db), new OvertureCopy(overtureFile(folder)), calendar);
  const reading = <T>(work: () => T): Effect.Effect<T, UnavailableError> => Effect.try({ try: work, catch: (error) => new UnavailableError(`the archive is not available: ${(error as Error).message}`) });
  return {
    about:
      "Where each thing on his calendar happened (its Where), from one place book of his: each place's name, suburb, pin and a link that opens it in Google Maps. Empty until he says: set a place only when he names it (he tells you, or picks one of several you asked about) or when the entry's own record states it (a calendar event's location), never from where his phone or Timeline had him, and never a guess. Look his words up with places_find, then places_set the entry (calendar_day gives each row's `entry`); several places of one name are his to choose between.",
    tools: [
      defineTool({
        name: "places_find",
        title: "Find a place by his words",
        description:
          "What his words for a place find, his place book first, then the open places list kept on his Mac (Overture's, nothing asked of anyone): `one`, exactly one place named so; `several`, more than one of that name, which you never pick between: ask him which (their suburbs and addresses tell them apart), or try his words with where it is after a comma (\"Lantern Noodle Bar, Sample Street\", \"Lantern Noodle Bar, Sampletown\"); `none`, none named so. `like` lists places whose names hold his words, to ask him about: never set one of them unless he says it is the one. Then places_set with the place as answered (`place` for his book's, `overture` for the list's), or as `new` when he names one neither knows. `overture` says what list is kept (null: none yet, `npm run module -- places overture` downloads it).",
        access: "facts",
        input: { words: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "The place as he named it, optionally followed by where it is after a comma (its street or suburb)." }) },
        run: ({ words }) =>
          Effect.gen(function* () {
            const found = yield* reading(() => findPlaces(where.book, where.overture, words));
            return {
              outcome: found.outcome,
              named: found.named.map(toldCandidate),
              like: found.like.map(toldCandidate),
              overture: found.overture,
              next:
                found.outcome === "one"
                  ? "places_set with this place, if it is the one he meant."
                  : found.outcome === "several"
                    ? "Ask him which one (by suburb or address), then places_set it; never pick one yourself."
                    : "Nothing is named so: ask him, or places_set a `new` place under the name he said.",
            };
          }),
      }),
      defineTool({
        name: "places_set",
        title: "Set where an entry happened",
        description:
          `Sets where one entry of his calendar happened (its Where), replacing any it had: a meal, a coffee, a hangout, a plan, a logbook entry, a workout (\`entry\`, as calendar_day gives it; never a day's summary). Only on his word (\`said_by\`: him, he named the place) or the entry's own record (\`said_by\`: record, a calendar event's location stating it): never from where he was, and never a guess. The place is one of his book (\`book\`), one of the open list (\`overture\`, as places_find answered it: copied into his book), or a \`new\` one he names that neither knows, with its pin only from his own words or records (it opens in Google Maps by its name without one). \`words\` keeps his words for it verbatim ("we ate at Lantern Noodle Bar"; at most ${MOST_WORDS} characters). \`google\` is Google's id for the place (from his Timeline's visit) or a Google Maps address he gave that holds one: kept so the place opens exactly in Google Maps. Nothing else of Google's is ever kept: no name, address or coordinates read off Google. He sees it in the entry's drawer; calendar_day says it as the row's \`where\`. The undo is places_remove.`,
        access: "write",
        input: {
          entry: Entry,
          place: Place,
          said_by: Schema.Literals(["him", "record"]).annotate({ description: "him: he named the place (to you, or by choosing it); record: the entry's own record states it (a calendar event's location)." }),
          words: Schema.optionalKey(Schema.String.annotate({ description: "His words for where it was, or the record's, verbatim." })),
          google: Schema.optionalKey(Schema.String.annotate({ description: "Google's id for this place (\"ChIJ…\", from his Timeline) or a Google Maps address holding one. Left out, the place keeps any it has." })),
        },
        scope: ({ entry, place }) => ({ op: "places_set", module: entry.module, place: place.book !== undefined ? "book" : place.overture !== undefined ? "overture" : "new" }),
        run: (input, call) =>
          Effect.gen(function* () {
            const choice = choiceOf(input.place);
            if (choice instanceof Refused) return yield* new ToolRefused({ message: `nothing set: ${choice.message}` });
            const now = yield* Clock.currentTimeMillis;
            const set = yield* reading(() => where.set(keyOf(input.entry), { pick: choice, saidBy: input.said_by, words: input.words ?? null, google: input.google ?? null }, call.agent, now));
            if (set instanceof Refused) return yield* new ToolRefused({ message: `nothing set: ${set.message}` });
            return { set: toldWhere(set), undo: `places_remove with entry ${JSON.stringify(input.entry)}`, next: "He sees it in the entry's drawer, with its Open in Google Maps link." };
          }),
      }),
      defineTool({
        name: "places_remove",
        title: "Take an entry's Where off",
        description: "Takes where one entry happened off (`entry`, as calendar_day gives it), on his word: the undo of a places_set made in error. Its place stays in his book. Answers what it was (null when it had none).",
        access: "write",
        input: { entry: Entry },
        scope: ({ entry }) => ({ op: "places_remove", module: entry.module }),
        run: ({ entry }) =>
          Effect.gen(function* () {
            const was = yield* reading(() => where.clear(keyOf(entry)));
            return { cleared: was === null ? null : toldWhere(was) };
          }),
      }),
      defineTool({
        name: "places_list",
        title: "Where a day's entries happened",
        description: "Where the entries of a day happened (`day`: each entry on it that has a Where), or one entry (`entry`, as calendar_day gives it), one of the two: each entry's key, its place (name, area, address, pin, kind, Google's id when known, its Google Maps link), who said so (him or the record), his words, and when and by whom it was set.",
        access: "facts",
        input: {
          day: Schema.optionalKey(Schema.String.annotate({ description: "A day, YYYY-MM-DD (06:00 to 06:00). Give this or entry." })),
          entry: Schema.optionalKey(Entry),
        },
        run: (input) =>
          Effect.gen(function* () {
            if ((input.day === undefined) === (input.entry === undefined)) return yield* new ToolRefused({ message: "give a day or an entry, one of the two" });
            if (input.entry !== undefined) {
              const one = yield* reading(() => where.book.whereOf(keyOf(input.entry!)));
              return { places: one === null ? [] : [toldWhere(one)] };
            }
            const day = input.day!;
            if (!isDay(day)) return yield* new ToolRefused({ message: `day is a date, YYYY-MM-DD, not ${JSON.stringify(day)}` });
            const rows = yield* reading(() => calendar.rowsBetween(calendarDayStart(day), calendarDayStart(addDays(day, 1))));
            const found = yield* reading(() => where.book.whereAt(rows.map((row) => ({ module: row.module, origin: row.origin, nativeId: row.nativeId }))));
            return { places: found.map(toldWhere) };
          }),
      }),
      defineTool({
        name: "places_book",
        title: "His place book",
        description: "Every place of his place book, by name: its number, name, area, address, pin and where it came from, kind, Google's id when known, its Google Maps link, and how many entries happened there.",
        access: "facts",
        input: {},
        run: () =>
          Effect.gen(function* () {
            const places = yield* reading(() => where.book.places().map((place) => ({ ...toldPlace(place), entries: where.book.entriesAt(place.id).length })));
            return { places };
          }),
      }),
    ],
  };
}
