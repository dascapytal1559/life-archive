// The purchases' commands, the owner's own (the README's "The Link connection"):
//
//   npm run module -- purchases connect      connects the archive to his Link wallet: prints Link's page and the phrase
//                                            to confirm there, waits while he approves it (on app.link.com, with his
//                                            passkey), keeps the connection outside the archive's folder, and says his
//                                            wallet's facts (its currency, Link's own limits, his cards' brands). Asks
//                                            only his cards for spending, never his financial data: a connection
//                                            granted more is taken back at once. With one already kept it says so;
//                                            `--again` replaces it (the new one approved first, the old one then revoked)
//   npm run module -- purchases disconnect   revokes the connection at Link and forgets it
//   npm run module -- purchases status       whether the archive is connected, his rules (settings.json's purchases),
//                                            and, connected, his wallet's facts
//   npm run module -- purchases trail        the trail, line by line, and whether its hash chain holds
//   npm run module -- purchases trail repair --expect <line,...> --why "<what happened>"
//                                            acknowledges where the chain broke (an append cut short, a line changed),
//                                            exactly the lines `trail` showed him (--expect; when it breaks elsewhere
//                                            now, nothing is written), in a line of the trail's own, after which purchases_pay types cards again;
//                                            every line before still counts, and a later break needs its own repair
//
// Connecting and disconnecting go in the trail. The tokens are never printed. The archive's folder is found as every
// entry point finds it (the core's dataHome.ts, through the SDK); it never opens the archive's databases. A module's
// command: sdk/command.ts first (the pinned Node, the settings), then the SDK for the rest.

import { DATA_OPTION } from "life-archive/sdk/command.ts";
import { parseArgs } from "node:util";
import { archiveFolder, Effect } from "life-archive/sdk/server.ts";
import { purchaseRules } from "./settings.ts";
import { amountText } from "./server/calendar.ts";
import { awaitSignIn, beginSignIn, connectionFile, disconnect, keepConnection, readConnection, revoke } from "./server/link/connection.ts";
import { breaksSaid, readTrail, repairTrail, trailFile, writeTrail } from "./server/trail.ts";
import { linkWallet } from "./server/wallet.ts";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { ...DATA_OPTION, again: { type: "boolean" }, why: { type: "string" }, expect: { type: "string" } } });
const command = positionals[0] ?? "help";

