// `npm run check-data` (check-data.ts) judges the modules' claims as the server does (server/modules/claims.ts): one
// that claims what the life archive itself or an earlier module holds is said once, on standard error, and is not
// checked, which counts as a module broken does (exit 2), the others checked as before. On a made-up archive with the
// made-up modules alone: the garden, and a pond that names the core's `import`.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CORE_FILE, openCore } from "./archive/coreDb.ts";
import { REPO } from "./dataHome.ts";
import { gardenEnv, installGarden } from "./fixtures/garden.ts";

const folder = mkdtempSync(join(tmpdir(), "life-archive-check-data-"));
const archive = join(folder, "archive");
const modules = join(folder, "modules");

beforeAll(async () => {
  await installGarden(modules);
  const pond = join(modules, "pond");
  mkdirSync(pond);
  writeFileSync(join(pond, "package.json"), JSON.stringify({ name: "life-archive-pond", private: true, lifeArchive: true }));
  writeFileSync(join(pond, "module.ts"), `export default { id: "pond", commands: { names: ["import"], run: async () => {} }, checkData: () => ["the pond's own check ran"] };\n`);
  mkdirSync(archive);
  openCore(join(archive, CORE_FILE)).close();
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe("check-data", () => {
  it("says a module refused for its claims once, checks the rest, and fails as for a module broken", () => {
    const ran = spawnSync(process.execPath, ["--no-warnings", join(REPO, "server/check-data.ts"), archive], {
      cwd: folder,
      encoding: "utf8",
      input: "",
      timeout: 60_000,
      env: { LIFE_ARCHIVE_URL: "http://127.0.0.1:1", PATH: "", HOME: folder, ...gardenEnv(modules) },
    });
    expect(ran.stderr).toBe("The module pond claims the command import, which the life archive itself holds, so its data is not checked.\n");
    expect(ran.stdout).toBe(`Checked nothing in ${archive}: nothing to fix in what was checked; broken, so not checked: pond.\n`);
    expect(ran.status).toBe(2);
  });
});
