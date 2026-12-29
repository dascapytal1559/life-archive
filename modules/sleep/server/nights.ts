// The nights a sleep tracker recorded, in the module's database (db.ts's sleep_night): how an import of them lands
// (module.ts's `connectors`, sdk/server.ts's ModuleConnectors: the core's host runs the connectors, checks every night
// they write by the module's own check, ../events.ts, and hands a run's nights and tallies to applySleep inside its
// transaction of the database), and what the Sources tab says each connector brought.
//
// Each night is keyed on its tracker's own key for the session, so an export imported again adds nothing and a later
// export that holds the same nights changes only those whose figures changed; an earlier one (by its dated folder)
// leaves alone a night a later one holds, so exports imported again in any order change nothing. A session the
// tracker was still recording when its export was built comes as held (../events.ts's sleep_night_held) and is never
// kept: a copy of it an import kept before that runs no further than it does (cut off at that build or an earlier one)
// is taken out, so the night shows only once an export brings it whole; a copy that runs further is left as it is,
// whichever export it came from, and so is one that runs just as far from a later export (a night over within the hour
// before the build is held too, and a later export keeps it whole with the same end).
//
// A night read from the tracker's connector (no `file`, ../events.ts) stands in until an export brings it: the export's
// copy holds its signals and is the fuller, but the two give a session different keys and may start it more than an hour
// apart, so they are taken for the same session when the export's covers more than half of the connector's. An
// export's night takes out each connector's night it covers so, and a connector's night one already covers is left out,
// so the export's stands whichever came first.
//
// A session is kept with the day he went to bed in by a fixed 06:00 to 06:00, or its start's when he never lay down:
// the day it is filed on until its night settles where the days part (src/dayCloses.ts), and sleeps.ts reads its day
// again by the calendar's closes (the SDK's calendarDayOf), so a reimport finds it unchanged whatever settled. The database keeps the sessions as the tracker recorded them; sleeps.ts reads them as the nights he slept,
// joining a night he went back to bed in. A session added or changed may join or part nights, so every import answers
// the calendar's rows of every night (calendar.ts), the module's others of the kind forgotten, which the host makes so
// once the import's transaction has committed.

import type { DatabaseSync } from "node:sqlite";
import { relative } from "node:path";
import { addDays, dayKey, emptyCounts, wallClock, type AppliedSource, type CalendarRow, type HandedEvent, type ImportCounts } from "life-archive/sdk/server.ts";
import { SLEEP_NIGHT, SLEEP_NIGHT_HELD, type SleepEvent, type SleepNightEvent, type SleepNightHeldEvent } from "../events.ts";
import { SLEEP_NIGHT_KIND, sleepRows } from "./calendar.ts";

/** The columns a night's figures are kept in: the same figures again are an unchanged night, whichever export brought them. */
const FIGURES = [
  "day", "at", "at_end", "bed_at", "asleep_at", "woke_at", "up_at", "light_s", "deep_s", "rem_s", "awake_s", "out_s", "score",
  "hr_avg", "hr_min", "hr_max", "hrv", "rmssd", "nightly_hr", "nightly_hrv", "breathing_rate", "room_c", "bed_c", "toss_turns", "snoring_s", "stages", "series", "snoring", "elevation",
] as const;
type Figures = Record<(typeof FIGURES)[number], string | number | null>;

/** The day a session is kept with: the one he went to bed in by a fixed 06:00 to 06:00, else the one its session began in. */
const nightDay = (night: SleepNightEvent): string => {
  const ms = night.bedAt ?? night.at;
  const day = dayKey(ms);
  return ms < wallClock(day, "06:00") ? addDays(day, -1) : day;
};

/** A night's figures as its row keeps them. */
export function figuresOf(night: SleepNightEvent): Figures {
  const { vitals, seconds } = night;
  return {
    day: nightDay(night),
    at: night.at,
    at_end: night.endAt,
    bed_at: night.bedAt ?? null,
    asleep_at: night.asleepAt ?? null,
    woke_at: night.wokeAt ?? null,
    up_at: night.upAt ?? null,
    light_s: seconds.light,
    deep_s: seconds.deep,
    rem_s: seconds.rem,
    awake_s: seconds.awake,
    out_s: seconds.out,
    score: night.score ?? null,
    hr_avg: vitals.heartRate?.average ?? null,
    hr_min: vitals.heartRate?.lowest ?? null,
    hr_max: vitals.heartRate?.highest ?? null,
    hrv: vitals.hrv ?? null,
    rmssd: vitals.rmssd ?? null,
    nightly_hr: vitals.nightlyHeartRate ?? null,
    nightly_hrv: vitals.nightlyHrv ?? null,
    breathing_rate: vitals.breathingRate ?? null,
    room_c: vitals.roomCelsius ?? null,
    bed_c: vitals.bedCelsius ?? null,
    toss_turns: vitals.tossTurns ?? null,
    snoring_s: vitals.snoringSeconds ?? null,
    stages: JSON.stringify(night.stages),
    series: JSON.stringify(night.series),
    snoring: JSON.stringify(night.snoring),
    elevation: JSON.stringify(night.elevation),
  };
}

