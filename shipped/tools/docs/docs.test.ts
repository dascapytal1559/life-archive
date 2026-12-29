// This repository's documents written from the code (tools/docs/docs.ts), with the modules it ships: the privacy
// policy, the registry of modules and Friend Map's platforms, each as the code writes it now (npm run docs, committed),
// and the sensitive tier holding only what the captain named of them. What the documents hold, on the made-up module, is the
// core's (tools/docs/docs.test.ts).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { ModulePrivacy } from "../../../sdk/server.ts";
import { REPO } from "../../../server/dataHome.ts";
import { loadModules } from "../../../server/modules/loader.ts";
import { documentedPrivacy, writtenDocs } from "../../../tools/docs/docs.ts";


let modules: ModulePrivacy[];
beforeAll(async () => {
  modules = await documentedPrivacy();
});
const WRITTEN_DOCS = await writtenDocs();

describe("the documents written from the code", () => {
  it("are the privacy policy, the registry of modules and the modules' own, friend map's platforms among them", () => {
    expect(WRITTEN_DOCS.map((d) => d.file)).toEqual(["docs/privacy.md", "MODULES.md", "modules/friend-map/docs/platforms.md"]);
  });

  for (const { file, text } of WRITTEN_DOCS) {
    it(`${file} is as the code writes it: npm run docs writes it again`, () => {
      const written = readFileSync(join(REPO, file), "utf8");
      expect(written === text(modules), `${file} is stale: run npm run docs, and commit it`).toBe(true);
    });
  }

  it("the sensitive tier holds only what the captain named: of the modules here, friend map's chats and the pictures of his camera roll (the photos module's: his photographs' pictures sensitive from 16 November 2026, his camera roll's but its Hidden album and Recently Deleted personal from 5 to 7 December 2026; the attached photos', sensitive from 21 November, are personal since 4 December 2026)", async () => {
    const named = modules.filter((m) => (m.sensitive ?? []).length > 0 || (m.sensitiveGuards ?? []).length > 0);
    // Each found as the core finds any module, by its place (the loader), never by importing its files.
    const loaded = (await loadModules({ all: true })).on;
    const privacyOf = (id: string) => loaded.find((m) => m.id === id)?.definition.privacy;
    const [friendMap, photos, attached] = [privacyOf("friend-map"), privacyOf("photos"), privacyOf("entry-photos")];
    expect(friendMap).toBeDefined();
    expect(photos).toBeDefined();
    expect(attached?.personal?.length).toBeGreaterThan(0);
    expect(new Set(named)).toEqual(new Set([friendMap, photos]));
  });
});
