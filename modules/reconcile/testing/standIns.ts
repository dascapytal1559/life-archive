// Stand-ins for what a day reconcile reads and writes, for its tests alone: the photos module's PhotoPictures over
// made-up photos (each picture its id's bytes, nobody's photograph), the journal's, the logbook's, the exercise
// module's and the plans module's services, the calendar, and the archive's AI. Made-up names and days only.

import { DatabaseSync } from "node:sqlite";
import { Effect, Layer, Stream } from "effect";
import { calendarDateOf, calendarDayAt, placeEntry, wallClock, type CalendarRow } from "life-archive/sdk/server.ts";
import type { EntryKey } from "life-archive/sdk/wire.ts";
import type { DayAi } from "../server/ai.ts";
import { RECONCILE_DATABASE } from "../server/db.ts";
import type { HeldAnswer, HeldInput } from "../server/heldQuestion.ts";
import type { LookMeal, PhotoLook } from "../server/look.ts";
import type { ReadMeal, ReadWalk, WordsInput } from "../server/read.ts";
import { ReconcileStore } from "../server/store.ts";
import {
  DayPlans, ExerciseSessions, JournalDays, LogbookEntries, PhotoPictures, WalksAndRides,
  type CheckedPlan, type DayPhoto, type ExerciseSession, type JournalPlanWord, type JournalReading, type JournalSourceFacts, type LoggedCorrection, type LoggedEntry, type NewLoggedEntry, type Picture, type PlanPart, type ToldWalk, type UnplacedPlan, type VenueWords,
} from "../services.ts";

/** A reconcile store over a database of its own, in memory. */
export function storeOf(): ReconcileStore {
  const db = new DatabaseSync(":memory:");
  for (const step of RECONCILE_DATABASE.migrations) db.exec(step);
  return new ReconcileStore(db);
}

/** A made-up photo: its id, when it was taken, whether it is his own photograph, and where. */
export interface MadeUpPhoto {
  readonly id: string;
  readonly taken: number;
  readonly own?: boolean;
  readonly lat?: number;
  readonly lng?: number;
}

/** The photos module's PhotoPictures over `photos`: null while `loaded` says not, and no library loadable on this machine while `canLoad` says not; each read of a picture kept in `reads`; the library its ids (`library`, every photo's unless said). */
export function standInPhotos(photos: readonly MadeUpPhoto[], { loaded = true, canLoad = true, library = null as readonly string[] | null } = {}) {
  const reads: Array<{ reader: string; ids: readonly string[] }> = [];
  const shown = (photo: MadeUpPhoto): DayPhoto => ({
    id: photo.id, taken: photo.taken, zone: null, lat: photo.lat ?? null, lng: photo.lng ?? null, place: null, kind: "photo",
    own: photo.own ?? true, savedBy: null, thumb: `/made-up/thumb/${photo.id}`,
  });
  const state = { loaded, canLoad, library: library ?? photos.map((photo) => photo.id), held: true };
  const service: PhotoPictures["Service"] = {
    canLoad: Effect.sync(() => state.canLoad),
    between: (from, to) => Effect.sync(() => (state.loaded ? photos.filter((photo) => photo.taken >= from && photo.taken < to).sort((a, b) => a.taken - b.taken).map(shown) : null)),
    pictures: (ids, reader) =>
      Effect.sync(() => {
        reads.push({ reader, ids: [...ids] });
        return new Map(ids.filter((id) => photos.some((photo) => photo.id === id)).map((id): [string, Picture] => [id, { data: Buffer.from(id), type: "image/jpeg" }]));
      }),
    missing: (ids) => Effect.sync(() => (state.held ? { held: state.library.length, missing: ids.filter((id) => !state.library.includes(id)) } : null)),
    changes: Stream.empty,
  };
  return { layer: Layer.succeed(PhotoPictures, service), service, reads, state };
}

/** What an edit of an entry changed, as the logbook's guard tells them apart: its words (label, note) or its time. */
type EditOf = "words" | "time";

