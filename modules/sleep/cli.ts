// The sleep module's command (README.md), `npm run module -- sleep <job> ...`: its one job's, the Eight Sleep routine
// (jobs/eight-sleep/command.ts: a run, status, resume, install, uninstall). A module's command: sdk/command.ts first (the
// pinned Node, the settings), then the job's command, which imports the SDK for the rest.

import "life-archive/sdk/command.ts";

const job = process.argv.slice(2).find((word) => !word.startsWith("-"));
if (job === "eight-sleep") await import("./jobs/eight-sleep/command.ts");
else {
  console.error("usage: npm run module -- sleep eight-sleep [run [--dry-run] | status | resume | install [--dry-run] | uninstall]");
  process.exitCode = 2;
}
