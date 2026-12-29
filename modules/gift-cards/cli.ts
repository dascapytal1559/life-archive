// The gift cards module's command (README.md), `npm run module -- gift-cards <command> ...`: its one job's, the balance
// checker (jobs/balance-check/command.ts: check, status, install, uninstall). A module's command: sdk/command.ts first (the
// pinned Node, the settings), then the job's command, which imports the SDK for the rest.

import "life-archive/sdk/command.ts";

const command = process.argv.slice(2).find((word) => !word.startsWith("-"));
if (command === undefined || ["check", "status", "install", "uninstall"].includes(command)) await import("./jobs/balance-check/command.ts");
else {
  console.error("usage: npm run module -- gift-cards [check [--card <id>] [--look <merchant>] | status | install [--dry-run] | uninstall]");
  process.exitCode = 2;
}
