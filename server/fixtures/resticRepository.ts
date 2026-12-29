// A restic repository for a test, as the NAS's would be but cheap to use (resticKey.ts): made once with `restic init`,
// its key rewritten cheap, then copied for each test that asks, with its made-up password in a file beside it. Each
// restic command on it then costs about a hundredth of a CPU-second for its key where a calibrated key costs about half
// (the backups' tests run some 700), and no test pays for an init. The one it is copied from is made once for the
// whole test run, in the run's folder (testRun.ts), since an init alone is some three CPU-seconds and eight test files
// ask; outside a run, once in the process, removed as it ends. A test of what init itself does runs it
// (nasBackup.test.ts's).

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdtemp, writeFile } from "node:fs/promises";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { cheapenKey } from "./resticKey.ts";
import { sharedOnce } from "./testRun.ts";

/** The made-up password of every repository made here. */
export const TEST_REPOSITORY_PASSWORD = "made-up password of a test's repository";

const templates = new Map<string, Promise<string>>();

/** A template made by `restic` in `folder`: its repository, its key rewritten cheap, and the password beside it. */
async function makeTemplate(restic: string, folder: string): Promise<void> {
  await writeFile(join(folder, "password"), TEST_REPOSITORY_PASSWORD);
  // restic alone, with none of the machine's RESTIC_ variables, which would name another repository or password.
  const env = { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? folder, TMPDIR: tmpdir() };
  await promisify(execFile)(restic, ["init", "--no-cache", "--repo", join(folder, "repo"), "--password-file", join(folder, "password")], { env });
  cheapenKey(join(folder, "repo"), TEST_REPOSITORY_PASSWORD);
}

/**
 * The template for `restic`: the test run's (made by the first of its workers to ask), or, outside a run, this
 * process's, made at the first ask and removed as the process ends.
 */
function template(restic: string): Promise<string> {
  let made = templates.get(restic);
  if (made === undefined) {
    made = (async () => {
      const shared = await sharedOnce(`restic-template-${createHash("sha256").update(restic).digest("hex").slice(0, 16)}`, (folder) => makeTemplate(restic, folder));
      if (shared !== null) return shared;
      const folder = await mkdtemp(join(tmpdir(), "life-archive-restic-template-"));
      process.once("exit", () => rmSync(folder, { recursive: true, force: true }));
      await makeTemplate(restic, folder);
      return folder;
    })();
    templates.set(restic, made);
  }
  return made;
}

/** A new repository at `<into>/repo`, opened by the password in `<into>/password` (the layout the backups' tests use). */
export async function copyTestRepository(restic: string, into: string): Promise<void> {
  const from = await template(restic);
  await cp(join(from, "repo"), join(into, "repo"), { recursive: true });
  await cp(join(from, "password"), join(into, "password"));
}