/**
 * The logbook: its entries, what was added, corrected and erased, each by the logbook's guard over its record of edits
 * (`edits`, which `edit` adds to as another hand would): words only while nobody but the asker changed the entry since
 * the asker last wrote them, a time only while he (`owner`, by hand) has not since the asker last wrote it, never one he
 * logged himself by hand (`logged`) that the asker has not written since, an erasure only of one the asker logged and
 * nobody else edited; each answered too with nothing written (wouldCorrect, wouldErase). An entry kept off the calendar
 * (`keepOff`, as one made a medical report is) is in no day's read and answered "kept", till it is put back.
 */
export function standInLogbook(entries: LoggedEntry[], now = () => Date.now()) {
  const added: Array<{ entry: NewLoggedEntry; by: string; why: string }> = [];
  const wroteBy = new Map<string, string>();
  const edits: Array<{ nativeId: string; by: string; of: readonly EditOf[] }> = [];
  const erased: string[] = [];
  const corrected: Array<{ nativeId: string; change: LoggedCorrection }> = [];
  const off = new Map<string, LoggedEntry>();
  const untouched = (nativeId: string, by: string, of: EditOf, against: "others" | "owner") => {
    const its = edits.filter((one) => one.nativeId === nativeId);
    const own = its.findLastIndex((one) => one.by === by && one.of.includes(of));
    if (own === -1 && wroteBy.get(nativeId) === "owner" && by !== "owner") return false;
    return !its.slice(own + 1).some((one) => one.by !== by && (against === "others" || one.by === "owner"));
  };
  const erasing = (key: EntryKey, by: string) => {
    if (off.has(key.nativeId)) return "kept" as const;
    if (!entries.some((one) => one.key.nativeId === key.nativeId)) return "gone" as const;
    return wroteBy.get(key.nativeId) !== by || edits.some((one) => one.nativeId === key.nativeId && one.by !== by) ? ("kept" as const) : ("erased" as const);
  };
  const correcting = (key: EntryKey, change: LoggedCorrection, by: string) => {
    if (off.has(key.nativeId)) return "kept" as const;
    if (!entries.some((one) => one.key.nativeId === key.nativeId)) return "gone" as const;
    if ((change.what !== undefined || change.note !== undefined) && !untouched(key.nativeId, by, "words", "others")) return "kept" as const;
    if (change.at !== undefined && !untouched(key.nativeId, by, "time", "owner")) return "kept" as const;
    return "corrected" as const;
  };
  const service: LogbookEntries["Service"] = {
    onDays: (days) => Effect.sync(() => entries.filter((one) => days.includes(one.day))),
    add: (entry, asked) =>
      Effect.sync(() => {
        // Placed by the archive's one rule, as the logbook's own entries are.
        const placed = placeEntry({ day: entry.day, time: entry.time, untimed: entry.time === null && entry.told?.isTime !== true, ...(entry.told === undefined ? {} : { told: entry.told.at }), ...(entry.timeSource === undefined ? {} : { timeSource: entry.timeSource }) }, now());
        // Told of as the logbook tells of its entries: its day the archive's, and the instant its date and time make.
        const made: LoggedEntry = {
          key: { module: "logbook", origin: "logbook", nativeId: `entry/${100 + added.length}` },
          kind: entry.kind, what: entry.what, day: calendarDayAt(placed.day, placed.time), time: placed.time, at: placed.time === null ? null : wallClock(placed.day, placed.time), timeBasis: placed.basis, toldAt: placed.toldAt, note: entry.note,
        };
        added.push({ entry, by: asked.by, why: asked.why });
        wroteBy.set(made.key.nativeId, asked.by);
        entries.push(made);
        return made;
      }),
    eraseUnchanged: (key, by) =>
      Effect.sync(() => {
        const answer = erasing(key, by);
        if (answer !== "erased") return answer;
        entries.splice(entries.findIndex((one) => one.key.nativeId === key.nativeId), 1);
        erased.push(key.nativeId);
        return answer;
      }),
    wouldErase: (key, by) => Effect.sync(() => erasing(key, by)),
    correctUnchanged: (key, change, by) =>
      Effect.sync(() => {
        const answer = correcting(key, change, by.by);
        if (answer !== "corrected") return answer;
        const at = entries.findIndex((one) => one.key.nativeId === key.nativeId);
        const was = entries[at]!;
        entries[at] = {
          ...was,
          ...(change.what === undefined ? {} : { what: change.what }),
          ...(change.note === undefined ? {} : { note: change.note }),
          ...(change.at === undefined ? {} : { day: change.at.day, time: change.at.time, at: wallClock(calendarDateOf(change.at.day, change.at.time), change.at.time), timeBasis: "data_recorded" as const }),
        };
        edits.push({ nativeId: key.nativeId, by: by.by, of: [...(change.what !== undefined || change.note !== undefined ? ["words" as const] : []), ...(change.at === undefined ? [] : ["time" as const])] });
        corrected.push({ nativeId: key.nativeId, change });
        return answer;
      }),
    wouldCorrect: (key, change, by) => Effect.sync(() => correcting(key, change, by)),
  };
  /** Entry `nativeId` edited by `by` (an agent's name, or `owner` for his own by hand), its words or its time. */
  const edit = (nativeId: string, by: string, ...of: EditOf[]) => void edits.push({ nativeId, by, of });
  /** Entry `nativeId` logged by `by` (`owner` for one he logged himself by hand). */
  const logged = (nativeId: string, by: string) => void wroteBy.set(nativeId, by);
  /** Entry `nativeId` taken off the calendar with all it says kept; answers what puts it back. */
  const keepOff = (nativeId: string) => {
    const [entry] = entries.splice(entries.findIndex((one) => one.key.nativeId === nativeId), 1);
    off.set(nativeId, entry!);
    return () => {
      off.delete(nativeId);
      entries.push(entry!);
    };
  };
  return { layer: Layer.succeed(LogbookEntries, service), service, added, edits, edit, logged, keepOff, erased, corrected, entries };
}

