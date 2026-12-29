// The terminal's side of `npm run module -- exercise garmin setup` (setup.ts): the key asked for unseen, Garmin Connect's key
// page opened in the browser (../terminal.ts), and the Keychain the login one.

import { Effect } from "effect";
import { runMain } from "life-archive/sdk/server.ts";
import { askAtTerminal, openInBrowser } from "../terminal.ts";
import { keychainSecrets } from "./secrets.ts";
import { settingsFile } from "./settings.ts";
import { garminSetup } from "./setup.ts";

export async function garminSetupCommand(dataDir: string, { replace }: { replace: boolean }): Promise<void> {
  const outcome = await runMain(
    garminSetup({
      secrets: keychainSecrets(),
      settingsFile: settingsFile(dataDir),
      ask: askAtTerminal,
      open: openInBrowser,
      log: (line) => console.log(line),
      replace,
    }).pipe(Effect.result),
  );
  if (outcome?._tag === "Failure") throw new Error(`Garmin is not connected: ${outcome.failure.message}`);
}
