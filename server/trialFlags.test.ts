// Each of the core's commands that offers --dry-run to some of its words refuses it for any other (trialFlags.ts), and
// each that runs a trial, its own or a module's, refuses a trial flag npm kept to itself, so none does its work for real
// where only a trial was asked for. Asked with a word none has: a real one, `uninstall` say,
// would act on this machine if its command failed to refuse. The modules' commands are
// shipped/server/trialFlags.test.ts's, and the archive's own (`npm run archive`) archive/cli.test.ts's.

import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { runOnSettings } from "./fixtures/entryPoints.ts";

const folder = mkdtempSync(join(tmpdir(), "life-archive-trial-flags-"));
const settings = join(folder, "settings.json");
writeFileSync(settings, "{}");

afterAll(() => rmSync(folder, { recursive: true, force: true }));

it.each(["server/keep-running.ts", "server/nas-backup.ts", "server/iphone/cli.ts", "tools/followMain/cli.ts"])("%s refuses --dry-run for a word that takes none", (file) => {
  const ran = runOnSettings(file, folder, settings, ["no-such-command", "--dry-run"]);
  expect(ran.stderr).toContain("no-such-command takes no --dry-run, so nothing was done");
  expect(ran.status).toBe(1);
  expect(readdirSync(folder)).toEqual(["settings.json"]);
});

// Found on 1 January 2027: `npm run archive disable whatsapp-db --dry-run`, without npm's own `--`, switched the
// connector off. npm 11 hands such a flag on as npm_config_<flag>, "true" or the value written after an `=`.
it.each([
  ["archive", "server/archive/cli.ts", "--dry-run", { npm_config_dry_run: "true" }],
  ["module", "server/moduleCommand.ts", "--dry-run", { npm_config_dry_run: "true" }],
  ["module", "server/moduleCommand.ts", "--core", { npm_config_core: "/pond/trial.sqlite" }],
  ["module", "server/moduleCommand.ts", "--rehearse", { npm_config_rehearse: "true" }],
  ["nas-backup", "server/nas-backup.ts", "--dry-run", { npm_config_dry_run: "true" }],
  ["keep-running", "server/keep-running.ts", "--dry-run", { npm_config_dry_run: "true" }],
  ["iphone", "server/iphone/cli.ts", "--dry-run", { npm_config_dry_run: "true" }],
  ["follow-main", "tools/followMain/cli.ts", "--dry-run", { npm_config_dry_run: "true" }],
])("npm run %s (%s) refuses a %s npm kept to itself, and says how to type it", (command, file, flag, env) => {
  const ran = runOnSettings(file, folder, settings, ["no-such-command"], env);
  expect(ran.stderr).toContain(`npm kept ${flag} to itself, so nothing was done`);
  expect(ran.stderr).toContain(`npm run ${command} -- ... ${flag}`);
  expect(ran.status).toBe(1);
  expect(readdirSync(folder)).toEqual(["settings.json"]);
});
