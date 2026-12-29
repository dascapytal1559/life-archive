// The claims of the modules this repository ships (server/modules/claims.ts), every one on together: none is refused,
// against the life archive's own claims or one another's, so turning the rule on takes nothing from what runs; and the
// documents `npm run docs` writes are the core's own (claims.ts's CORE_DOCUMENTS, which it reserves) and the modules'.
// How claims meet and are said is the core's server/modules/claims.test.ts's, on made-up modules.

import { describe, expect, it } from "vitest";
import { CORE_DOCUMENTS, declaredClaims, settleClaims } from "../../../server/modules/claims.ts";
import { loadModules } from "../../../server/modules/loader.ts";
import { writtenDocs } from "../../../tools/docs/docs.ts";
import { firstPartyModules } from "../../../server/modules/installed.ts";

const FIRST_PARTY = firstPartyModules();

/** Every module this repository ships that this checkout has, loaded, switched on or off. */
async function shippedLoaded() {
  const shipped = new Set(FIRST_PARTY);
  const { on, broken } = await loadModules({ all: true, warn: () => {} });
  expect(broken.filter((module) => shipped.has(module.id))).toEqual([]);
  const loaded = on.filter((module) => shipped.has(module.id));
  expect(loaded.map((module) => module.id).toSorted()).toEqual([...shipped].toSorted());
  return loaded;
}

describe("the claims of the modules this repository ships", () => {
  it("refuse none of them, every one on together, against the life archive's own or one another's", async () => {
    const loaded = await shippedLoaded();
    expect(loaded.length).toBeGreaterThan(0);
    const { modules } = settleClaims({ on: loaded, off: [], broken: [] });
    expect(modules.broken).toEqual([]);
    expect(modules.on.map((module) => module.id)).toEqual(loaded.map((module) => module.id));
  });

  it("put the documents written from the code in the core's own and the modules', each written by one", async () => {
    const loaded = await shippedLoaded();
    const theirs = loaded.flatMap((module) => declaredClaims(module).filter((claim) => claim.kind === "document").map((claim) => claim.name));
    const written = (await writtenDocs()).map((document) => document.file);
    expect(new Set(written).size).toBe(written.length);
    expect(written.filter((file) => !theirs.includes(file))).toEqual([...CORE_DOCUMENTS]);
  });
});
