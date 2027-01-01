// A module's own command, first-party or private alike (docs/modules.md's "Tests, fixtures and documents"): the root's
// package.json has no script for any module, and names no module's file (tools/checks/coreNames.ts).
//
//   npm run module -- <id> [its arguments]     runs modules/<id>/cli.ts (or the cli.ts of a module kept beside the
//                                              checkout, in its own folder), which sees only its own arguments
//
// The pinned Node, the archive's folder its --data names and the settings are taken first, as every entry point takes
// them (sdk/command.ts, which the module's cli.ts imports first too), so a settings file that cannot be used stops it
// before any module's code runs. A module the loader would refuse (its package.json broken, a range of the SDK's
// versions this life archive's is outside, or one written for another major of it: modules/judged.ts) is refused here too, before a line of its code is
// imported; one merely switched off still runs, as a module may need its own setup before it is switched on.

import "./onPinnedNode.ts";
import "./onDataFlag.ts";
import "./onSettings.ts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isManagerVerb } from "./manager/verbs.ts";
import { installedModules } from "./modules/installed.ts";
import { sdkRefusal } from "./modules/judged.ts";
import { refuseKeptByNpm } from "./trialFlags.ts";

refuseKeptByNpm("module");
const id = process.argv[2];
const installed = installedModules();
const found = installed.find((m) => m.id === id);

if (!found && isManagerVerb(id)) {
  // The other command of nearly this name: the module manager's, which this one is often taken for.
  console.error(`"${id}" is the module manager's, not a module's own command: npm run modules -- ${process.argv.slice(2).join(" ")} (modules, not module).`);
  process.exit(1);
}
if (!found) {
  const have = installed.length === 0 ? "none is installed" : `the installed modules are ${installed.map((m) => m.id).join(", ")}`;
  console.error(`${id === undefined ? "Name a module" : `No module ${id} is installed`}: npm run module -- <id> [its arguments] (${have}).`);
  process.exit(1);
}
const refused = "problem" in found ? found.problem : sdkRefusal(found);
if (refused) {
  console.error(`The module ${found.id} is refused, so its command does not run: ${refused}.`);
  process.exit(1);
}
const cli = join(found.folder, "cli.ts");
if (!existsSync(cli)) {
  console.error(`The module ${found.id} has no command of its own (no ${found.beside ? cli : `modules/${found.id}/cli.ts`}).`);
  process.exit(1);
}
// The module's command reads its arguments from process.argv as if it were run alone.
process.argv.splice(2, 1);
await import(pathToFileURL(cli).href);