/** His journals, by day, each written at `writtenAt`'s time for it (1 unless said), made from `sources`' sources of it (none unless said). */
export const standInJournal = (days: Record<string, string>, writtenAt: Record<string, number> = {}, sources: Record<string, readonly JournalSourceFacts[]> = {}) =>
  Layer.succeed(JournalDays, {
    text: (day) => Effect.succeed(days[day] ?? null),
    writtenAt: (day) => Effect.succeed(days[day] === undefined ? null : (writtenAt[day] ?? 1)),
    sources: (day) => Effect.succeed(sources[day] ?? []),
    changes: Stream.empty,
  });

/** The exercise module's sessions. */
export function standInWorkouts(sessions: ExerciseSession[]) {
  const service: ExerciseSessions["Service"] = {
    between: (from, to) => Effect.succeed(sessions.filter((one) => one.start < to && one.end > from)),
    copiesOf: (key) => Effect.succeed(sessions.find((one) => one.copies.some((copy) => copy.nativeId === key.nativeId))?.copies ?? []),
  };
  return { layer: Layer.succeed(ExerciseSessions, service), service };
}

/**
 * The plans module's checked plans, his journal's words on them taken as his word, and the agent's words kept; `unplaced`
 * its plans with no place known, each answered once (`named` keeps the words named for each, and a plan named any is
 * placed there, at those words).
 */
