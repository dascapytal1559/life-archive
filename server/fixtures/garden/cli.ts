// The made-up module's own command, as a module's cli.ts is (npm run module -- <id>): sdk/command.ts first (the pinned
// Node, the archive's folder its --data names, the settings), then its own strict parseArgs, which takes --data too.
//   node server/fixtures/garden/cli.ts help [--data <folder>]

import { DATA_OPTION } from "../../../sdk/command.ts";
import { parseArgs } from "node:util";
import { settings } from "../../../sdk/server.ts";

const { positionals } = parseArgs({ allowPositionals: true, options: { ...DATA_OPTION } });
const command = positionals[0] ?? "help";

if (command === "zone") console.log(`The garden reckons its days in ${settings().timeZone}.`);
else if (command === "help") console.log("Usage: npm run garden -- zone    the time zone the made-up garden reckons its days in");
else {
  console.error(`garden: no command ${command}`);
  process.exit(1);
}
