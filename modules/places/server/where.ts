// Setting where an entry happened, the one path the page and the agents both take: the entry must be on the calendar
// as an entry (not a day's summary); the place is one of his book, one of the open places list (copied into his book as
// it is first used, so the book holds every place he has been to for good), or a new one he names that neither knows,
// its pin only from his own words or records. Each set or clear is copied into the calendar (sdk/server.ts's
// ModuleCalendar setWhere), with every entry at the place when a set gave it Google's id, and the whole of it again as
// the server starts (`copyAll`), so the calendar's copy is always what the book says.

import { calendarPlace } from "life-archive/sdk/calendar.ts";
import type { ModuleCalendar } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import type { PlaceKind, SaidBy, WhereFacts } from "../wire.ts";
import { googlePlaceIdOf } from "./google.ts";
import type { OvertureCopy } from "./overture.ts";
import { copyOf, type PlaceBook } from "./store.ts";

/** The most characters of his words kept for a place, of a place's name and area, and of a street address. */
export const MOST_WORDS = 2000;
export const MOST_NAME = 200;
export const MOST_ADDRESS = 500;

/** Which place an entry happened at: one of his book, one of the open list, or a new one he names. */
export type PlaceChoice =
  | { readonly book: number }
  | { readonly overture: string }
  | {
      readonly name: string;
      readonly area?: string | null;
      readonly address?: string | null;
      /** Its pin, from his own words or records only, and where it came from in words. */
      readonly pin?: { readonly lat: number; readonly lon: number; readonly from: string } | null;
      readonly kind?: PlaceKind;
    };

/** A set as it is asked for: the place, who said so and their words, and Google's id for the place (or a Google Maps link holding it) when known. */
export interface SetAsk {
  pick: PlaceChoice;
  saidBy: SaidBy;
  words?: string | null;
  google?: string | null;
}

/** Why a set or clear was refused, said to whoever asked. */
export class Refused {
  readonly message: string;
  constructor(message: string) {
    this.message = message;
  }
}

/** Text given for a place, trimmed, null when empty; a refusal when it is longer than `most` or holds a control character. */
function textOf(what: string, given: string | null | undefined, most: number): string | null | Refused {
  const text = given?.trim() ?? "";
  if (text === "") return null;
  if (text.length > most) return new Refused(`${what} is longer than ${most} characters`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(text)) return new Refused(`${what} holds a control character`);
  return text;
}

/** The setting of where entries happened, over his book, the open list and the calendar. */
export class Where {
  readonly book: PlaceBook;
  readonly overture: OvertureCopy;
  private readonly calendar: Pick<ModuleCalendar, "rowsAt" | "setWhere" | "replaceWhere">;

  constructor(book: PlaceBook, overture: OvertureCopy, calendar: Pick<ModuleCalendar, "rowsAt" | "setWhere" | "replaceWhere">) {
    this.book = book;
    this.overture = overture;
    this.calendar = calendar;
  }

  /** The calendar day of the entry `key`, or why it takes no place. */
  private dayOf(key: EntryKey): string | Refused {
    const row = this.calendar.rowsAt([key])[0];
    if (!row) return new Refused("the calendar holds no entry under that key; take it as calendar_day gives it for the row (its `entry`)");
    if (row.shape !== "moment") return new Refused("that is a day's summary, not an entry: only an entry happened somewhere");
    return calendarPlace(row).day;
  }

