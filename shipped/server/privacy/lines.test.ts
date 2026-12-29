// The captain's answer of 1 December 2026 that a friend's home's coordinates count as an exact address ("I guess yes for
// now"), held to each first-party module that holds coordinates: it declares them personal among its own lines, so what
// docs/privacy.md is told of it says the exception beside the rest, which is open. Which modules
// hold coordinates is read from their databases' own columns; the photos module holds where each photo was taken in
// memory, and the exercise module the routes in its copies' files.

import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { loadModules } from "../../../server/modules/loader.ts";

const loaded = (await loadModules({ all: true })).on;

/** Whether a database made by `migrations` has a column of a latitude. */
function holdsCoordinates(migrations: readonly string[]): boolean {
  const db = new DatabaseSync(":memory:");
  try {
    for (const step of migrations) db.exec(step);
    const columns = db.prepare("SELECT c.name FROM sqlite_master t, pragma_table_info(t.name) c WHERE t.type = 'table'").all() as Array<{ name: string }>;
    return columns.some(({ name }) => /(?:^|_)lat(?:itude)?$/i.test(name));
  } finally {
    db.close();
  }
}

/** The modules that hold coordinates: by their own databases, and those that hold them outside one (in memory, or in files). */
const holders = [...loaded.filter(({ definition }) => holdsCoordinates(definition.database?.migrations ?? [])).map((m) => m.definition.id), "photos", "exercise"];

describe("the coordinates of someone else's home", () => {
  it("are looked for in the modules that hold any", () => {
    expect(holders).toContain("location-history");
  });

  it.each(holders)("are declared personal by %s, which holds coordinates", (id) => {
    const privacy = loaded.find((m) => m.definition.id === id)?.definition.privacy;
    expect(privacy?.personal).toContainEqual(expect.stringMatching(/\bcoordinates of someone else's home\b/));
  });
});