try {
  if (command === "connect") await connect(values.again ?? false);
  else if (command === "disconnect") await disconnectNow();
  else if (command === "status") await status();
  else if (command === "trail" && positionals[1] === "repair") await repair(values.expect, values.why);
  else if (command === "trail" && positionals[1] === undefined) await trail();
  else {
    console.log('Usage: npm run module -- purchases connect [--again] | disconnect | status | trail | trail repair --expect <line,...> --why "<what happened>"');
    if (command !== "help") process.exitCode = 1;
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}

async function connect(again: boolean): Promise<void> {
  const folder = archiveFolder();
  const file = connectionFile();
  const before = await readConnection(file);
  if (before && !again) {
    console.log(`The archive is connected to his Link wallet since ${new Date(before.connected_at).toISOString()}. \`--again\` replaces the connection; \`disconnect\` revokes it.`);
    return;
  }
  const signIn = await beginSignIn();
  console.log(`Open ${signIn.url}`);
  console.log(`and approve the connection "Life archive" there, checking the phrase is: ${signIn.phrase}`);
  console.log(`(It runs out at ${new Date(signIn.expiresAt).toLocaleTimeString()}. Waiting...)`);
  const tokens = await awaitSignIn(signIn);
  await keepConnection(tokens, file);
  if (before) await revoke(before).catch((error: Error) => console.error(`The old connection could not be revoked at Link (${error.message}): revoke it in app.link.com's connected apps.`));
  await Effect.runPromise(writeTrail(folder, { event: "connected", ...(before ? { why: "replaced the connection before" } : {}) }));
  console.log(`Connected, kept in ${file}.`);
  await printFacts();
}

async function disconnectNow(): Promise<void> {
  const folder = archiveFolder();
  if (!(await disconnect())) {
    console.log("The archive holds no Link connection.");
    return;
  }
  await Effect.runPromise(writeTrail(folder, { event: "disconnected" }));
  console.log("Disconnected: the connection is revoked at Link and forgotten here.");
}

async function status(): Promise<void> {
  const rules = purchaseRules();
  console.log(
    rules.ceiling === null
      ? "His rules: no ceiling set, so nothing may be bought (settings.json's purchases.ceiling)."
      : `His rules: at most ${amountText(Math.round(rules.ceiling * 100), rules.currency)} a purchase, ${rules.dailyCount} a day, ${rules.laterCharges ? "bookings with later charges allowed" : "no later charges"}.`,
  );
  const tokens = await readConnection();
  if (!tokens) {
    console.log("Not connected to Link: `npm run module -- purchases connect`.");
    return;
  }
  console.log(`Connected to his Link wallet since ${new Date(tokens.connected_at).toISOString()}.`);
  await printFacts();
}

async function printFacts(): Promise<void> {
  const facts = await linkWallet().facts();
  const money = (minor: number | null) => (minor === null ? "none said" : amountText(minor, (facts.currency ?? "aud").toUpperCase()));
  console.log(`His wallet: ${facts.country ?? "no country"}, in ${(facts.currency ?? "no currency").toUpperCase()}; Link's own limits: ${money(facts.perPurchase)} a purchase, ${money(facts.dailyRemaining)} left today.`);
  console.log(`Cards: ${facts.cards.map((card) => `${card.brand ?? "a card"}${card.isDefault ? " (default, pays)" : ""}`).join(", ") || "none: he adds one at app.link.com/wallet"}.`);
  if (facts.identityCheck) console.log(`Link asks an identity check first (${facts.identityCheck.status})${facts.identityCheck.url ? `: ${facts.identityCheck.url}` : ""}.`);
}

async function trail(): Promise<void> {
  const folder = archiveFolder();
  const read = await readTrail(folder);
  const { lines, breaks } = read;
  for (const line of lines) {
    const money = line.amount !== undefined && line.currency ? ` ${amountText(line.amount, line.currency)}` : "";
    const breaks = line.breaks ? ` the break at line${line.breaks.length > 1 ? "s" : ""} ${line.breaks.join(", ")}` : "";
    console.log(`${line.at}  ${line.event}${breaks}${line.purchase !== undefined ? ` #${line.purchase}` : ""}${line.shop ? ` ${line.shop}` : ""}${money}${line.status ? ` (${line.status})` : ""}${line.page ? ` on ${line.page}` : ""}${line.why ? `: ${line.why}` : ""}`);
  }
  if (breaks.length > 0) {
    const them = breaks.length > 1 ? "them" : "it";
    console.log(`The chain breaks at ${breaksSaid(read)}. Once he has looked at ${them}, \`npm run module -- purchases trail repair --expect ${breaks.join(",")} --why "<what happened>"\` acknowledges ${breaks.length > 1 ? "every one" : "it"}, and cards are typed again.`);
    process.exitCode = 1;
  } else if (lines.length === 0) console.log(`The trail (${trailFile(folder)}) is empty.`);
  else console.log(`${lines.length} lines; the chain holds.`);
}

/** The breaks of the trail's chain he saw (`expect`, its lines as `trail` showed them) acknowledged (trail.ts's repairTrail), with his words for what happened. */
async function repair(expect: string | undefined, why: string | undefined): Promise<void> {
  const how = 'npm run module -- purchases trail repair --expect <line,...> --why "<what happened>" (`purchases trail` shows where it breaks, and the command with the lines it breaks at)';
  const seen = expect?.split(",").map((line) => line.trim()) ?? [];
  if (seen.length === 0 || seen.some((line) => !/^[1-9]\d*$/.test(line))) throw new Error(`Say which breaks he saw, the lines \`purchases trail\` showed: ${how}.`);
  if (!why?.trim()) throw new Error(`Say what happened: ${how}.`);
  const folder = archiveFolder();
  const breaks = await Effect.runPromise(repairTrail(folder, why.trim(), seen.map(Number)));
  if (breaks.length === 0) console.log("The chain holds: there is nothing to repair, and nothing was written.");
  else console.log(`Acknowledged the break at line${breaks.length > 1 ? "s" : ""} ${breaks.join(", ")} in a line of the trail's own: the chain holds from it on, every line before still counts, and cards are typed again. A later break needs a repair of its own.`);
}