  /** The book's number of the place `pick` names, added to the book when it is new to it, as `by` at `at`; or why not. */
  private placeOf(pick: PlaceChoice, google: string | null, by: string, at: number): number | Refused {
    // Google's id names one place of his book: refused before anything is added when it names another.
    const holder = google === null ? null : this.book.byGoogle(google);
    const picked = "book" in pick ? pick.book : "overture" in pick ? (this.book.byOverture(pick.overture)?.id ?? null) : null;
    if (holder && holder.id !== picked) return new Refused(`Google's id ${google} is already his place ${holder.id}, ${JSON.stringify(holder.name)}: set that place`);
    let id: number;
    if ("book" in pick) {
      const place = this.book.place(pick.book);
      if (!place) return new Refused(`his place book has no place numbered ${pick.book}`);
      id = place.id;
    } else if ("overture" in pick) {
      const known = this.book.byOverture(pick.overture);
      if (known) id = known.id;
      else {
        const listed = this.overture.byId(pick.overture);
        if (!listed) return new Refused(`the open places list kept on this Mac has no place ${JSON.stringify(pick.overture)}; take it as places_find answered it`);
        const release = this.overture.about()?.release ?? "unknown";
        id = this.book.add(
          { name: listed.name, area: listed.locality, address: listed.address, pin: listed.pin, pinFrom: `Overture's open places list, release ${release}`, kind: "venue", googlePlaceId: null, overtureId: listed.id },
          by,
          at,
        );
      }
    } else {
      const name = textOf("the place's name", pick.name, MOST_NAME);
      if (name === null) return new Refused("a new place needs its name, as he said it");
      if (typeof name === "string" && name.includes(",")) return new Refused("a new place's name holds no comma, as his words after one say where a place is: give that as its area or address");
      const area = textOf("the place's area", pick.area, MOST_NAME);
      const address = textOf("the place's address", pick.address, MOST_ADDRESS);
      const pinFrom = pick.pin ? textOf("where the pin came from", pick.pin.from, MOST_ADDRESS) : null;
      for (const text of [name, area, address, pinFrom]) if (text instanceof Refused) return text;
      if (pick.pin) {
        const { lat, lon } = pick.pin;
        if (!(Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return new Refused("a pin is a latitude (-90 to 90) and a longitude (-180 to 180)");
        if (pinFrom === null) return new Refused("a pin says where it came from (his words, or which record of his)");
      }
      id = this.book.add(
        { name: name as string, area: area as string | null, address: address as string | null, pin: pick.pin ? [pick.pin.lat, pick.pin.lon] : null, pinFrom: pinFrom as string | null, kind: pick.kind ?? "venue", googlePlaceId: null, overtureId: null },
        by,
        at,
      );
    }
    if (google !== null) this.book.linkGoogle(id, google);
    return id;
  }

  /** Sets where the entry `key` happened, as `by` at `at`, and copies it into the calendar: what it is now, or why not. */
  set(key: EntryKey, ask: SetAsk, by: string, at: number): WhereFacts | Refused {
    const day = this.dayOf(key);
    if (day instanceof Refused) return day;
    const words = textOf("his words", ask.words, MOST_WORDS);
    if (words instanceof Refused) return words;
    const google = ask.google === undefined || ask.google === null || ask.google.trim() === "" ? null : googlePlaceIdOf(ask.google);
    if (google === undefined) return new Refused("that is neither Google's id for a place nor a Google Maps address holding one: leave it out, and the place opens in Google Maps by its name");
    const where = this.book.within(() => {
      const placeId = this.placeOf(ask.pick, google, by, at);
      return placeId instanceof Refused ? placeId : this.book.set(key, day, placeId, { saidBy: ask.saidBy, words }, by, at);
    });
    if (where instanceof Refused) return where;
    const changed = google === null ? [where] : this.book.entriesAt(where.place.id);
    this.calendar.setWhere(changed.map((one) => ({ key: one.entry, where: copyOf(one.place) })));
    return where;
  }

  /** Takes where the entry `key` happened off, and out of the calendar: what it was, or null when nobody had said. */
  clear(key: EntryKey): WhereFacts | null {
    const was = this.book.clear(key);
    if (was) this.calendar.setWhere([{ key, where: null }]);
    return was;
  }

  /** Copies every entry's place into the calendar, whole: as the server starts, so the copy is what the book says. */
  copyAll(): number {
    const every = this.book.everyWhere();
    this.calendar.replaceWhere(every.map((where) => ({ key: where.entry, where: copyOf(where.place) })));
    return every.length;
  }
}
