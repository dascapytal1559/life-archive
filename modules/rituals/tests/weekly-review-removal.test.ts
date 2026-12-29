// Weekly review answers are gone (since schema version 9): a store has no table for them and takes no request about them.
import { expect, layer } from "@effect/vitest";
import { Effect } from "effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as path from "node:path";
import { SCHEMA_VERSION } from "../src/migrations.ts";
import { openStore } from "../src/store.ts";
import { inspect, tempDirectory } from "./helpers/fixtures.ts";

const SOURCE = "Fictional source, isolated test only";

layer(NodeServices.layer, { excludeTestServices: true })("weekly review removal", (it) => {
  it.effect("a new store has no weekly review table or requests", () =>
    Effect.gen(function* () {
      const tmp = yield* tempDirectory;
      const store = yield* openStore(tmp);
      const status = (yield* store.request({ op: "status" })) as any;
      expect([status.schema_version, status.migration_required]).toEqual([SCHEMA_VERSION, false]);
      expect(Object.keys(status.counts)).not.toContain("weekly_reviews");
      expect(
        inspect(path.join(tmp, "ritual.sqlite3"), (db) =>
          db.prepare("SELECT name FROM sqlite_schema WHERE name='weekly_reviews'").all(),
        ),
      ).toEqual([]);
      for (const request of [
        { op: "weekly_reviews", from: "2026-09-01", to: "2026-10-31" },
        { op: "weekly_put", week_start: "2026-09-28", answer: "x", request_id: "fictional-gone", source_text: SOURCE },
        { op: "history", entity: "weekly_reviews", id: "2026-09-28" },
      ])
        expect((yield* store.request(request).pipe(Effect.flip))._tag).toBe("RequiresReview");
    }),
  );
});