export function standInPlans(plans: CheckedPlan[], unplaced: UnplacedPlan[] = []) {
  const journalWords: JournalPlanWord[][] = [];
  const agentWords: Array<{ planId: number; went: "yes" | "no"; words: string }> = [];
  const named: VenueWords[] = [];
  const kept: Array<{ from: number; to: number }> = [];
  /** The plans' parts as last kept: each plan's, by its id. */
  const parts = new Map<number, PlanPart>();
  const between = (from: number, to: number) => plans.filter((plan) => plan.start < to && (plan.lastsDays ? plan.end > from : plan.start >= from));
  /** A plan once `read`, a reading of his journals, is kept. */
  const worded = (plan: CheckedPlan, { planIds, journalDays, words, holds }: JournalReading): CheckedPlan => {
    if (!planIds.includes(plan.id)) return plan;
    const word = words.find((one) => one.planId === plan.id);
    if (word !== undefined) return { ...plan, word: { went: word.went ?? "yes", start: word.start, end: word.end, words: word.words, source: "journal", journalDay: word.journalDay, keptBy: "reconcile", saidAt: word.saidAt } };
    const was = plan.word;
    return was?.source === "journal" && journalDays.includes(was.journalDay!) && !holds(was.journalDay!, was.words) ? { ...plan, word: null } : plan;
  };
  const service: DayPlans["Service"] = {
    checked: (from, to, would) => Effect.sync(() => between(from, to).map((plan) => (would ? worded(plan, would.read) : plan))),
    keepChecked: (from, to) => Effect.sync(() => (kept.push({ from, to }), between(from, to))),
    unplaced: (from, to) => Effect.sync(() => unplaced.filter((plan) => plan.start >= from && plan.start < to && !named.some((one) => one.planId === plan.id))),
    lookUp: (found) =>
      Effect.sync(() => {
        named.push(...found);
        return { placed: found.filter((one) => one.venue !== "").map((one) => ({ planId: one.planId, label: one.venue, how: "made up" })), unreached: 0 };
      }),
    journalWords: (read) =>
      Effect.sync(() => {
        journalWords.push([...read.words]);
        for (const [at, plan] of plans.entries()) plans[at] = worded(plan, read);
      }),
    agentWord: (word) =>
      Effect.sync(() => {
        agentWords.push({ planId: word.planId, went: word.went, words: word.words });
        const at = plans.findIndex((plan) => plan.id === word.planId);
        if (at >= 0) plans[at] = { ...plans[at]!, word: { went: word.went, start: null, end: null, words: word.words, source: "agent", journalDay: null, keptBy: "made-up-agent", saidAt: word.saidAt } };
      }),
    keepParts: (ids, made) =>
      Effect.sync(() => {
        for (const id of ids) parts.delete(id);
        for (const part of made) parts.set(part.planId, part);
      }),
    unbacked: () => Effect.succeed([]),
    located: Stream.empty,
  };
  return { layer: Layer.succeed(DayPlans, service), service, journalWords, agentWords, named, kept, plans, parts };
}

/** A made-up plan of `day`, checked by `rule`, at a place when `place` says: planned for `start` to `end`, and run then (as his phone has it, when likely). */
export const planOf = (id: number, day: string, start: string, end: string, rule: CheckedPlan["rule"], extra: Partial<CheckedPlan> = {}): CheckedPlan => ({
  key: { module: "plans", origin: "plans", nativeId: `plan/${id}` }, id, title: `Made-up plan ${id}`, location: "", start: wallClock(day, start), end: wallClock(day, end),
  timesFrom: rule === "likely" ? { start: "location", end: "location" } : { start: "plan", end: "plan" }, planned: { start: wallClock(day, start), end: wallClock(day, end) }, allDay: false, days: { first: day, last: day }, lastsDays: false,
  verdict: rule, rule, why: rule === "elsewhere" ? "his phone was 3.2 km away the whole time" : null, line: "", place: null,
  evidence: rule === "likely" ? [{ source: "recorder", from: wallClock(day, start), to: wallClock(day, end), count: null, words: "his phone there" }] : [], word: null,
  ...extra,
});

/**
 * The calendar: every event there but those named in `gone` (by native id); the logbook's `entries` by their title and
 * time, as its pusher puts them there; any other labelled by `labels`, at its time in `times` (untimed when not there);
 * `rows` its rows with an end (his nights, hangouts and calls); `people` the names of the people its rows name, by id.
 */
export function standInCalendar({ gone = new Set<string>(), labels = {} as Record<string, string>, times = {} as Record<string, number>, rows = [] as CalendarRow[], entries = [] as readonly LoggedEntry[], people = {} as Record<number, string> } = {}) {
  const rowOf = (key: EntryKey): CalendarRow => {
    const logged = entries.find((one) => one.key.nativeId === key.nativeId);
    const at = logged ? (logged.time === null ? null : wallClock(logged.day, logged.time)) : (times[key.nativeId] ?? null);
    return {
      module: key.module, origin: key.origin, nativeId: key.nativeId, shape: "moment", kind: "made_up", subkind: null, at: at ?? 0, atEnd: null, day: "",
      self: false, direction: null, size: null, hasContent: false, people: [], facts: { what: logged?.what ?? labels[key.nativeId] ?? "A made-up event", timed: at !== null }, summary: null,
    };
  };
  return {
    gone, labels, times, rows,
    rowsAt: (keys: readonly EntryKey[]) => keys.filter((key) => !gone.has(key.nativeId)).map(rowOf),
    rowsBetween: (from: number, to: number, kinds?: readonly string[]) => rows.filter((row) => row.at < to && (row.at >= from || (row.atEnd !== null && row.atEnd > from)) && (kinds === undefined || kinds.includes(row.kind))),
    peopleNamed: (_module: string, ids: readonly number[]) => Object.fromEntries(ids.flatMap((id) => (people[id] === undefined ? [] : [[id, people[id]] as const]))),
  };
}

