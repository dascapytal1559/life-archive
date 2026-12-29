// The made-up module's private names for the privacy check (server/privacyScan/moduleNames.ts finds a module's
// guardNames.ts by its place): the people who water the garden and its owner, kept in gardeners.json in its folder of
// the archive's folder ({"gardeners": [...], "owner": "..."}), handed on as people's names and the captain's own. The
// core's privacy scan tests take their names from it (server/fixtures/guardArchive.ts), so they need no real module. Nobody's:
// the names in it are the tests' made-up ones.
//
// Self-contained, as a check loads it outside the server: Node's own modules, and of the SDK its types alone (`import
// type`, which Node erases). So the garden's id is written here, not imported from garden.ts, which loads the SDK.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { GuardNames } from "../../../sdk/server.ts";

/** Where the garden keeps its gardeners in the archive's folder `archiveDir`. */
export const gardenersFile = (archiveDir: string) => join(archiveDir, "modules", "garden", "gardeners.json");

/** Its gardeners and owner where it keeps them, said by the file's path; none without the file. A file that cannot be read is thrown. */
export const guardNames: GuardNames = (archiveDir) => {
  const file = gardenersFile(archiveDir);
  if (!existsSync(file)) return null;
  return {
    source: file,
    read: () => {
      const { gardeners = [], owner } = JSON.parse(readFileSync(file, "utf8")) as { gardeners?: string[]; owner?: string };
      return { person_names: gardeners, self_names: owner === undefined ? [] : [owner] };
    },
  };
};
