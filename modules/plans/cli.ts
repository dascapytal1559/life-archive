// The plans module's command (README.md):
//
//   npm run module -- plans connect [<address>] [--client <file>]
//                                        sign in to a Google account's calendars, to read them and add events to them:
//                                        opens Google's page in the browser; --client names the JSON Google gave for
//                                        the OAuth client, needed the first time
//   npm run module -- plans status       the accounts signed in to, whether each allows adding events (Google is
//                                        asked), and what is kept of each
//   npm run module -- plans disconnect <address>
//                                        forgets an account's sign-in; its plans stay
//
// A module's command: sdk/command.ts first, then the SDK for the rest.

import { DATA_OPTION } from "life-archive/sdk/command.ts";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { archiveFolder, Effect, expandHome, readOnlyAddress, runMain, signInsPlace } from "life-archive/sdk/server.ts";
import { EVENTS, GoogleCalendarApi } from "./connectors/google-calendar/api.ts";
import { clientOf, connect } from "./connectors/google-calendar/connect.ts";
import { accountAddress, keychainSignIns } from "./connectors/google-calendar/signIns.ts";
import { PLANS_DB } from "./server/db.ts";
import { PLANS } from "./wire.ts";

const USAGE = "Usage: npm run module -- plans connect [<address>] [--client <file>] | status | disconnect <address>";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { ...DATA_OPTION, client: { type: "string" } } });
const [command, address] = positionals;

try {
  if (process.platform !== "darwin" && command !== undefined && command !== "help") throw new Error("the calendars' sign-ins are kept in the macOS Keychain, so this command runs on a Mac");
  if (command === "connect") await signIn();
  else if (command === "status") await status();
  else if (command === "disconnect" && address) await disconnect(address);
  else {
    console.log(USAGE);
    if (command !== undefined && command !== "help") process.exitCode = 1;
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}

/** Runs `work`, its failure's words thrown. */
async function done<A>(work: Effect.Effect<A, { message: string }>): Promise<A> {
  const outcome = await runMain(work.pipe(Effect.result));
  if (!outcome) throw new Error("stopped");
  if (outcome._tag === "Failure") throw new Error(outcome.failure.message);
  return outcome.success;
}

async function signIn(): Promise<void> {
  const client = values.client === undefined ? null : clientOf(await readFile(expandHome(values.client), "utf8"));
  await done(connect({ signIns: keychainSignIns(), address: address ?? null, client, open: (url) => Effect.sync(() => void execFile("/usr/bin/open", [url], () => {})), log: (line) => console.log(line) }));
  if (client) console.log(`The client is in ${signInsPlace()} too, so the JSON file can be deleted.`);
  console.log("Next: npm run archive -- enable google-calendar, which reads every calendar you own and keeps up from then on.");
}

async function status(): Promise<void> {
  const signIns = keychainSignIns();
  const accounts = await done(signIns.accounts);
  console.log(accounts.length === 0 ? "No Google account is signed in to: npm run module -- plans connect" : `Signed in to: ${accounts.join(", ")}`);
  for (const account of accounts) {
    const signedIn = await done(signIns.account(account));
    if (!signedIn) continue;
    const scopes = await runMain(new GoogleCalendarApi(signedIn).scopes.pipe(Effect.result));
    const said = !scopes || scopes._tag === "Failure"
      ? `Google did not take the sign-in (${scopes?._tag === "Failure" ? scopes.failure.message : "stopped"}): npm run module -- plans connect ${account}`
      : scopes.success.includes(EVENTS) ? "reads its calendars, and adds events" : `reads its calendars alone; to add events too: npm run module -- plans connect ${account}`;
    console.log(`${account}: ${said}`);
  }
  const file = join(archiveFolder(), "modules", PLANS, PLANS_DB);
  if (!existsSync(file)) return console.log("Nothing is kept yet.");
  const db = new DatabaseSync(readOnlyAddress(file), { readOnly: true });
  try {
    const rows = db.prepare("SELECT account, count(*) AS plans, sum(gone) AS gone FROM plan GROUP BY account ORDER BY account").all() as Array<{ account: string; plans: number; gone: number }>;
    for (const row of rows) console.log(`${row.account}: ${row.plans - row.gone} plans kept (${row.gone} cancelled since)`);
    const places = (db.prepare("SELECT count(*) AS n FROM place").get() as { n: number }).n;
    console.log(`${places} ${places === 1 ? "place" : "places"} taught by name.`);
  } finally {
    db.close();
  }
}

async function disconnect(named: string): Promise<void> {
  const account = accountAddress(named);
  if (account === null) throw new Error("that is not an email address");
  await done(keychainSignIns().removeAccount(account));
  console.log(`Forgot the sign-in to ${account}; its plans stay. To take the access back from Google too: https://myaccount.google.com/connections`);
}
