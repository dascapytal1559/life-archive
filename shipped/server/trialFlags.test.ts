// Each first-party module's command that offers a trial flag (--dry-run, --rehearse) to some of its words refuses it for
// any other (server/trialFlags.ts), so none does its work for real where only a trial was asked for. Asked with a word
// none has, or one that only reads: `nudge`, say, would act on this machine if its command failed to refuse. AI usage's
// is its own server/db.test.ts's, and the core's commands server/trialFlags.test.ts's.

import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { runOnSettings } from "../../server/fixtures/entryPoints.ts";

const folder = mkdtempSync(join(tmpdir(), "life-archive-trial-flags-shipped-"));
const settings = join(folder, "settings.json");
writeFileSync(settings, "{}");

afterAll(() => rmSync(folder, { recursive: true, force: true }));

it.each([
  ["modules/health/cli.ts", "no-such-command", "--dry-run"],
  ["modules/journal/cli.ts", "no-such-command", "--dry-run"],
  ["modules/reconcile/cli.ts", "no-such-command", "--dry-run"],
  ["modules/gift-cards/cli.ts", "status", "--dry-run"],
  ["modules/sleep/cli.ts", "eight-sleep", "no-such-command", "--dry-run"],
  ["modules/friend-map/jobs/mac-exports.ts", "no-such-command", "--dry-run"],
  ["modules/friend-map/jobs/site-host-exports.ts", "no-such-command", "--dry-run"],
  ["modules/friend-map/jobs/mac-exports.ts", "no-such-command", "--rehearse"],
  ["modules/friend-map/jobs/site-host-exports.ts", "no-such-command", "--rehearse"],
])("%s refuses %s %s", (file, ...args) => {
  const ran = runOnSettings(file, folder, settings, args);
  const [word, flag] = args.slice(-2);
  expect(ran.stderr).toContain(`${word} takes no ${flag}, so nothing was done`);
  expect(ran.status).toBe(1);
  expect(readdirSync(folder)).toEqual(["settings.json"]);
});
