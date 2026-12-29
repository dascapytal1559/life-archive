// The NAS backup's exclusions with the journal this repository ships: that the real journal, alone in a checkout of its
// own, leaves out of a snapshot nothing beyond the core's own, on or off and wherever its settings put the vault, so the
// vault goes in each night's snapshot (through its link, when it is one: the core's server/archive/nasBackup.test.ts
// follows a link on its own). How a module's folder kept elsewhere is left out is that file's too, on a made-up module.

import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { archiveExcludes } from "../../../server/archive/nasKept.ts";
import { REPO } from "../../../server/dataHome.ts";
import { loadSettings, SETTINGS_FILE } from "../../../server/settings.ts";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-nas-shipped-"));
});

afterEach(() => rm(root, { recursive: true, force: true }));

async function put(path: string, text: string, under: string): Promise<void> {
  await mkdir(join(under, path, ".."), { recursive: true });
  await writeFile(join(under, path), text);
}

describe("pieces", () => {
  it("leaves out nothing of the vault, with the journal on or off", async () => {
    // The real journal, alone in a checkout of its own, its package.json (and so its mark) its own.
    const checkout = join(root, "journal-checkout");
    const journal = join(REPO, "modules", "journal");
    await put("package.json", await readFile(join(journal, "package.json"), "utf8"), join(checkout, "modules", "journal"));
    await put("module.ts", `export { default } from ${JSON.stringify(pathToFileURL(join(journal, "module.ts")).href)};\n`, join(checkout, "modules", "journal"));
    const settingsOf = async (written: object) => {
      await writeFile(join(root, SETTINGS_FILE), JSON.stringify(written));
      return loadSettings(root, { root: checkout, env: {} });
    };
    // The export browser's folder, the module manager's lock and an atomic writer's temporary came after, and are left out whatever the journal does.
    const before = ["archive.sqlite*", "calendar.sqlite*", "core.sqlite*", "modules/*/*.sqlite*", "backups", "archive/.spool", "export-browser", ".module-manager-running", ".*.[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f].tmp"];
    expect(await archiveExcludes(await settingsOf({ modules: { journal: true } }), checkout)).toEqual(before);
    expect(await archiveExcludes(await settingsOf({ pages: "all", journal: { vault: { folder: "Notes/Vault" } } }), checkout)).toEqual(before);
    expect(await archiveExcludes(await settingsOf({ pages: "all", modules: { journal: false }, journal: { vault: { folder: "Notes/Vault" } } }), checkout)).toEqual(before);
    expect(await archiveExcludes(await settingsOf({ modules: { journal: false } }), checkout)).toEqual(before);
  });
});