/**
 * The location history's walks, stood in for: `walks`, each with how it stands, which a confirmation changes; every
 * confirmation asked kept in `confirmed` (the walk's id), each answered as the location history would.
 */
export function standInWalks(walks: ToldWalk[]) {
  const confirmed: string[] = [];
  const service: WalksAndRides["Service"] = {
    walks: (from, to) => Effect.sync(() => walks.filter((walk) => walk.start >= from && walk.start < to).map((walk) => ({ ...walk }))),
    confirm: (id) =>
      Effect.sync(() => {
        confirmed.push(id);
        const at = walks.findIndex((walk) => walk.id === id && walk.standing === "asked");
        if (at < 0) return false;
        walks[at] = { ...walks[at]!, standing: "written" };
        return true;
      }),
    say: () => Effect.succeed({ refused: "the reconcile says nothing of a walk but that it was one" }),
  };
  return { layer: Layer.succeed(WalksAndRides, service), service, confirmed, walks };
}

/** A row of a span of the calendar: a night of his sleep, a hangout, a call; with the people it names, by id. */
export const spanRow = (kind: string, module: string, nativeId: string, at: number, atEnd: number | null, people: readonly number[] = []): CalendarRow =>
  ({ module, origin: module, nativeId, shape: "moment", kind, subkind: null, at, atEnd, day: "", self: false, direction: null, size: null, hasContent: false, people: [...people], facts: {}, summary: null }) as CalendarRow;

/** The archive's AI, stood in for: his words read as `read` says, each photo looked at as `look` says (null for one it says nothing of); every question kept in `asked`. */
export function standInAi({ read = () => [] as ReadMeal[], plans = () => [] as JournalPlanWord[], walks = () => [] as ReadWalk[], look = () => null, places = () => "", held = () => null }: {
  read?: (input: WordsInput) => ReadMeal[];
  /** The walks of his phone's his journal tells of, as the AI would match them. */
  walks?: (input: WordsInput) => ReadWalk[];
  plans?: (input: WordsInput) => JournalPlanWord[];
  look?: (id: string, meals: readonly LookMeal[]) => PhotoLook | null;
  /** The words naming a plan's venue, or "" for none. */
  places?: (plan: UnplacedPlan) => string;
  /** What one detail of his holding list is, by its place among those asked about. */
  held?: (input: HeldInput, at: number) => HeldAnswer;
} = {}) {
  const asked: Array<{ kind: "read"; day: string } | { kind: "look"; ids: string[] } | { kind: "places"; ids: number[] } | { kind: "held"; items: string[] }> = [];
  const ai: DayAi = {
    places: (_day, unplaced) =>
      Effect.sync(() => {
        asked.push({ kind: "places", ids: unplaced.map((plan) => plan.id) });
        return unplaced.map((plan) => ({ planId: plan.id, venue: places(plan), why: "made up", words: plan.words }));
      }),
    read: (input) => Effect.sync(() => (asked.push({ kind: "read", day: input.day }), { meals: read(input), plans: plans(input), walks: walks(input) })),
    held: (input) => Effect.sync(() => (asked.push({ kind: "held", items: input.items.map((item) => item.words) }), input.items.map((_item, at) => held(input, at)))),
    look: (_day, photos, meals) =>
      Effect.sync(() => {
        asked.push({ kind: "look", ids: photos.map((photo) => photo.uuid) });
        return new Map(photos.flatMap((photo) => {
          const said = look(Buffer.from(photo.picture.data).toString(), meals);
          return said === null ? [] : [[photo.uuid, said] as const];
        }));
      }),
  };
  return { ai, asked };
}

/** A look at a meal photo: its dish, scored `score` against each meal he described whose food names any of `matches`, else 1. */
export const mealLook = (dish: string, matches: readonly string[], meals: readonly LookMeal[], score = 9): PhotoLook => ({
  kind: "meal", dish, scores: new Map(meals.map((meal, at) => [at, matches.some((word) => meal.food.toLowerCase().includes(word)) ? score : 1])),
});
