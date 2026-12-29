// How the connector's imports land (module.ts's `connectors`, sdk/server.ts's ModuleConnectors): the core's host runs
// google-timeline-export, checks every event it writes (events.ts), and hands the import's events here inside its one
// transaction of the module's database, so an export is kept whole or not at all. Each export comes as its snapshot,
// then its records. A snapshot whose SHA-256 is already kept is the same file imported again: it and its records add
// nothing. A new one is kept with the import's source and time, and each of its records under it, as written. Nothing
// reaches the calendar (the location history has no rows there yet), so no rows come back.

import type { DatabaseSync } from "node:sqlite";
import { emptyCounts, type AppliedSource, type CalendarRow, type HandedEvent, type ImportCounts } from "life-archive/sdk/server.ts";
import { PATH, SNAPSHOT, TRIP, VISIT, type LocationEvent } from "../events.ts";

/** The words an import's counts are kept by: one snapshot an export file, and its records. */
const KIND_WORD = { [SNAPSHOT]: "export", [VISIT]: "visit", [TRIP]: "trip", [PATH]: "path" } as const;

/** Applies one import's events to `db`, in the host's transaction: the counts by kind (an export already kept, unchanged, with its records). */
export function applyLocation(events: Iterable<HandedEvent<LocationEvent>>, db: DatabaseSync, source: AppliedSource): { counts: ImportCounts; rows: CalendarRow[] } {
  const counts = emptyCounts();
  const tally = (kind: keyof typeof KIND_WORD, written: "added" | "unchanged") => {
    const bucket = (counts.events[KIND_WORD[kind]] ??= { added: 0, updated: 0, unchanged: 0 });
    bucket[written]++;
  };
  const findSnapshot = db.prepare("SELECT id FROM snapshot WHERE sha256 = ?");
  const addSnapshot = db.prepare(
    "INSERT INTO snapshot (sha256, source_id, imported_at, first_at, last_at, visits, trips, paths, points, skipped) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  const addVisit = db.prepare(
    `INSERT INTO visit (snapshot_id, start_at, end_at, start_text, end_text, lat, lng, place_id, name, address, semantic, level, probability, place_probability)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const addTrip = db.prepare(
    `INSERT INTO trip (snapshot_id, start_at, end_at, start_text, end_text, from_lat, from_lng, to_lat, to_lng, meters, mode, probability, mode_probability)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const addPath = db.prepare("INSERT INTO path (snapshot_id, start_at, end_at, start_text, end_text) VALUES (?, ?, ?, ?, ?)");
  const addPoint = db.prepare("INSERT INTO point (path_id, at, minutes, lat, lng) VALUES (?, ?, ?, ?, ?)");

  /** The export being written: its hash, and its row, or null while it is one already kept. */
  let current: { sha256: string; id: number | null } | null = null;
  const into = (snapshot: string): number | null => {
    if (current?.sha256 !== snapshot) throw new Error("a record came that names no export written before it");
    return current.id;
  };

  for (const event of events) {
    switch (event.kind) {
      case SNAPSHOT: {
        const kept = findSnapshot.get(event.sha256) as { id: number } | undefined;
        current = {
          sha256: event.sha256,
          id: kept
            ? null
            : Number(
                addSnapshot.run(event.sha256, source.id, source.seenAt, event.firstAt, event.lastAt, event.visits, event.trips, event.paths, event.points, event.skipped)
                  .lastInsertRowid,
              ),
        };
        tally(SNAPSHOT, kept ? "unchanged" : "added");
        if (event.skipped > 0) counts.tallies["timeline-entries-not-read"] = (counts.tallies["timeline-entries-not-read"] ?? 0) + event.skipped;
        break;
      }
      case VISIT: {
        const id = into(event.snapshot);
        if (id !== null) {
          addVisit.run(id, event.startAt, event.endAt, event.start, event.end, event.place[0], event.place[1], event.placeId ?? null, event.name ?? null,
            event.address ?? null, event.semantic ?? null, event.level ?? null, event.probability ?? null, event.placeProbability ?? null);
        }
        tally(VISIT, id === null ? "unchanged" : "added");
        break;
      }
      case TRIP: {
        const id = into(event.snapshot);
        if (id !== null) {
          addTrip.run(id, event.startAt, event.endAt, event.start, event.end, event.from[0], event.from[1], event.to[0], event.to[1], event.meters ?? null,
            event.mode ?? null, event.probability ?? null, event.modeProbability ?? null);
        }
        tally(TRIP, id === null ? "unchanged" : "added");
        break;
      }
      case PATH: {
        const id = into(event.snapshot);
        if (id !== null) {
          const path = Number(addPath.run(id, event.startAt, event.endAt, event.start, event.end).lastInsertRowid);
          for (const [minutes, lat, lng] of event.points) addPoint.run(path, event.startAt + minutes * 60_000, minutes, lat, lng);
        }
        tally(PATH, id === null ? "unchanged" : "added");
        break;
      }
      case "tally":
        counts.tallies[event.name] = (counts.tallies[event.name] ?? 0) + event.count;
        break;
    }
  }
  return { counts, rows: [] };
}

/** What the database holds that the connector brought, for the Sources tab: its exports, visits, trips and path points. */
export function broughtLocation(db: DatabaseSync): Array<{ connector: string; kind: string; count: number }> {
  return db
    .prepare(
      `SELECT s.connector, 'export' AS kind, count(*) AS count FROM snapshot n JOIN source s ON s.id = n.source_id GROUP BY s.connector
       UNION ALL SELECT s.connector, 'visit', sum(n.visits) FROM snapshot n JOIN source s ON s.id = n.source_id GROUP BY s.connector
       UNION ALL SELECT s.connector, 'trip', sum(n.trips) FROM snapshot n JOIN source s ON s.id = n.source_id GROUP BY s.connector
       UNION ALL SELECT s.connector, 'path-point', sum(n.points) FROM snapshot n JOIN source s ON s.id = n.source_id GROUP BY s.connector`,
    )
    .all() as Array<{ connector: string; kind: string; count: number }>;
}
