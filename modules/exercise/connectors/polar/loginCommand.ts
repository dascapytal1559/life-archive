// The terminal's side of `npm run module -- exercise polar login` (login.ts): its questions asked at the terminal (a secret
// unseen), Polar's page opened with macOS's `open` (../terminal.ts), and the Keychain the login one.

import { Effect } from "effect";
import { runMain } from "life-archive/sdk/server.ts";
import { askAtTerminal, openInBrowser } from "../terminal.ts";
import { polarLogin } from "./login.ts";
import { keychainSecrets } from "./secrets.ts";
import { settingsFile } from "./settings.ts";

export async function polarLoginCommand(dataDir: string, { newClient }: { newClient: boolean }): Promise<void> {
  const outcome = await runMain(
    polarLogin({
      secrets: keychainSecrets(),
      settingsFile: settingsFile(dataDir),
      ask: askAtTerminal,
      open: openInBrowser,
      log: (line) => console.log(line),
      newClient,
    }).pipe(Effect.result),
  );
  if (outcome?._tag === "Failure") throw new Error(`Polar is not connected: ${outcome.failure.message}`);
}
