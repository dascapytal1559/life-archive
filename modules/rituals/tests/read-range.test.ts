// A read that takes `from` and `to` says which field is missing or unknown, and which is not a date.
import { expect, layer } from "@effect/vitest";
import { Effect } from "effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { openStore } from "../src/store.ts";
import { BUNDLE, messageOf, tempDirectory } from "./helpers/fixtures.ts";

const RANGE_READS = ["rituals", "ritual_status", "attachment_days", "workouts", "habit_events", "weekly_target_entries"] as const;

const refusal = (request: object) =>
  Effect.gen(function* () {
    const store = yield* openStore(yield* tempDirectory);
    yield* store.request({ op: "import", bundle: BUNDLE });
    return yield* store.request(request).pipe(Effect.flip, Effect.map(messageOf));
  });

layer(NodeServices.layer, { excludeTestServices: true })("reads over a date range", (it) => {
  it.effect("a missing from and to are named, with the shape expected, for every read that takes them", () =>
    Effect.gen(function* () {
      for (const op of RANGE_READS) {
        const message = yield* refusal({ op });
        expect(message).toContain(op);
        expect(message).toContain("from, to");
        expect(message).toContain(`{"op":"${op}","from":"YYYY-MM-DD","to":"YYYY-MM-DD"}`);
      }
    }),
  );

  it.effect("one missing field is named alone", () =>
    Effect.gen(function* () {
      const message = yield* refusal({ op: "habit_events", from: "2026-11-25" });
      expect(message).toMatch(/missing to\b/);
      expect(message).not.toMatch(/missing .*from/);
    }),
  );

  it.effect("a date given instead of from and to is named as not a field of the read", () =>
    Effect.gen(function* () {
      const message = yield* refusal({ op: "ritual_status", date: "2026-11-25" });
      expect(message).toContain("from, to");
      expect(message).toMatch(/no field date/);
    }),
  );

  it.effect("a field the read does take is not called unknown", () =>
    Effect.gen(function* () {
      const message = yield* refusal({ op: "workouts", type: "walk", group_by: "week" });
      expect(message).not.toMatch(/no field/);
    }),
  );

  it.effect("a value that is not a calendar date keeps its message, with the field's name", () =>
    Effect.gen(function* () {
      expect(yield* refusal({ op: "ritual_status", from: "last week", to: "2026-11-25" })).toBe(
        "from: Use a Melbourne calendar date YYYY-MM-DD",
      );
      expect(yield* refusal({ op: "rituals", from: "2026-11-25", to: 20261125 })).toBe("to: Use a Melbourne calendar date YYYY-MM-DD");
    }),
  );
});