/** What a row's `file` holds for a night the tracker's connector gave: no path an export could have. */
export const FROM_CONNECTOR = "connector";

/** Where a night's export is, as its row names it: relative to the archive's folder when inside it. */
const fileIn = (folder: string, file: string) => {
  const inside = relative(folder, file);
  return inside.startsWith("..") || inside.startsWith("/") ? file : inside;
};

/** The day of the export at `path`, as its dated folder names it (platform-exports/eight-sleep/<day>/); null in none. */
export const exportDay = (path: string): string | null => /(\d{4}-\d{2}-\d{2})(?!.*\d{4}-\d{2}-\d{2})/.exec(path)?.[1] ?? null;

/** Whether the export at `a` is earlier than the one at `b`: by their days, or two of one day by the message each came in (message-<its number>/, the day's first in none); never when either is in no dated folder. */
function isEarlier(a: string, b: string): boolean {
  const [dayA, dayB] = [exportDay(a), exportDay(b)];
  if (dayA === null || dayB === null) return false;
  const message = (path: string) => Number(/\/message-(\d+)\//.exec(path)?.[1] ?? 0);
  return dayA === dayB ? message(a) < message(b) : dayA < dayB;
}

export type Written = "added" | "updated" | "unchanged";

/** What an import counts of its own: the sessions held back as still being recorded, and of them those taken out of the database as an import kept them cut off. */
export interface SleepCounts {
  stillRecording?: { held: number; removed: number };
  /** The nights read from the tracker's connector that this import's copies took the place of. */
  replaced?: number;
}

/** Writes one import's nights into `db`, under the import `sourceId` of the tracker `origin`. */
export class NightWriter {
  readonly counts = { added: 0, updated: 0, unchanged: 0 };
  readonly stillRecording = { held: 0, removed: 0 };
  replaced = 0;
  private readonly find;
  private readonly insert;
  private readonly update;
  private readonly restamp;
  private readonly remove;
  private readonly removeCovered;
  private readonly exported;
  private readonly origin: string;
  private readonly sourceId: number;
  private readonly folder: string;

  constructor(db: DatabaseSync, origin: string, sourceId: number, folder: string) {
    this.origin = origin;
    this.sourceId = sourceId;
    this.folder = folder;
    this.find = db.prepare(`SELECT ${FIGURES.join(", ")}, file FROM sleep_night WHERE origin = ? AND native_id = ?`);
    const columns = [...FIGURES, "file"];
    this.insert = db.prepare(
      `INSERT INTO sleep_night (origin, native_id, ${columns.join(", ")}, first_source_id, last_source_id) VALUES (?, ?, ${columns.map(() => "?").join(", ")}, ?, ?)`,
    );
    this.update = db.prepare(`UPDATE sleep_night SET ${columns.map((c) => `${c} = ?`).join(", ")}, last_source_id = ? WHERE origin = ? AND native_id = ?`);
    this.restamp = db.prepare("UPDATE sleep_night SET file = ? WHERE origin = ? AND native_id = ?");
    this.remove = db.prepare("DELETE FROM sleep_night WHERE origin = ? AND native_id = ?");
    this.removeCovered = db.prepare("DELETE FROM sleep_night WHERE origin = ? AND file = ? AND 2 * (min(at_end, ?) - max(at, ?)) > at_end - at");
    this.exported = db.prepare("SELECT 1 FROM sleep_night WHERE origin = ? AND file <> ? AND 2 * (min(at_end, ?) - max(at, ?)) > ? LIMIT 1");
  }

  night(night: SleepNightEvent): Written {
    if (night.file !== undefined) this.replaced += Number(this.removeCovered.run(this.origin, FROM_CONNECTOR, night.endAt, night.at).changes);
    else if (this.exported.get(this.origin, FROM_CONNECTOR, night.endAt, night.at, night.endAt - night.at)) {
      this.counts.unchanged++;
      return "unchanged";
    }
    const figures = figuresOf(night);
    const values = FIGURES.map((column) => figures[column]);
    const file = night.file === undefined ? FROM_CONNECTOR : fileIn(this.folder, night.file);
    const before = this.find.get(this.origin, night.id) as (Figures & { file: string }) | undefined;
    let written: Written;
    if (!before) {
      this.insert.run(this.origin, night.id, ...values, file, this.sourceId, this.sourceId);
      written = "added";
    } else if (isEarlier(file, before.file)) written = "unchanged";
    else if (FIGURES.some((column) => before[column] !== figures[column])) {
      this.update.run(...values, file, this.sourceId, this.origin, night.id);
      written = "updated";
    } else {
      if (isEarlier(before.file, file)) this.restamp.run(file, this.origin, night.id);
      written = "unchanged";
    }
    this.counts[written]++;
    return written;
  }

  /**
   * A session still being recorded when its export was built: never kept, and a copy an import kept that runs no further
   * than it (cut off too) taken out; one that runs just as far is taken out only when it is not from a later export.
   */
  stillRecorded(held: SleepNightHeldEvent): void {
    this.stillRecording.held++;
    const before = this.find.get(this.origin, held.id) as { at_end: number; file: string } | undefined;
    if (!before || before.at_end > held.endAt || (before.at_end === held.endAt && isEarlier(fileIn(this.folder, held.file), before.file))) return;
    this.remove.run(this.origin, held.id);
    this.stillRecording.removed++;
  }
}

/**
 * Applies one import's events to `db`, in the caller's transaction: the counts, and every night's calendar row, to be
 * the module's rows of the kind and no others (a night a session now joins has no row of its own any more).
 */
export function applySleep(
  events: Iterable<HandedEvent<SleepEvent>>,
  db: DatabaseSync,
  source: AppliedSource,
): { counts: ImportCounts<SleepCounts>; rows: CalendarRow[]; replace: { kinds: readonly string[] } } {
  const counts: ImportCounts<SleepCounts> = emptyCounts();
  const writer = new NightWriter(db, source.platform, source.id, source.folder);
  for (const event of events) {
    switch (event.kind) {
      case SLEEP_NIGHT: {
        writer.night(event);
        break;
      }
      case SLEEP_NIGHT_HELD:
        writer.stillRecorded(event);
        break;
      case "tally":
        counts.tallies[event.name] = (counts.tallies[event.name] ?? 0) + event.count;
        break;
    }
  }
  counts.events[SLEEP_NIGHT] = { ...writer.counts };
  if (writer.stillRecording.held > 0) counts.stillRecording = { ...writer.stillRecording };
  if (writer.replaced > 0) counts.replaced = writer.replaced;
  // Read back as the database holds them, whole, even when nothing changed: the rows are then made right whatever an
  // earlier rule made of them, and a night's In bed counts from the night before's waking (calendar.ts).
  return { counts, rows: sleepRows(db), replace: { kinds: [SLEEP_NIGHT_KIND] } };
}

/** What an import says of the sessions it held back and the connector's nights it replaced (ModuleConnectors' countsSaid): nothing of either when there were none. */
export function sleepCountsSaid(counts: ImportCounts<SleepCounts>): string[] {
  const said: string[] = [];
  const held = counts.stillRecording;
  if (held) {
    const removed = held.removed > 0 ? `, ${held.removed} of them taken out as an earlier import kept them cut off` : "";
    said.push(`Nights held back, still being recorded when the export was built: ${held.held}${removed}; the next export brings them whole.`);
  }
  if (counts.replaced) said.push(`Nights read from the connector that the export's fuller copies replaced: ${counts.replaced}.`);
  return said;
}

/** What the database holds now that each connector first brought, for the Sources tab. */
export function broughtSleep(db: DatabaseSync): Array<{ connector: string; kind: string; count: number }> {
  return db.prepare(`SELECT s.connector, '${SLEEP_NIGHT}' AS kind, count(*) AS count FROM sleep_night n JOIN source s ON s.id = n.first_source_id GROUP BY s.connector`).all() as Array<{
    connector: string;
    kind: string;
    count: number;
  }>;
}

/** The words the Sources tab says what the connector brought with. */
export const BROUGHT_NOUNS = { [SLEEP_NIGHT]: { one: "night", many: "nights" } } as const;
