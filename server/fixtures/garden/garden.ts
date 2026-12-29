// The made-up module's store (module.ts): the waterings of a made-up garden, each a plant watered on a day, at a time
// when one was said (else at its day's midnight, marked untimed, as a logbook entry with no time is), how much, and the
// owner's note on it (his words, held back, never on the calendar). Each is a moment of the core's calendar (kind
// garden_watering, keyed watering/<id>), the Garden table lists them, and its kind on the Events calendar (GARDEN_KIND)
// makes each a card. Its rain gauge's readings (readings.ts) are kept beside them, never on the calendar. Nobody's:
// plants, days and words made up.

import type { DatabaseSync } from "node:sqlite";
import { CONNECTOR_TABLES, dayKey, sourceTab, wallClock, type CalendarRow, type ModuleDatabase, type ModuleEvents, type SourceRow } from "../../../sdk/server.ts";
import { cardOf, textCell, type CalendarKind } from "../../../sdk/calendar.ts";

export const GARDEN = "garden";

/** The calendar's kind for a watering. */
export const WATERING_KIND = "garden_watering";

export const GARDEN_DATABASE: ModuleDatabase = {
  file: "garden.sqlite",
  migrations: [
    `CREATE TABLE watering (
      id INTEGER PRIMARY KEY,
      plant TEXT NOT NULL CHECK (length(trim(plant)) > 0),
      day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
      time TEXT CHECK (time IS NULL OR time GLOB '[0-2][0-9]:[0-5][0-9]'),
      litres REAL,
      note TEXT NOT NULL DEFAULT '',
      watered_by TEXT NOT NULL
    )`,
    // Its connector's runs and cursors (rain.ts), as the host keeps a module's.
    CONNECTOR_TABLES,
    // The rain gauge's readings, each of a bed at an instant, with the import that first brought it (readings.ts).
    `CREATE TABLE rain_reading (
      bed TEXT NOT NULL CHECK (length(trim(bed)) > 0),
      at INTEGER NOT NULL,
      mm REAL NOT NULL CHECK (mm >= 0),
      source_id INTEGER NOT NULL REFERENCES source (id),
      PRIMARY KEY (bed, at)
    )`,
  ],
};

export interface Watering {
  id: number;
  plant: string;
  day: string;
  time: string | null;
  litres: number | null;
  note: string;
  wateredBy: string;
}

interface WateringRow {
  id: number;
  plant: string;
  day: string;
  time: string | null;
  litres: number | null;
  note: string;
  watered_by: string;
}

const wateringOf = (row: WateringRow): Watering => ({ id: row.id, plant: row.plant, day: row.day, time: row.time, litres: row.litres, note: row.note, wateredBy: row.watered_by });

/** The garden over its database. */
export class Garden {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  /** Keeps a watering; answers it as kept. */
  water(input: Omit<Watering, "id">): Watering {
    const { lastInsertRowid } = this.db
      .prepare("INSERT INTO watering (plant, day, time, litres, note, watered_by) VALUES (?, ?, ?, ?, ?, ?)")
      .run(input.plant, input.day, input.time, input.litres, input.note, input.wateredBy);
    return this.get(Number(lastInsertRowid))!;
  }

  get(id: number): Watering | null {
    const row = this.db.prepare("SELECT * FROM watering WHERE id = ?").get(id) as WateringRow | undefined;
    return row ? wateringOf(row) : null;
  }

  /** Every watering, or those of `day`, in the order they were kept. */
  all(day?: string): Watering[] {
    const rows = (day === undefined ? this.db.prepare("SELECT * FROM watering ORDER BY id").all() : this.db.prepare("SELECT * FROM watering WHERE day = ? ORDER BY id").all(day)) as unknown as WateringRow[];
    return rows.map(wateringOf);
  }
}

/** The key of a watering's row in the calendar. */
export const wateringKey = (id: number) => ({ origin: GARDEN, nativeId: `watering/${id}` });

