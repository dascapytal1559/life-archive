// The files the life archive's own commands run, each by its full path: what starts one as a process of its own names
// it from here (the scheduled jobs' ArchiveCommands, jobs.ts; a module's job; a test that runs a command as its owner
// runs it). The SDK hands them on (sdk/server.ts what a module's code starts, sdk/testing.ts what only a test does), so
// a module never names a file of the core's by where its own folder sits, and runs the same kept under modules/ or in
// a folder of its own beside the checkout.

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// From this file's own path, as dataHome.ts's REPO is: a component's test (jsdom) has `new URL(…, import.meta.url)` rewritten.
const SERVER = dirname(fileURLToPath(import.meta.url));

/** `npm run archive`'s file (archive/cli.ts): `node --no-warnings ARCHIVE_COMMAND <command> …` runs the archive's command. */
export const ARCHIVE_COMMAND = join(SERVER, "archive", "cli.ts");

/** `npm run module`'s file (moduleCommand.ts): `node --no-warnings MODULE_COMMAND <id> …` runs a module's own command. */
export const MODULE_COMMAND = join(SERVER, "moduleCommand.ts");

/** `npm run check-data`'s file (check-data.ts): given an archive's folder, else the one named; it exits 1 with something to fix. */
export const CHECK_DATA_COMMAND = join(SERVER, "check-data.ts");

/** `npm start`'s file (main.ts): the archive's server, on the folder LIFE_ARCHIVE_DATA names at the address LIFE_ARCHIVE_URL names. */
export const SERVER_COMMAND = join(SERVER, "main.ts");

/** `npm run testing-data`'s file (fixtures/testing-data.ts): given a new folder, it builds every installed module's made-up data there. */
export const TESTING_DATA_COMMAND = join(SERVER, "fixtures", "testing-data.ts");

/**
 * The stand-in for the `codex` command (fixtures/fake-codex.ts), for a test of what asks a model: run with the folder
 * that steers it before Codex's own arguments, as CodexService's `command`, or behind a `codex` of a test's own on the PATH.
 */
export const FAKE_CODEX = join(SERVER, "fixtures", "fake-codex.ts");
