// npm run testing-data -- <dir>: builds a complete testing data folder from the synthetic samples, so the app and the
// archive can be tried and developed without touching real data:
//
//   npm run testing-data -- /tmp/life-archive-testing
//   LIFE_ARCHIVE_DATA=/tmp/life-archive-testing LIFE_ARCHIVE_URL=http://127.0.0.1:4651 npm start
//
// Every installed module's made-up data (its fixtures, sdk/server.ts): friend map's sample Messenger export, imported,
// and its sample people, named and tagged, for friend-map's page at /life-archive/pages/friend-map/ and its tables; health's made-up
// results, for the viewer's Medical record page; made-up Polar workouts, the exercise module's, some in the weeks to today, for
// the Fitness page, and a weekly zone 2 target of 300 minutes; a made-up rituals store, the rituals
// module's, for its two tabs and the calendar, whose workouts join the Fitness page, so it never meets the real rituals;
// the inspirations module's made-up inspirations, for its Inspirations page; and the AI usage module's T3 Code usage
// records and limit readings, for its AI usage page. The core writes none of its own.
//
// With --crowd, friend map's folder instead holds a made-up crowd of about 120 people over two and a half years
// (its fixtures/crowd.ts), for the map views, with their calls for the viewer's Calls tab and hangouts for its Hangouts
// tab, and the AI usage module's made-up LLM sessions for the LLM tab and the warehouse's tables; --months=3 beside it keeps the crowd's messages to its last three months, for
// a test that needs every table filled and no long history (made in a little over a third of the processor time). With --long, a made-up
// history of about 700 people from 2008, most of them last spoken with years ago, for trying the map on a long history.

import "./onTestingFolder.ts";
import "./onTestingSettings.ts";
import "../onSettings.ts";
import { copyFile, mkdir, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { Archive } from "../archive/index.ts";
import { TESTING_MARK } from "../dataHome.ts";
import { absentLine } from "../modules/installed.ts";
import { loadModules } from "../modules/loader.ts";
import { buildModuleServices } from "../modules/running.ts";
import { closeModuleStores, openModuleStores } from "../modules/store.ts";
import { SETTINGS_FILE } from "../settings.ts";
import { TESTING_SETTINGS } from "./onTestingSettings.ts";

const long = process.argv.includes("--long");
const crowd = long ? "long" : process.argv.includes("--crowd") ? "crowd" : undefined;
const monthsArg = process.argv.find((arg) => arg.startsWith("--months="))?.slice("--months=".length);
const months = monthsArg === undefined ? undefined : Number(monthsArg);
const target = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
if (!target || (months !== undefined && (crowd !== "crowd" || !Number.isInteger(months) || months < 1))) {
  console.error("Usage: npm run testing-data -- <new directory> [--crowd [--months=<whole number>] | --long]");
  process.exit(1);
}
const dataDir = resolve(target);
await mkdir(dataDir, { recursive: true });
if ((await readdir(dataDir)).length > 0) {
  console.error(`${dataDir} is not empty; give a new directory.`);
  process.exit(1);
}
// The mark that all of it is made up (dataHome.ts's TESTING_MARK), first, so the folder is never without it.
await writeFile(join(dataDir, TESTING_MARK), `${JSON.stringify({ madeUpBy: "npm run testing-data", why: "every name and value in this folder is made up" }, null, 2)}\n`);
// Every installed module's made-up data, switched off or not, each with its database open (into which it writes): a
// testing folder has everything to try.
await copyFile(TESTING_SETTINGS, join(dataDir, SETTINGS_FILE));
const stores = openModuleStores(await loadModules({ all: true }), dataDir);
for (const broken of stores.broken) console.error(`Module ${broken.id} is broken, so it writes no made-up data: ${broken.problem}`);
const fixtures = stores.on.flatMap((m) => (m.definition.fixtures ? [{ fixture: m.definition.fixtures, store: { folder: dataDir, ...(m.db ? { db: m.db } : {}) } }] : []));
for (const { fixture, store } of fixtures) await fixture.write(dataDir, store, { crowd, months });
const madeUp = fixtures.map((f) => f.fixture.what);
// The pages of their own the modules serve (their `page`: friend map's, the one today), each said by its module's name.
const pages = stores.on.flatMap((m) => (m.definition.page ? [`${m.name ?? m.id}'s page at ${m.definition.page.path}/`] : []));
/** "a", "a and b", "a, b and c". */
const listed = (items: readonly string[]): string => (items.length === 1 ? items[0]! : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

// Only the modules' answers for their calendar rows and their services are asked for (compose.ts's Composing): the
// calendar, and what the modules settle through the services, is all this builds.
const archive = await Archive.open(dataDir, { stores, hooks: ["events", "services"] });
try {
  // What a module writes from the others' made-up data (its fixtures' `settle`), through the services they offer, built
  // as the server builds them.
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const built = yield* buildModuleServices(archive.modules);
        for (const m of built.on) {
          const settle = m.definition.fixtures?.settle;
          if (settle) yield* settle(m.context as never).pipe(Effect.provideContext(built.services));
        }
      }),
    ),
  );
  // The made-up data went in beside the host's imports and the changesets, which push to the calendar: build it whole, every module's rows with it.
  archive.calendar.rebuild();
  console.log(`${crowd ? "Crowd data" : "Testing data"} folder ready: ${dataDir}`);
  if (madeUp.length > 0) console.log(`With ${listed(madeUp)}.`);
  console.log(`Run the archive's server on it with: LIFE_ARCHIVE_DATA=${dataDir} LIFE_ARCHIVE_URL=http://127.0.0.1:4651 npm start${pages.length > 0 ? ` (${listed(pages)} of it)` : ""}`);
  // A first-party module that is not in this checkout wrote no made-up data: said, never passed over.
  const absent = absentLine();
  if (absent !== null) console.error(absent);
} finally {
  archive.close();
  closeModuleStores(stores);
}
