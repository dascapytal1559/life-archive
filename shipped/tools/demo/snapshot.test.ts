// The Rituals module's snapshot for a demo built for this Mac alone (tools/demo/snapshot.ts): its store found where
// rituals declares it (its `demo.real`), made by its own fixtures, and snapshot whole. The snapshot's mechanism, on a
// made-up module, is the core's (tools/demo/snapshot.test.ts).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoModules, realOf, storeIn, takeSnapshot, writeMadeUp } from "../../../tools/demo/snapshot.ts";
import { tableCounts as counts } from "../../../tools/demo/tableCounts.ts";

let scratch: string;

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "life-archive-snapshot-"));
});

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("a module's snapshot", () => {
  it("finds rituals' store where rituals declares it, and takes it from its made-up fixtures", async () => {
    const modules = await demoModules();
    const { store } = realOf("rituals", modules);
    const folder = join(scratch, "rituals");
    await writeMadeUp("rituals", folder);
    expect(storeIn(folder, "rituals", store)).toBe(join(folder, "modules", "rituals", "data", "ritual.sqlite3"));
    const file = await takeSnapshot(folder, "rituals", store, "2026-03-15");
    expect(file).toBe(join(folder, "demo-snapshots", "rituals-2026-03-15.sqlite3"));
    expect(Object.values(counts(file)).some((n) => n > 0)).toBe(true);
  });
});
