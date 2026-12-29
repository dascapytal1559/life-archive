// What his words for a place find: they only ever turn a name he gave into a place, never guess one. His place book
// is asked first (his own names: "Home", the noodle bar he goes to), then the open places list kept on his Mac
// (overture.ts). A place is found when exactly one is named so; several named so are told back for him to say which,
// never picked between (there are nine places within 60 metres of one restaurant); none is none. Words after a comma
// say where it is ("Lantern Noodle Bar, Sample Street", "Lantern Noodle Bar, Sampletown"), and only places whose suburb, street address or
// postcode hold them are named then. Places whose names merely hold his words are listed apart (`like`), to ask him
// about, and never set by themselves.

import type { Candidate, FindAnswer, OverturePlace, PlaceFacts } from "../wire.ts";
import { holds, wordsOf } from "./names.ts";
import type { OvertureCopy } from "./overture.ts";
import type { PlaceBook } from "./store.ts";

/** The most places listed as like his words. */
export const MOST_LIKE = 10;

const bookCandidate = (place: PlaceFacts): Candidate => ({ from: "book", place });
const overtureCandidate = (overture: OverturePlace): Candidate => ({ from: "overture", overture });

/** Whether a candidate's suburb, address or postcode holds every part of `near`. */
function isNear(candidate: Candidate, near: readonly string[]): boolean {
  const where = candidate.from === "book" ? [candidate.place.area, candidate.place.address] : [candidate.overture.locality, candidate.overture.address, candidate.overture.postcode];
  return near.every((part) => where.some((text) => holds(text, part)));
}

/** What `words` find in the book `book` and the list `overture`. */
export function findPlaces(book: PlaceBook, overture: OvertureCopy, words: string): FindAnswer {
  const about = overture.about();
  const answer = (outcome: FindAnswer["outcome"], named: Candidate[], like: Candidate[]): FindAnswer => ({
    outcome,
    named,
    like: like.slice(0, MOST_LIKE),
    overture: about === null ? null : { release: about.release, places: about.places },
  });
  const { name, near } = wordsOf(words);
  if (name === "") return answer("none", [], []);
  const mine = book.matching(name);
  // A place of the list already in his book is his book's.
  const inBook = new Set(book.places().flatMap((place) => (place.overtureId === null ? [] : [place.overtureId])));
  const fromList = (places: readonly OverturePlace[]) => places.filter((place) => !inBook.has(place.id)).map(overtureCandidate);
  const ownNamed = mine.named.map(bookCandidate);
  const listNamed = fromList(overture.named(name));
  const holding = [...mine.holding.map(bookCandidate), ...fromList(overture.holding(name, MOST_LIKE + listNamed.length))].filter(
    (candidate) => candidate.from === "book" || !listNamed.some((named) => named.from === "overture" && named.overture.id === candidate.overture.id),
  );
  // His own book first: a name he has used is his, whatever else the list calls so.
  // Places named so but not where his words say are passed over, and listed as like them.
  const elsewhere: Candidate[] = [];
  for (const named of [ownNamed, listNamed]) {
    const here = near.length === 0 ? named : named.filter((candidate) => isNear(candidate, near));
    elsewhere.push(...named.filter((candidate) => !here.includes(candidate)));
    if (here.length > 0) return answer(here.length === 1 ? "one" : "several", here, [...elsewhere, ...holding]);
  }
  return answer("none", [], [...elsewhere, ...(near.length === 0 ? holding : holding.filter((candidate) => isNear(candidate, near)))]);
}
