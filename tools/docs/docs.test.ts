// The documents written from the code (docs.ts): docs/privacy.md holds every rule of the privacy policy and every
// first-party module's lines, on a made-up checkout whose only module is the made-up one (server/fixtures/garden.ts);
// a module the checkout's .gitignore names is in them, whether its git tracks it or not, and a private one never. That this repository's documents are as its modules write
// them is shipped/tools/docs/docs.test.ts's.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ModulePrivacy } from "../../sdk/server.ts";
import { REPO } from "../../server/dataHome.ts";
import { installGardenIn } from "../../server/fixtures/garden.ts";
import { FIRST_PARTY_FILE, firstPartyText } from "../../server/modules/installed.ts";
import { FIRST_PARTY_ONLY, installedPrivacy } from "../../server/modules/loader.ts";
import { FORK_PRIVACY, PRIVACY, privacyWith, REPO_PRIVACY } from "../../server/privacy/policy.ts";
import { documentedPrivacy, unwrittenWhy, writtenDocs } from "./docs.ts";

/** A checkout of its own whose only module, first-party there, is the made-up one. */
let checkout: string;
let modules: ModulePrivacy[];
let WRITTEN_DOCS: Awaited<ReturnType<typeof writtenDocs>>;
beforeAll(async () => {
  checkout = mkdtempSync(join(tmpdir(), "life-archive-docs-garden-"));
  await installGardenIn(checkout);
  writeFileSync(join(checkout, FIRST_PARTY_FILE), firstPartyText(["garden"]));
  modules = await documentedPrivacy(checkout);
  WRITTEN_DOCS = await writtenDocs(checkout);
});
afterAll(() => rmSync(checkout, { recursive: true, force: true }));

describe("the documents written from the code", () => {
  it("docs/privacy.md holds every rule of every tier and layer, and each module's lines", () => {
    const text = WRITTEN_DOCS.find((d) => d.file === "docs/privacy.md")!.text(modules);
    for (const layer of [PRIVACY.sensitive, PRIVACY.personal, PRIVACY.open, REPO_PRIVACY, FORK_PRIVACY]) {
      expect(text).toContain(`## ${layer.title}`);
      expect(text).toContain(layer.rule);
    }
    for (const { what } of [...REPO_PRIVACY.never, ...FORK_PRIVACY.never]) expect(text).toContain(what);
    expect(modules.length).toBeGreaterThan(0);
    const lines = (m: ModulePrivacy) => [...(m.sensitive ?? []), ...(m.sensitiveGuards ?? []), ...(m.personal ?? []), ...(m.heldBack ?? []), ...(m.open ?? []), ...(m.guards ?? [])];
    for (const line of modules.flatMap(lines)) expect(text).toContain(`- ${line}`);
    const tiers = privacyWith(modules);
    expect(tiers.sensitive.holds!.length).toBe((PRIVACY.sensitive.holds?.length ?? 0) + modules.flatMap((m) => m.sensitive ?? []).length);
    expect(tiers.personal.holds!.length).toBe((PRIVACY.personal.holds?.length ?? 0) + modules.flatMap((m) => m.personal ?? []).length);
    expect(tiers.open.heldBack.length).toBe(PRIVACY.open.heldBack.length + modules.flatMap((m) => m.heldBack ?? []).length);
    expect(tiers.open.holds!.length).toBe((PRIVACY.open.holds?.length ?? 0) + modules.flatMap((m) => m.open ?? []).length);
  });

  it("hold a first-party module and never a private one, whatever git tracks: the archive's own lines still hold the private one's", async () => {
    const root = mkdtempSync(join(tmpdir(), "life-archive-docs-"));
    try {
      const sdk = pathToFileURL(join(REPO, "sdk/server.ts")).href;
      for (const id of ["shared", "private"]) {
        mkdirSync(join(root, "modules", id), { recursive: true });
        writeFileSync(join(root, "modules", id, "package.json"), JSON.stringify({ name: id, private: true, lifeArchive: true }));
        writeFileSync(join(root, "modules", id, "module.ts"), `import { defineModule } from ${JSON.stringify(sdk)};\nexport default defineModule({ id: "${id}", privacy: { heldBack: ["the ${id} line"] } });\n`);
      }
      // No list: the documents fail closed, as every reader held to the first-party modules does.
      await expect(documentedPrivacy(root)).rejects.toThrow(`${join(root, FIRST_PARTY_FILE)} is not there, and ${FIRST_PARTY_ONLY} is set`);
      // Git tracks the private one alone, added by force, and nothing of the first-party one: the list decides.
      writeFileSync(join(root, FIRST_PARTY_FILE), `/modules/*\n${firstPartyText(["shared", "absent"])}`);
      execFileSync("git", ["init", "-q"], { cwd: root });
      execFileSync("git", ["add", "-f", "modules/private"], { cwd: root });
      expect(await documentedPrivacy(root)).toEqual([{ heldBack: ["the shared line"] }]);
      expect((await writtenDocs(root)).map((doc) => doc.file)).toEqual(["docs/privacy.md", "MODULES.md"]);
      expect(await installedPrivacy({ root })).toEqual([{ heldBack: ["the private line"] }, { heldBack: ["the shared line"] }]);
      // A first-party module that is not here: the command writes nothing, and says which.
      expect(unwrittenWhy(root)).toBe(`Nothing written: absent is a first-party module (${FIRST_PARTY_FILE}) not in this checkout, and the documents hold every first-party module's lines. Put it in modules/ first.`);
      expect(unwrittenWhy(checkout)).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