/** A watering as a moment of the calendar: its plant, how much and whether it has a time and a note, never the note. */
export function wateringRow(watering: Watering): CalendarRow {
  const at = wallClock(watering.day, watering.time ?? "00:00");
  return {
    module: GARDEN, ...wateringKey(watering.id), shape: "moment", kind: WATERING_KIND, subkind: null, at, atEnd: null, day: dayKey(at),
    self: true, direction: null, size: null, hasContent: watering.note !== "", people: [],
    facts: { plant: watering.plant, timed: watering.time !== null, litres: watering.litres },
    summary: null,
  };
}

/** The garden's answers for its calendar rows: nobody is on a watering, its drawer says who watered, and every row for the rebuild. */
export function gardenEvents(db: DatabaseSync): ModuleEvents {
  const garden = new Garden(db);
  return {
    labelPeople: () => ({}),
    detail: (_kind, _origin, nativeId) => {
      const watering = garden.get(Number(nativeId.replace(/^watering\//, "")));
      return watering ? { more: [{ label: "Watered by", kind: "text", value: watering.wateredBy }], views: [] } : null;
    },
    rows: () => garden.all().map(wateringRow),
  };
}

const SOURCE = `
  SELECT e.id, e.origin, e.native_id, e.kind, e.at, e.day, e.has_content,
    e.facts ->> '$.plant' AS plant, e.facts ->> '$.timed' AS timed, e.facts ->> '$.litres' AS litres
  FROM event e
  WHERE e.kind = '${WATERING_KIND}'`;

/** The Garden table: each watering, when (none for one with no time, its Day saying which), its plant, how much, and whether it has a note. */
export const GARDEN_TAB = sourceTab({
  kind: GARDEN,
  label: "Garden",
  noun: ["watering", "waterings"],
  module: GARDEN,
  columns: [
    { key: "when", label: "When", kind: "time", width: 175, sortable: true },
    { key: "day", label: "Day", kind: "text", width: 120, sortable: true },
    { key: "plant", label: "Plant", kind: "text", width: 160 },
    { key: "litres", label: "Litres", kind: "text", width: 90, numeric: true },
    { key: "note", label: "Note", kind: "text", width: 90 },
  ],
  sort: "when",
  undated: { when: "timed = 0", day: "day" },
  splits: [],
  sorts: { when: "at", day: "at" },
  source: SOURCE,
  filters: [],
  measures: [{ key: "waterings", label: "Waterings", unit: "count", expr: "count(r.id)" }],
  row: (raw: SourceRow) => ({
    id: String(raw.id),
    cells: {
      when: Number(raw.timed) === 1 ? raw.at : null,
      day: String(raw.day),
      plant: String(raw.plant),
      litres: raw.litres === null ? null : String(raw.litres),
      note: Number(raw.has_content) === 1 ? "Yes" : null,
    },
  }),
});

/**
 * The garden's kind on the Events calendar (sdk/server.ts's `calendar`), as a module declares one: each watering a
 * card, its plant and how much, at its time or, with none, on its day alone (kept at its date's midnight).
 */
export const GARDEN_KIND: CalendarKind = {
  kind: GARDEN,
  label: "Garden",
  one: "watering",
  many: "waterings",
  icon: "file",
  cards: {
    of: (rows) =>
      rows.map((row) => {
        const timed = typeof row.cells.when === "number";
        const litres = textCell(row.cells.litres);
        const card = cardOf(GARDEN, row, timed ? Number(row.cells.when) : (row.at ?? 0), 0, null, textCell(row.cells.plant) ?? "Watering", litres === null ? null : `${litres} l`);
        return timed ? card : { ...card, allDay: true };
      }),
    dated: true,
    year: { measure: "waterings" },
  },
};

/** The made-up waterings the fixtures write: one timed, one with no time, one with a note, over two days. */
export const MADE_UP_WATERINGS: ReadonlyArray<Omit<Watering, "id">> = [
  { plant: "fern", day: "2026-11-11", time: "07:30", litres: 0.5, note: "", wateredBy: "owner" },
  { plant: "basil", day: "2026-11-11", time: null, litres: 0.25, note: "", wateredBy: "owner" },
  { plant: "lemon tree", day: "2026-11-12", time: "18:05", litres: 2, note: "made-up words: the leaves look pale", wateredBy: "owner" },
];
