// Rituals' real data in a demo built for the captain's Mac alone (realDemo.ts): the services it says hand that data on
// are services it offers, so a module that declares what of its own they reach (its `demo.dependsOn`, by the same key)
// names a service that is there; and the store it names is the one its module.ts keeps.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Context, Effect, Layer } from "life-archive/sdk/server.ts";
import definition from "./module.ts";
import { RITUALS_REAL } from "./realDemo.ts";
import { ritualsServices } from "./server/service.ts";

describe("rituals' real data in a demo", () => {
  it("is handed on through services its own Layer offers, and is its store", async () => {
    const folder = mkdtempSync(join(tmpdir(), "life-archive-rituals-real-"));
    try {
      const offered = await Effect.runPromise(Effect.scoped(Layer.build(ritualsServices(folder))));
      expect(RITUALS_REAL.services?.length).toBeGreaterThan(0);
      for (const service of RITUALS_REAL.services ?? []) expect(Context.getOption(offered, service as Context.Key<unknown, unknown>)._tag, service.key).toBe("Some");
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
    expect(definition.demo?.real).toBe(RITUALS_REAL);
    expect(definition.backup?.databases).toContain(RITUALS_REAL.store);
  });
});
