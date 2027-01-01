// The balance checker's command (the module's cli.ts hands it `npm run module -- gift-cards ...`;
// jobs/balance-check/README.md):
//
//   check [--card <id>]       a pass (pass.ts), as launchd's every 15 minutes: the vault asked which cards are due, one
//                             checked on the export browser within the budget, then a few merchants' logos looked up
//                             and sent to the vault (logos.ts). With --card, that card whether or not it is due (the
//                             daily rule waived, the site's budget kept) and no logos, and the answer page's words
//                             shown with every card number taken out
//   check --look <merchant>   the merchant's page opened and its boxes and buttons listed, nothing typed: what a recipe
//                             for it would find
//   status                    the budget: which sites rest, how many checks this hour, which cards it has told of
//   install [--dry-run]       writes the launchd agent (local.life-archive-gift-card-balance, every 15 minutes) with its launcher
//   uninstall                 unloads and deletes them; the state stays

import { DATA_OPTION, onlyFor } from "life-archive/sdk/command.ts";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  archiveFolder, CORE_FILE, driveExportBrowserPage, Effect, envSetting, exportBrowser, exportBrowserClients, exportBrowserOwnerStop, installLaunchAgent, jobNode, localTime, LOG_FOLDER, notifierLayer, removeLaunchAgent, REPO, runArchiveFolder, runMain, whileArchiveOpen, runPromise, takeExportBrowser, tickExportBrowserBox,
} from "life-archive/sdk/server.ts";
import { PER_HOUR } from "./budget.ts";
import { FORM_WAIT_MS, pageLine, PUZZLE_WAIT_MS } from "./check.ts";
import { logoRound } from "./logos.ts";
import { buildLauncher, LAUNCHER, plist } from "./live.ts";
import { HOLD_WAIT_SECONDS, pass } from "./pass.ts";
import { addressOf, recipeFor } from "./recipes.ts";
import { LAUNCHD_LABEL, readState, stateFile } from "./state.ts";
import { vaultAt } from "./vault.ts";

const LOG_FILE = join(LOG_FOLDER, "gift-card-balance.log");
const TITLE = "Life archive: gift card balances";
/** The job's name in the export browser's hold and its notes. */
const JOB = "the gift card balance check";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { ...DATA_OPTION, card: { type: "string" }, look: { type: "string" }, "dry-run": { type: "boolean" } } });
const command = positionals[0] ?? "check";
const dryRun = values["dry-run"] ?? false;
onlyFor(["install"], "--dry-run", values["dry-run"], command);

const log = (line: string): void => console.log(`${localTime(new Date())} ${line}`);
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

function vault() {
  const address = envSetting("GIFT_CARDS_URL");
  if (!address) throw new Error("GIFT_CARDS_URL is not set (the vault's address, in .env.local)");
  return vaultAt(address);
}

/** The export browser taken for the scope, its hold waited for HOLD_WAIT_SECONDS. */
const taken = (dataDir: string) => takeExportBrowser(exportBrowser(dataDir), { job: JOB, waitSeconds: HOLD_WAIT_SECONDS, log });

const check = Effect.gen(function* () {
  const dataDir = values.card || values.look ? archiveFolder() : runArchiveFolder({ job: "gift-card-balance", title: TITLE, log });
  const browser = exportBrowser(dataDir);
  if (values.look) return yield* look(dataDir, values.look);
  const result = yield* pass({
    dataDir,
    vault: vault(),
    now: Date.now,
    log,
    card: values.card,
    port: browser.port,
    take: taken(dataDir),
    drive: (port) => driveExportBrowserPage(port, 30_000),
    newId: () => `check-${randomUUID()}`,
    tools: (recipe, page, personIsHere) => ({
      page,
      alone: async () => {
        const clients = await exportBrowserClients(browser.port);
        // Its own connection must be seen, or the check is not trusted to see another's.
        return clients.some((one) => one.pid === process.pid) && clients.every((one) => one.pid === process.pid);
      },
      tick: () => tickExportBrowserBox(browser.port, { address: new URL(recipe.origin).hostname, connectMs: 30_000 }),
      sleep,
      now: Date.now,
      askPuzzle: personIsHere
        ? (solved) =>
            runPromise(
              exportBrowserOwnerStop({
                browser, targetId: page.targetId, sites: [{ name: recipe.site, origins: [recipe.origin], domains: [] }], where: page.where, until: Date.now() + PUZZLE_WAIT_MS, say: log,
                look: async () => ((await solved()) ? null : "puzzle"),
                // The check goes on in this tab, where a puzzle's answer may have been typed, and closes it at its end.
                typing: null,
              }).pipe(Effect.map((end) => end.finished), Effect.provide(notifierLayer(() => {}, TITLE))),
            )
        : null,
      show: values.card ? (words) => console.log(`The answer page, with card numbers taken out:\n${words}`) : undefined,
      log,
    }),
  }).pipe(Effect.provide(notifierLayer(log, TITLE)));
  log(result.did);
  if (result.did.startsWith("ERROR")) process.exitCode = 1;
  if (!values.card) log(yield* Effect.promise(() => logoRound(vault()).catch((error: Error) => `logos: ${error.message}`)));
});

