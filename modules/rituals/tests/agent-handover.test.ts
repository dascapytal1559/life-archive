// Fresh sequential clients and cooperative edit ownership, only temporary stores.
import { expect, layer } from "@effect/vitest";
import { Effect } from "effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { execFileSync } from "node:child_process";
import * as path from "node:path";
import { act } from "../src/agentWork.ts";
import { openStore } from "../src/store.ts";
import { habitRequests, REPO, tempDirectory, untimed } from "./helpers/fixtures.ts";

const HELPER = path.join(REPO, "tests", "helpers", "client-process.ts");

/**
 * One client's turn, in a new process: no hidden in-memory handover state. Its answers in order, a refused one as
 * `{ refused }`. The turn has the process, not each action: a start for each is more than a busy machine fits in the
 * test's time limit.
 */
const client = (root: string, ...turn: Array<[action: string, request?: unknown]>): any[] => {
  try {
    return JSON.parse(execFileSync(process.execPath, [HELPER, root, JSON.stringify(turn)], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
  } catch (error) {
    throw new Error(String((error as { stderr?: string }).stderr ?? error), { cause: error });
  }
};

layer(NodeServices.layer, { excludeTestServices: true })("agent handover", (it) => {
  it.effect("two fresh clients replay, correct and restore", () =>
    Effect.gen(function* () {
      const root = yield* tempDirectory;
      yield* Effect.scoped(
        Effect.gen(function* () {
          const store = yield* openStore(path.join(root, "data"));
          for (const request of habitRequests()) yield* store.request(request);
        }),
      );
      const first = {
        op: "ritual_put",
        date: "2026-10-03",
        patch: { diary: true },
        events: untimed("diary"),
        request_id: "fictional-agent-a:ritual",
        source_text: "Fictional isolated report. Received2026-10-03T12:00:00Z; actual completion unknown.",
      };
      const second = { ...first, request_id: "fictional-agent-b:ritual", patch: { wall_sit: 30 }, events: untimed("wall_sit") };
      const [queued] = client(root, ["enqueue", first]);
      expect(queued).toMatchObject({ database_confirmed: false });
      const [replayed, retry, saved] = client(root, ["replay"], ["call", first], ["call", second]);
      expect(replayed).toMatchObject({ remaining: 0 });
      expect(retry).toMatchObject({ replayed: true });
      expect(saved).toMatchObject({ record: { diary: true, checkins: [] } });
      const correction = {
        op: "correct",
        entity: "rituals",
        id: first.date,
        patch: { wall_sit: 45 },
        request_id: "fictional-agent-b:correct",
        source_text: "Fictional correction.",
        reason: "Fictional mistaken report",
        expected_revision: saved.revision,
      };
      const [conflict, final, changed, history] = client(
        root,
        ["call", { ...correction, expected_revision: retry.revision }],
        ["call", correction],
        ["call", { ...first, patch: { diary: false } }],
        ["call", { op: "history", entity: "rituals", id: first.date }],
      );
      expect(conflict).toEqual({ refused: expect.stringMatching(/Revision conflict/) });
      expect(changed).toEqual({ refused: expect.any(String) });
      expect(history).toHaveLength(3);
      expect(history[0].source_text).toBe(first.source_text);
      // Queued by two clients: a replay goes by the millisecond each was queued at, which one client's two could share.
      client(root, ["enqueue", { ...correction, request_id: "fictional-stale-queued" }]);
      const [, blocked] = client(root, ["enqueue", { ...first, date: "2026-10-04", request_id: "fictional-later-held" }], ["replay"]);
      expect(blocked).toMatchObject({ status: "blocked", remaining: 2 });
      const [status, snapshot] = client(root, ["call", { op: "status" }], ["call", { op: "export" }]);
      expect(status).toMatchObject({ counts: { rituals: 1 } });
      const other = yield* openStore(yield* tempDirectory);
      expect(((yield* other.request({ op: "restore", snapshot })) as any).data_sha256).toBe(snapshot.data_sha256);
      expect(((yield* other.request(correction)) as any).revision).toBe(final.revision);
    }),
  );

  it.effect("edit claim rejects another owner then allows the next turn", () =>
    Effect.gen(function* () {
      const root = yield* tempDirectory;
      expect((yield* act(["status"], root)).claimed).toBe(false);
      yield* act(["claim", "fictional-a", "UI"], root);
      expect((yield* act(["claim", "fictional-b", "migration"], root).pipe(Effect.flip))._tag).toBe("RequiresReview");
      expect((yield* act(["release", "fictional-b"], root).pipe(Effect.flip))._tag).toBe("RequiresReview");
      yield* act(["release", "fictional-a"], root);
      yield* act(["claim", "fictional-b", "UI"], root);
      yield* act(["release", "fictional-b"], root);
    }),
  );
});
