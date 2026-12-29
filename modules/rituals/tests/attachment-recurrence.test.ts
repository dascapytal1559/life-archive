// Fictional weekly checks: no real records or reminder delivery.
import { expect, layer } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Clock, Effect } from "effect";
import * as path from "node:path";
import { stoppedAt } from "../fixtures/rituals.ts";
import { addDays, weekday } from "../src/instants.ts";
import { enqueue, replay, call } from "../src/localClient.ts";
import { openStore } from "../src/store.ts";
import { habitRequests, tempDirectory, TEST_HABITS, untimed } from "./helpers/fixtures.ts";

/** The day the made-up lights-out habit joins the list. */
const LIGHTS_OUT_SINCE = TEST_HABITS.find((habit) => habit.id === "lights_out")!.since as string;

const setup = {
  op: "attachment_add",
  record: {
    id: "fictional-weekly",
    ritual: "evening",
    text: "Fictional weekly check",
    start_date: "2026-10-11",
    end_date: null,
    role: "required_check",
    weekday: 7,
  },
  request_id: "fictional-weekly:setup",
  source_text: "Fictional weekly scope, not a completion report",
};
const checklist = (date: string) => ({
  op: "ritual_checklist",
  ritual: "evening",
  date,
  as_of: "2026-10-12T01:00:00Z",
});
// Fixed clock (14:00 in Melbourne on 14 November 2026) for tests whose store checks active_date without as_of.
const FIXED_NOW = Date.parse("2026-11-14T03:00:00Z");
const currentChecklist = { op: "ritual_checklist", ritual: "evening", date: "2026-10-11" };
const answer = (date = "2026-10-11") => ({
  op: "attachment_check",
  attachment_id: "fictional-weekly",
  date,
  done: true,
  done_at: null,
  basis: "unknown",
  request_id: "fictional-weekly:" + date,
  source_text: "Explicit fictional answer, no check-in",
});
// Every core habit the day asks: lights-out too on a day from its start (this test's "today" is the real clock's).
const core = (date: string) => {
  const lightsOut = date >= LIGHTS_OUT_SINCE ? (["lights_out"] as const) : [];
  return {
    op: "ritual_put",
    date,
    patch: { water: true, fruit: true, yoga: true, diary: true, wall_sit: 60, ...(lightsOut.length ? { lights_out: true } : {}) },
    events: untimed("water", "fruit", "yoga", "wall_sit", "diary", ...lightsOut),
    request_id: "fictional-core:" + date,
    source_text: "Explicit fictional core only",
  };
};

/** A new store with the made-up habits, which a new store does not have. */
const habitStore = (directory?: string) =>
  Effect.gen(function* () {
    const store = yield* openStore(directory ?? (yield* tempDirectory));
    for (const request of habitRequests()) yield* store.request(request);
    return store;
  });

