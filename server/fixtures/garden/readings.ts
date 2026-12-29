// The made-up module's connectors as its module.ts declares them, with a kind of event of their own: the rain gauge's
// readings (rain.ts's `rain-reading`), the garden's own as every module's kinds are. The garden declares it with its check,
// written with the core's field checkers the SDK hands on, which the host runs on each reading the gauge writes; its
// apply keeps each reading in the garden's database (its `rain_reading` table, garden.ts), one a bed and an instant, and
// counts it under its kind, which an import says as it is ("Events, rain-reading: 2 new, ..."). Nobody's: made up.

import { fileURLToPath } from "node:url";
import { contentFree, emptyCounts, text, time, type ModuleConnectors } from "../../../sdk/server.ts";
import { RAIN_MANIFEST, RAIN_READING, type RainReading } from "./rain.ts";

/** A reading as the gauge wrote it: when, how many millimetres (a number, 0 or more), at which bed, and nothing it read. */
export const checkReading = (e: Record<string, unknown>): string | null =>
  contentFree(e) ?? time(e, "at") ??
  (typeof e.mm === "number" && Number.isFinite(e.mm) && e.mm >= 0 ? null : "mm must be millimetres of rain, 0 or more") ??
  text(e, "bed");

/** The rain gauge, its kind and its readings kept: module.ts's `connectors`. */
export const GARDEN_CONNECTORS: ModuleConnectors<RainReading> = {
  connectors: [{ manifest: RAIN_MANIFEST, main: fileURLToPath(new URL("./rainMain.ts", import.meta.url)) }],
  kinds: { [RAIN_READING]: checkReading },
  // Each reading kept once, by its bed and when: a reading again with other millimetres is changed, the same one left.
  apply: (events, db, source) => {
    const counts = emptyCounts();
    const readings = { added: 0, updated: 0, unchanged: 0 };
    const find = db.prepare("SELECT mm FROM rain_reading WHERE bed = ? AND at = ?");
    const add = db.prepare("INSERT INTO rain_reading (bed, at, mm, source_id) VALUES (?, ?, ?, ?)");
    const change = db.prepare("UPDATE rain_reading SET mm = ? WHERE bed = ? AND at = ?");
    for (const event of events) {
      if (event.kind === "tally") counts.tallies[event.name] = (counts.tallies[event.name] ?? 0) + event.count;
      if (event.kind !== RAIN_READING) continue;
      const kept = find.get(event.bed, event.at) as { mm: number } | undefined;
      if (!kept) {
        add.run(event.bed, event.at, event.mm, source.id);
        readings.added++;
      } else if (kept.mm !== event.mm) {
        change.run(event.mm, event.bed, event.at);
        readings.updated++;
      } else readings.unchanged++;
    }
    if (readings.added + readings.updated + readings.unchanged > 0) counts.events[RAIN_READING] = readings;
    return { counts, rows: [] };
  },
  // The readings each connector first brought, for the Sources tab.
  brought: (db) =>
    (db.prepare("SELECT s.connector, count(*) AS count FROM rain_reading r JOIN source s ON s.id = r.source_id GROUP BY s.connector").all() as Array<{ connector: string; count: number }>)
      .map(({ connector, count }) => ({ connector, kind: RAIN_READING, count })),
};
