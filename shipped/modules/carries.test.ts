// What each first-party module carries in its own folder (docs/modules.md's "What a module carries"): what it needs to
// pass with the core and no other module, held here to the root's. Its licence and the Node it runs on are the root's,
// byte for byte; its compiler and test settings are the few lines the join writes (tools/module/link.ts); its
// .gitignore leaves out what an install leaves in its folder, and the root's names nothing inside a module's folder;
// and, when it lists packages and is one of the root's workspaces, its own lockfile is what the root's lockfile gives
// for it (tools/checks/moduleLock.ts), which npm makes offline, in a temporary folder, for each of them.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO } from "../../server/dataHome.ts";
import { NODE_VERSION_FILE, TEMPLATE_DIR } from "../../server/manager/new.ts";
import { firstPartyModules, MODULES_DIR } from "../../server/modules/installed.ts";
import { LOCKFILE } from "../../tools/checks/lockfile.ts";
import { listsPackages, lockHeldToRoot, moduleLockText, WRITE_LOCKS, type PackageJson } from "../../tools/checks/moduleLock.ts";
import { SETTINGS_FILES } from "../../tools/module/link.ts";
import { LICENSE_FIELD, LICENSE_FILE } from "../../tools/module/carries.ts";

const GITIGNORE = ".gitignore";

const atRoot = (file: string): string => readFileSync(join(REPO, file), "utf8");
const folderOf = (id: string): string => join(REPO, MODULES_DIR, id);
const own = (id: string, file: string): string | null => (existsSync(join(folderOf(id), file)) ? readFileSync(join(folderOf(id), file), "utf8") : null);
const lines = (text: string): string[] => text.split("\n").filter((line) => line !== "");

const HELD = firstPartyModules();
/** Of those held, the ones whose lockfile is held to the root's: each that lists no package, or is one of the root's workspaces. */
const LOCK_HELD = HELD.filter((id) => lockHeldToRoot(id, own(id, "package.json")!));

describe("what each first-party module carries in its own folder", () => {
  const WHAT = "carries its licence, the Node it runs on, its settings, its .gitignore and its lockfile";
  for (const id of HELD.filter((id) => !LOCK_HELD.includes(id))) it.skip(`its own lockfile as the root's lockfile gives it: not held for ${id}, which lists packages and is no workspace of the root, so it keeps its own`, () => {});

  it.each(HELD)("%s: the root's licence, byte for byte, and its name in its package.json, after its version", (id) => {
    expect(own(id, LICENSE_FILE), `${MODULES_DIR}/${id}/${LICENSE_FILE} is the root's ${LICENSE_FILE}, copied`).toBe(atRoot(LICENSE_FILE));
    const written = JSON.parse(own(id, "package.json")!) as PackageJson;
    expect(written.license).toBe(LICENSE_FIELD);
    const keys = Object.keys(written);
    expect(keys[keys.indexOf("version") + 1]).toBe("license");
  });

  it.each(HELD)("%s: the Node the root runs on, byte for byte", (id) => {
    expect(own(id, NODE_VERSION_FILE), `${MODULES_DIR}/${id}/${NODE_VERSION_FILE} is the root's ${NODE_VERSION_FILE}, copied`).toBe(atRoot(NODE_VERSION_FILE));
  });

  it.each(HELD)("%s: its compiler and test settings, as the join writes them for a module that has none", (id) => {
    for (const [name, text] of Object.entries(SETTINGS_FILES)) expect(own(id, name), `${MODULES_DIR}/${id}/${name}`).toBe(text);
  });

  it.each(HELD)("%s: a .gitignore that leaves out what an install leaves in its folder, as the template's does", (id) => {
    const template = lines(atRoot(join(TEMPLATE_DIR, GITIGNORE)));
    expect(template).toContain("node_modules/");
    expect(lines(own(id, GITIGNORE) ?? "").slice(0, template.length)).toEqual(template);
  });

  it("leave the root's .gitignore naming nothing inside a module's folder: what is one module's to leave out is in its own", () => {
    // A line that tracks a module whole (!/modules/<id>/) names the folder; one that reaches into it names more after it.
    const reaching = lines(atRoot(GITIGNORE)).filter((line) => new RegExp(`^!?/?${MODULES_DIR}/[^/*]+/.+`).test(line));
    expect(reaching).toEqual([]);
  });

  it.each(LOCK_HELD)(
    "%s: its own lockfile when it lists packages, as the root's lockfile gives it, and none when it lists none",
    (id) => {
      const packageJson = own(id, "package.json")!;
      const file = `${MODULES_DIR}/${id}/${LOCKFILE}`;
      const again = `run ${WRITE_LOCKS}, which writes every module's again from the root's, and commit what it writes`;
      if (!listsPackages(JSON.parse(packageJson) as PackageJson)) {
        expect(own(id, LOCKFILE), `${file} is there, and ${id} lists no package: ${again}`).toBeNull();
        return;
      }
      const given = moduleLockText(id, packageJson, atRoot(LOCKFILE));
      expect(own(id, LOCKFILE) === given, `${file} is ${own(id, LOCKFILE) === null ? "not there" : "not what the root's lockfile gives for it"}: ${again}`).toBe(true);
    },
    120_000,
  );
});