/** A merchant's page opened and its form listed, nothing typed. */
const look = (dataDir: string, merchant: string) =>
  Effect.scoped(Effect.gen(function* () {
    const registry = yield* Effect.promise(() => vault().merchants());
    const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
    const row = registry.find((one) => one.id === merchant || one.names.some((name) => plain(name) === plain(merchant)));
    if (!row?.page) return log(`${merchant}: the registry has no page for it`);
    const recipe = recipeFor(row.id);
    const address = recipe ? addressOf(recipe) : row.page;
    yield* taken(dataDir);
    const page = yield* Effect.promise(() => driveExportBrowserPage(exportBrowser(dataDir).port, 30_000));
    yield* Effect.addFinalizer(() => Effect.promise(() => page.close()));
    yield* Effect.promise(async () => {
      await page.open(address, FORM_WAIT_MS);
      // The form is waited for as a check waits, past a bot check's own pause.
      for (let waited = 0; waited < FORM_WAIT_MS && (await page.shown()).boxes.length === 0; waited += 1000) await sleep(1000);
      const shown = await page.shown();
      log(`${row.id}: ${pageLine(page.place(), shown, await page.robotBox())}; ${recipe ? "a recipe exists for it" : "no recipe yet"}`);
    });
  }));

async function status(): Promise<void> {
  const dataDir = archiveFolder();
  const state = await readState(dataDir);
  console.log(`State ${stateFile(dataDir)}.`);
  for (const [site, one] of Object.entries(state.sites)) {
    const hour = one.attempts.filter((at) => Date.now() - at < 3_600_000).length;
    console.log(`${site}: ${hour} of ${PER_HOUR} checks this hour; ${one.pausedUntil !== null && one.pausedUntil > Date.now() ? `resting until ${new Date(one.pausedUntil).toISOString()}` : "not resting"}; ${one.errors} system errors in a row.`);
  }
  console.log(`${Object.keys(state.cards).length} cards checked so far; ${state.noted.length} told of as not checkable; ${state.pending.length} outcomes waiting to reach the vault.`);
}

async function install(): Promise<void> {
  const dataDir = archiveFolder();
  if (!existsSync(join(dataDir, CORE_FILE))) throw new Error(`there is no ${CORE_FILE} in ${dataDir}: install from the checkout whose archive keeps the vault's address`);
  const text = plist({ node: jobNode(), repo: REPO.replace(/\/$/, ""), logFile: LOG_FILE });
  if (dryRun) return console.log(`Would build ${LAUNCHER} and write ~/Library/LaunchAgents/${LAUNCHD_LABEL}.plist:\n${text}`);
  await buildLauncher();
  const file = await installLaunchAgent(LAUNCHD_LABEL, text);
  console.log(`Wrote ${file} and loaded it: every 15 minutes it checks at most one due card, logging to ${LOG_FILE}. It needs no permission of its own.`);
}

async function uninstall(): Promise<void> {
  const had = await removeLaunchAgent(LAUNCHD_LABEL);
  console.log(`${had ? "Unloaded and deleted" : "There was no"} ~/Library/LaunchAgents/${LAUNCHD_LABEL}.plist; deleted ${LAUNCHER}. Its state (${stateFile(archiveFolder())}) stays.`);
}

const program = Effect.gen(function* () {
  const plain = (work: () => Promise<void>) => Effect.tryPromise({ try: work, catch: (error) => error as Error });
  if (command === "check") yield* check;
  else if (command === "status") yield* plain(status);
  else if (command === "install") yield* plain(install);
  else if (command === "uninstall") yield* plain(uninstall);
  else return yield* Effect.fail(new Error(`unknown command ${command}: check, status, install or uninstall`));
}).pipe(
  Effect.catch((error) =>
    Effect.sync(() => {
      log(`ERROR ${error.message}`);
      process.exitCode = 1;
    })),
);

await runMain(whileArchiveOpen(program));
