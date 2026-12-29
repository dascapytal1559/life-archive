// The folder history's made-up data, for `npm run testing-data` and the tests: a made-up shared folder of a garden
// club's notes (nobody's), in the testing folder, named in the module's settings as a folder to keep, and its history
// recorded as the server records one: three records of the folder as it changed, a file added, changed and deleted, the
// last with a conflict copy beside one, as Drive leaves them. So `npm run archive -- history` over the testing data has a
// history to report, and the server, run over it, finds its folder as it left it.

import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { historyDir, openHistory, record, SETTINGS_FILE } from "../server/folderHistory.ts";

/** Where the made-up folders are, in the testing folder: outside the archive's own files, as a followed folder is. */
export const MADE_UP_FOLDERS = "made-up-folders";

/** The made-up folder's name, and its history's. */
export const MADE_UP_FOLDER = "garden-club-notes";

/** The folder as it stood at each record: each file's text by its path, a file left out being deleted. */
const STATES: ReadonlyArray<Readonly<Record<string, string>>> = [
  { "planting.md": "# Planting\n\n- broad beans along the north fence\n- garlic in the raised bed\n", "seed-swap.md": "# Seed swap\n\nFirst Saturday of the month, at the shed.\n" },
  {
    "planting.md": "# Planting\n\n- broad beans along the north fence\n- garlic in the raised bed\n- tomatoes once the frost is past\n",
    "seed-swap.md": "# Seed swap\n\nFirst Saturday of the month, at the shed.\n",
    "rota.md": "# Watering rota\n\nMornings, two to a week.\n",
  },
  {
    "planting.md": "# Planting\n\n- broad beans along the north fence\n- garlic in the raised bed\n- tomatoes once the frost is past\n",
    "planting (1).md": "# Planting\n\n- broad beans along the north fence\n- tomatoes in the greenhouse\n",
    "rota.md": "# Watering rota\n\nMornings and evenings, two to a week.\n",
  },
];

/** Writes the made-up folder into the testing folder `dataDir`, names it in the module's settings, and records its history. */
export async function writeMadeUpFolders(dataDir: string): Promise<void> {
  const folder = join(dataDir, MADE_UP_FOLDERS, MADE_UP_FOLDER);
  await mkdir(join(dataDir, "connectors"), { recursive: true });
  await writeFile(join(dataDir, SETTINGS_FILE), `${JSON.stringify({ folders: [{ name: MADE_UP_FOLDER, path: folder }] }, null, 2)}\n`);
  const repo = historyDir(dataDir, MADE_UP_FOLDER);
  await Effect.runPromise(openHistory(repo));
  for (const state of STATES) {
    await rm(folder, { recursive: true, force: true });
    await mkdir(folder, { recursive: true });
    for (const [path, text] of Object.entries(state)) await writeFile(join(folder, path), text);
    await Effect.runPromise(record(repo, folder));
  }
}
