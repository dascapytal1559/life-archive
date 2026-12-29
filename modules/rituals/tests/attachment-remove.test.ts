// Made-up temporary checks only: removing an item for good, with its answers kept in the removal's audit.
import { expect, layer } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect } from "effect";
import { checkId } from "../src/attachments.ts";
import { openStore } from "../src/store.ts";
import { tempDirectory } from "./helpers/fixtures.ts";

const item = (id: string) => ({
  op: "attachment_add",
  record: { id, ritual: "evening", text: "Fictional check", start_date: "2026-10-03", end_date: "2026-10-09", role: "required_check" },
  request_id: `${id}:setup`,
  source_text: "Fictional configured scope, not a completion report",
});
const check = (id: string, day: string) => ({
  op: "attachment_check",
  attachment_id: id,
  date: day,
  done: true,
  done_at: null,
  basis: "unknown",
  request_id: `${id}:${day}:report`,
  source_text: "Fictional explicit answer",
});
const remove = (id: string, expected: number, requestId = `${id}:remove`) => ({
  op: "attachment_remove",
  id,
  expected_revision: expected,
  reason: "Fictional owner asked to delete the ended item",
  request_id: requestId,
  source_text: "Fictional words asking for the removal",
});
const checklist = (day: string) => ({ op: "ritual_checklist", ritual: "evening", date: day, as_of: "2026-10-12T02:00:00Z" });

layer(NodeServices.layer, { excludeTestServices: true })("removing a ritual attachment", (it) => {
  it.effect("removes the item and its checks, keeps both in the audit and leaves other items alone", () =>
    Effect.gen(function* () {
      const store = yield* openStore(yield* tempDirectory);
      yield* store.request(item("fictional-gone"));
      yield* store.request(item("fictional-kept"));
      yield* store.request(check("fictional-gone", "2026-10-05"));
      yield* store.request(check("fictional-kept", "2026-10-05"));
      const definitions = ((yield* store.request({ op: "ritual_attachments", ritual: "evening" })) as any).records;
      const definition = definitions.find((a: any) => a.id === "fictional-gone");

      expect((yield* store.request(remove("fictional-gone", definition.revision - 1, "stale")).pipe(Effect.flip)).message).toMatch(
        /Revision conflict/,
      );
      const removed = (yield* store.request(remove("fictional-gone", definition.revision))) as any;
      expect(removed.record).toBeNull();
      expect(((yield* store.request(remove("fictional-gone", definition.revision))) as any).replayed).toBe(true);

      const left = ((yield* store.request(checklist("2026-10-05"))) as any).attachments;
      expect(left.map((a: any) => a.id)).toEqual(["fictional-kept"]);
      const days = ((yield* store.request({ op: "attachment_days", from: "2026-10-03", to: "2026-10-09" })) as any).records;
      expect(days.length).toBeGreaterThan(0);
      expect(JSON.stringify(days)).not.toContain("fictional-gone");
      expect((yield* store.request(check("fictional-gone", "2026-10-06")).pipe(Effect.flip)).message).toBeTruthy();

      const history = (yield* store.request({ op: "history", entity: "ritual_attachments", id: "fictional-gone" })) as any[];
      expect(history.map((h) => h.action)).toEqual(["attachment_add", "attachment_remove"]);
      expect(history[1].after_json).toBeNull();
      const before = JSON.parse(history[1].before_json);
      expect(before.text).toBe("Fictional check");
      expect(before.checks.map((c: any) => [c.id, c.date, c.done])).toEqual([
        [checkId("fictional-gone", "2026-10-05"), "2026-10-05", 1],
      ]);
      // The check's own audit stays as it was.
      const checkHistory = (yield* store.request({
        op: "history",
        entity: "ritual_attachment_checks",
        id: checkId("fictional-gone", "2026-10-05"),
      })) as any[];
      expect(checkHistory.map((h) => h.action)).toEqual(["attachment_check"]);
      const status = (yield* store.request({ op: "status" })) as any;
      expect(status.counts).toMatchObject({ ritual_attachments: 1, ritual_attachment_checks: 1 });
      expect(status.integrity).toBe("ok");
    }),
  );

  it.effect("refuses an item that does not exist", () =>
    Effect.gen(function* () {
      const store = yield* openStore(yield* tempDirectory);
      expect((yield* store.request(remove("fictional-none", 1)).pipe(Effect.flip)).message).toMatch(/not found/);
    }),
  );
});