layer(NodeServices.layer, { excludeTestServices: true })("weekly attachment recurrence", (it) => {
  it.effect("Sunday-only scope includes first/next Sunday and excludes every weekday and earlier Sunday", () =>
    Effect.gen(function* () {
      const store = yield* habitStore();
      yield* store.request(setup);
      for (const [day, count] of [
        ["2026-10-04", 0],
        ["2026-10-10", 0],
        ["2026-10-11", 1],
        ["2026-10-12", 0],
        ["2026-10-13", 0],
        ["2026-10-14", 0],
        ["2026-10-15", 0],
        ["2026-10-16", 0],
        ["2026-10-17", 0],
        ["2026-10-18", 1],
      ] as const) {
        const view = (yield* store.request(checklist(day))) as any;
        expect(view.attachments).toHaveLength(count);
        if (count)
          expect(view.attachments[0]).toMatchObject({
            weekday: 7,
            done: null,
            status: "unreported",
            requires_response: true,
          });
      }
      // An after-midnight Monday read still resolves the explicitly requested Sunday.
      const afterMidnight = (yield* store.request({
        ...checklist("2026-10-11"),
        as_of: "2026-10-11T17:00:00Z",
      })) as any;
      expect(afterMidnight.active_date).toBe("2026-10-11");
      expect(afterMidnight.attachments).toHaveLength(1);
      expect(((yield* store.request({ op: "rituals", from: "2026-10-01", to: "2026-10-20" })) as any).records).toEqual(
        [],
      );
      yield* store.request(core("2026-10-11"));
      yield* store.request(core("2026-10-12"));
      const status = (yield* store.request({
        op: "ritual_status",
        from: "2026-10-11",
        to: "2026-10-12",
        as_of: "2026-10-12T01:00:00Z",
      })) as any;
      expect(status.records[0].attachments).toHaveLength(1);
      expect(status.records[0].full_completion.complete).toBe(false);
      expect(status.records[1].attachments).toEqual([]);
      expect(status.records[1].full_completion.complete).toBe(true);
      expect(status.active_period.attachments).toEqual([]);
    }),
  );

  it.effect("each Sunday has its own guarded answer", () =>
    Effect.gen(function* () {
      const store = yield* habitStore();
      yield* store.request(setup);
      yield* store.request(core("2026-10-11"));
      expect(((yield* store.request(checklist("2026-10-11"))) as any).full_completion.complete).toBe(false);
      const first = (yield* store.request(answer())) as any;
      expect(((yield* store.request(answer())) as any).replayed).toBe(true);
      expect(((yield* store.request(checklist("2026-10-11"))) as any).full_completion.complete).toBe(true);
      expect((yield* store.request(answer("2026-10-12")).pipe(Effect.flip)).message).toMatch(/does not apply/);
      const next = (yield* store.request(checklist("2026-10-18"))) as any;
      expect(next.attachments[0].done).toBeNull();
      expect(next.attachments[0].check_id).not.toBe(first.record.id);
      yield* store.request({
        op: "correct",
        entity: "ritual_attachment_checks",
        id: first.record.id,
        patch: { done: false },
        expected_revision: first.revision,
        reason: "Fictional correction",
        request_id: "fictional-weekly-fix",
        source_text: "Explicit fictional corrected answer",
      });
      expect(((yield* store.request(checklist("2026-10-11"))) as any).full_completion.complete).toBe(false);
      expect(((yield* store.request(checklist("2026-10-11"))) as any).checkins).toEqual([]);
    }),
  );

  it.effect("an unanswered open weekly start can be postponed with the same identity, audit and exact retries", () =>
    Effect.gen(function* () {
      const store = yield* habitStore();
      const today = ((yield* store.request(currentChecklist)) as any).active_date;
      const next = addDays(today, 7);
      const configured = { ...setup, record: { ...setup.record, start_date: today, weekday: weekday(today) + 1 } };
      const first = (yield* store.request(configured)) as any;
      yield* store.request(core(today));
      expect(((yield* store.request(checklist(today))) as any).full_completion.complete).toBe(false);
      const correction = {
        op: "correct",
        entity: "ritual_attachments",
        id: setup.record.id,
        patch: { start_date: next },
        expected_revision: first.revision,
        reason: "Explicit fictional next-week start correction",
        request_id: "fictional-postpone-start",
        source_text: "Fictional correction, not a check answer",
      };
      const corrected = (yield* store.request(correction)) as any;
      expect(corrected.record).toEqual({ ...configured.record, start_date: next });
      expect(((yield* store.request(correction)) as any).revision).toBe(corrected.revision);
      expect(((yield* store.request(correction)) as any).replayed).toBe(true);
      expect(((yield* store.request(configured)) as any).record.start_date).toBe(today);
      const current = (yield* store.request(checklist(today))) as any;
      expect(current.attachments).toEqual([]);
      expect(current.full_completion.complete).toBe(true);
      expect(current.checkins).toEqual([]);
      expect(((yield* store.request(checklist(next))) as any).attachments[0]).toMatchObject({
        done: null,
        status: "unreported",
      });
      const history = (yield* store.request({
        op: "history",
        entity: "ritual_attachments",
        id: setup.record.id,
      })) as any;
      expect(history).toHaveLength(2);
      expect(JSON.parse(history[1].before_json).start_date).toBe(today);
      expect(JSON.parse(history[1].after_json).start_date).toBe(next);
      const exported = (yield* store.request({ op: "export" })) as any;
      expect(exported.tables.ritual_attachments).toHaveLength(1);
      expect(exported.tables.ritual_attachment_checks).toEqual([]);
      const restored = yield* openStore(yield* tempDirectory);
      yield* restored.request({ op: "restore", snapshot: exported });
      expect(((yield* restored.request(checklist(today))) as any).attachments).toEqual([]);
      expect(((yield* restored.request(correction)) as any).replayed).toBe(true);
    }).pipe(Effect.provideService(Clock.Clock, stoppedAt(FIXED_NOW))),
  );

  it.effect("start corrections reject earlier, closed, null and answered scope with no audit mutation", () =>
    Effect.gen(function* () {
      const store = yield* habitStore();
      const today = ((yield* store.request(currentChecklist)) as any).active_date;
      const first = (yield* store.request({
        ...setup,
        record: { ...setup.record, start_date: today, weekday: null },
      })) as any;
      const correction = {
        op: "correct",
        entity: "ritual_attachments",
        id: setup.record.id,
        expected_revision: first.revision,
        reason: "Fictional rejected start change",
        source_text: "Fictional source",
      };
      for (const start of [null, addDays(today, -1)])
        expect(
          (yield* store
            .request({ ...correction, patch: { start_date: start }, request_id: "fictional-reject:" + start })
            .pipe(Effect.flip)).message,
        ).toMatch(/postpone/);
      yield* store.request({ ...answer(today), done: null, done_at: null, basis: null });
      expect(
        (yield* store
          .request({ ...correction, patch: { start_date: addDays(today, 7) }, request_id: "fictional-exclude-answer" })
          .pipe(Effect.flip)).message,
      ).toMatch(/exclude a recorded check/);
      const closed = (yield* store.request({
        ...setup,
        record: { ...setup.record, id: "fictional-closed", start_date: addDays(today, -7) },
        request_id: "fictional-closed-setup",
      })) as any;
      expect(
        (yield* store
          .request({
            ...correction,
            id: "fictional-closed",
            expected_revision: closed.revision,
            patch: { start_date: addDays(today, 7) },
            request_id: "fictional-erase-closed",
          })
          .pipe(Effect.flip)).message,
      ).toMatch(/closed historical scope/);
      const history = (yield* store.request({
        op: "history",
        entity: "ritual_attachments",
        id: setup.record.id,
      })) as any;
      expect(history).toHaveLength(1);
      expect(((yield* store.request(checklist(today))) as any).attachments[0].done).toBeNull();
    }).pipe(Effect.provideService(Clock.Clock, stoppedAt(FIXED_NOW))),
  );

  it.effect("weekday validates ISO values, daily omission defaults null and recurrence scope cannot be rewritten", () =>
    Effect.gen(function* () {
      const store = yield* habitStore();
      for (const value of [0, 8, -1, 1.5, "7", false])
        expect(
          (yield* store
            .request({ ...setup, record: { ...setup.record, weekday: value }, request_id: "invalid:" + String(value) })
            .pipe(Effect.flip)).message,
        ).toMatch(/weekday/);
      const first = (yield* store.request(setup)) as any;
      expect(
        (yield* store
          .request({
            op: "correct",
            entity: "ritual_attachments",
            id: setup.record.id,
            patch: { weekday: null },
            expected_revision: first.revision,
            reason: "Fictional scope rewrite",
            request_id: "fictional-rewrite",
            source_text: "Fictional change",
          })
          .pipe(Effect.flip)).message,
      ).toMatch(/preserve historical scope/);
      const { weekday: _weekday, ...daily } = setup.record;
      yield* store.request({
        ...setup,
        record: { ...daily, id: "fictional-daily-default" },
        request_id: "fictional-daily-default",
      });
      const monday = (yield* store.request(checklist("2026-10-12"))) as any;
      expect(monday.attachments).toHaveLength(1);
      expect(monday.attachments[0].weekday).toBeNull();
    }),
  );

  it.effect("current export roundtrip retains recurrence and independent Sunday states", () =>
    Effect.gen(function* () {
      const store = yield* habitStore();
      yield* store.request(setup);
      yield* store.request(answer());
      const snapshot = (yield* store.request({ op: "export" })) as any;
      const other = yield* openStore(yield* tempDirectory);
      yield* other.request({ op: "restore", snapshot });
      expect(((yield* other.request({ op: "export" })) as any).data_sha256).toBe(snapshot.data_sha256);
      expect(((yield* other.request(checklist("2026-10-11"))) as any).attachments[0].done).toBe(true);
      expect(((yield* other.request(checklist("2026-10-18"))) as any).attachments[0].done).toBeNull();
      expect(((yield* other.request(checklist("2026-10-12"))) as any).attachments).toEqual([]);
    }),
  );

  it.effect("offline replay retains logical Sunday rather than replay wall-clock day and blocks invalid weekday", () =>
    Effect.gen(function* () {
      const root = yield* tempDirectory;
      yield* habitStore(path.join(root, "data"));
      yield* enqueue(setup, root);
      yield* enqueue(answer(), root);
      expect((yield* replay(root)).synced.length).toBe(2);
      expect(((yield* call(checklist("2026-10-11"), root)) as any).attachments[0].done).toBe(true);
      yield* enqueue(answer("2026-10-12"), root);
      yield* enqueue(core("2026-10-12"), root);
      const conflict = yield* replay(root);
      expect(conflict).toMatchObject({ status: "blocked", remaining: 2 });
    }),
  );

});
