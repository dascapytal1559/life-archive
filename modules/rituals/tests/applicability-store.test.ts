import { expect, layer } from "@effect/vitest";
import { Effect, Result } from "effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as fs from "node:fs";
import * as path from "node:path";
import { closesAt, period, statusReport, TABLE_SQL } from "../src/applicability.ts";
import { generate } from "../src/dashboard.ts";
import { sha } from "../src/encoding.ts";
import { type Habit, type Habits } from "../src/habits.ts";
import { openStore } from "../src/store.ts";
import { BUNDLE, TEST_HABITS, tempDirectory, untimed } from "./helpers/fixtures.ts";

/** The made-up habits as the store reads them back (by id), every field filled. */
const HABITS: Habits = TEST_HABITS.map(
  (r): Habit => ({
    id: r.id as string,
    field: r.id as string,
    name: r.name as string,
    doing: null,
    measure: r.measure as Habit["measure"],
    since: (r.since as string | null | undefined) ?? null,
    until: null,
    due_by: (r.due_by as string | undefined) ?? null,
    journal: r.journal === true,
    position: r.position as number,
  }),
).toSorted((a, b) => (a.id < b.id ? -1 : 1));

/** The bundle with its seconds habit renamed by `rename` (its id, its rows' field, its checkpoints' words), each document's hash its own. */
function renamed(rename: (text: string) => string) {
  const bundle = JSON.parse(rename(JSON.stringify(BUNDLE)));
  for (const document of bundle.documents) document.sha256 = sha(document.content);
  return bundle;
}

const exception = (habit: string, start: string | null, end: string, key?: string) => ({
  op: "exception_add",
  record: { habit, start_date: start, end_date: end, reason: "Isolated validation" },
  request_id: key ?? "test-exception-" + habit,
  source_text: "Isolated test, not a live user entry",
});

const setup = Effect.gen(function* () {
  const root = yield* tempDirectory;
  const store = yield* openStore(path.join(root, "data"));
  yield* store.request({ op: "import", bundle: BUNDLE });
  const seed = Effect.gen(function* () {
    for (const day of ["2026-09-15", "2026-09-16"]) {
      yield* store.request({
        op: "correct",
        entity: "rituals",
        id: day,
        patch: { wall_sit: 60 },
        events: untimed("wall_sit"),
        expected_revision: yield* store.revision("rituals", day),
        reason: "Test confirmed duration",
        request_id: "test-wall-sit-" + day,
        source_text: "Isolated test of confirmed duration",
      });
    }
    for (const habit of ["water", "fruit"]) yield* store.request(exception(habit, "2026-09-17", "2026-09-24"));
    yield* store.request(exception("wall_sit", null, "2026-09-14"));
  });
  const report = (start = "2026-08-23", end = "2026-09-30", asOf = "2026-10-02T12:00:00+10:00") =>
    store.request({ op: "ritual_status", from: start, to: end, as_of: asOf }) as Effect.Effect<any, any>;
  return { root, store, seed, report };
});

layer(NodeServices.layer, { excludeTestServices: true })("applicability store", (it) => {
  it.effect("requested historical cases and denominators", () =>
    Effect.gen(function* () {
      const { store, seed, report } = yield* setup;
      yield* seed;
      const result = yield* report();
      const rows: Record<string, any> = Object.fromEntries(result.records.map((r: any) => [r.date, r]));
      const water = rows["2026-09-27"].habits.water;
      expect(water.status).toBe("not_done");
      expect(water.raw).toBeNull();
      expect(water.basis).toBe("missing_after_close");
      for (const day of ["2026-09-17", "2026-09-24"]) {
        for (const habit of ["water", "fruit"]) expect(rows[day].habits[habit].status).toBe("not_applicable");
      }
      for (const day of ["2026-09-15", "2026-09-16"]) {
        expect(rows[day].habits.wall_sit.raw).toBe(60);
        expect(rows[day].habits.wall_sit.status).toBe("done");
      }
      expect(rows["2026-09-14"].habits.wall_sit.status).toBe("not_applicable");
      expect(result.by_habit.wall_sit.applicable).toBe(16);
      expect(result.by_habit.fruit.applicable).toBe(31);
      expect(result.completion.applicable).toBe(156);
      expect((yield* store.get("rituals", "2026-09-27"))!.water).toBeNull();
    }),
  );

  it.effect("seed idempotency and corrected exception history", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const request = exception("fruit", "2026-09-17", "2026-09-24");
      const first = (yield* store.request(request)) as any;
      const second = (yield* store.request(request)) as any;
      expect(second.replayed).toBe(true);
      expect(first.revision).toBe(second.revision);
      const changed = (yield* store.request({
        op: "correct",
        entity: "applicability_exceptions",
        id: first.record.id,
        patch: { reason: "Clarified test rationale" },
        expected_revision: first.revision,
        reason: "Test correction",
        request_id: "test-exception-correct",
        source_text: "Isolated correction",
      })) as any;
      const history = (yield* store.request({
        op: "history",
        entity: "applicability_exceptions",
        id: first.record.id,
      })) as Array<unknown>;
      expect(history).toHaveLength(2);
      expect(changed.record.start_date).toBe("2026-09-17");
    }),
  );

  it.effect("overlap rejected without inserting a second exception", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      yield* store.request(exception("fruit", "2026-09-17", "2026-09-24"));
      const error = yield* store
        .request(exception("fruit", "2026-09-24", "2026-09-25", "test-overlap"))
        .pipe(Effect.flip);
      expect(error.message).toMatch(/Overlapping/);
      expect((yield* store.counts).applicability_exceptions).toBe(1);
    }),
  );

  it.effect("numeric and source-only positive conflicts stop, for whatever id the habit has", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      const numeric = yield* store.request(exception("fruit", "2026-09-15", "2026-09-17")).pipe(Effect.flip);
      expect(numeric.message).toMatch(/Positive report/);
      // The 15th's evening checkpoint says "wall_sit yes", and the seconds habit has no answer of its own that day.
      const source = yield* store.request(exception("wall_sit", null, "2026-09-16")).pipe(Effect.flip);
      expect(source.message).toMatch(/Positive source wall_sit report on 2026-09-15/);
      expect((yield* store.counts).applicability_exceptions).toBe(0);
      // The same habit under another made-up id, its checkpoint saying "kettle_tune yes".
      const renamedStore = yield* openStore(path.join(yield* tempDirectory, "data"));
      yield* renamedStore.request({ op: "import", bundle: renamed((text) => text.replaceAll("wall_sit", "kettle_tune")) });
      const kettle = yield* renamedStore.request(exception("kettle_tune", null, "2026-09-16")).pipe(Effect.flip);
      expect(kettle.message).toMatch(/Positive source kettle_tune report on 2026-09-15/);
      expect((yield* renamedStore.counts).applicability_exceptions).toBe(0);
    }),
  );

  it.effect("an evening checkpoint's report of the habit stops its exception wherever the id stands as a word of its own", () =>
    Effect.gen(function* () {
      // The 15th's checkpoint worded otherwise than as a list: after a dash, and after another word.
      for (const said of ["Evening - kettle_tune yes", "stretched; did kettle_tune ✓"]) {
        const store = yield* openStore(path.join(yield* tempDirectory, "data"));
        yield* store.request({ op: "import", bundle: renamed((text) => text.replaceAll("wall_sit", "kettle_tune").replaceAll("checkpoint: kettle_tune yes", `checkpoint. ${said}`)) });
        const refused = yield* store.request(exception("kettle_tune", null, "2026-09-16")).pipe(Effect.flip);
        expect(refused.message, said).toMatch(/Positive source kettle_tune report on 2026-09-15/);
        expect((yield* store.counts).applicability_exceptions, said).toBe(0);
      }
    }),
  );

  it.effect("an evening checkpoint's longer word holding the habit's id is no source report of it", () =>
    Effect.gen(function* () {
      // The habit is "sit"; the checkpoint said "wallsit yes", the id inside a longer word.
      const store = yield* openStore(path.join(yield* tempDirectory, "data"));
      yield* store.request({ op: "import", bundle: renamed((text) => text.replaceAll("wall_sit", "sit").replaceAll("sit yes", "wallsit yes")) });
      yield* store.request(exception("sit", null, "2026-09-16"));
      expect((yield* store.counts).applicability_exceptions).toBe(1);
    }),
  );

  it.effect("new positive report cannot silently override an exception", () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      yield* store.request(exception("fruit", "2026-09-17", "2026-09-24"));
      const error = yield* store
        .request({
          op: "ritual_put",
          date: "2026-09-17",
          patch: { fruit: true },
          events: untimed("fruit"),
          request_id: "test-conflicting-report",
          source_text: "Isolated conflicting report",
        })
        .pipe(Effect.flip);
      expect(error.message).toMatch(/Positive report conflicts/);
      expect((yield* store.get("rituals", "2026-09-17"))!.fruit).toBeNull();
    }),
  );

  it.effect("late actual report updates past derived status", () =>
    Effect.gen(function* () {
      const { store, seed, report } = yield* setup;
      yield* seed;
      const before = (yield* report("2026-09-27", "2026-09-27")).records[0];
      expect(before.habits.water.status).toBe("not_done");
      const previous = (yield* store.get("rituals", "2026-09-27"))!;
      yield* store.request({
        op: "correct",
        entity: "rituals",
        id: "2026-09-27",
        patch: { water: true },
        events: untimed("water"),
        expected_revision: yield* store.revision("rituals", "2026-09-27"),
        reason: "Test late report",
        request_id: "test-late-water",
        source_text: "Isolated late correction",
      });
      const after = (yield* report("2026-09-27", "2026-09-27")).records[0];
      expect(after.habits.water.status).toBe("done");
      expect((yield* store.get("rituals", "2026-09-27"))!.checkins).toEqual(previous.checkins);
    }),
  );

  it.effect("06:00 boundary and current day expectations without insert", () =>
    Effect.gen(function* () {
      const { store, seed, report } = yield* setup;
      yield* seed;
      const count = (yield* store.counts).rituals;
      const before = yield* report("2026-09-30", "2026-09-30", "2026-10-01T05:59:59+10:00");
      const after = yield* report("2026-09-30", "2026-09-30", "2026-10-01T06:00:00+10:00");
      expect(before.records[0].period).toBe("open");
      expect(before.completion.applicable).toBe(0);
      expect(before.active_period.date).toBe("2026-09-30");
      expect(after.records[0].period).toBe("closed");
      expect(after.completion.applicable).toBe(5);
      expect(after.active_period.date).toBe("2026-10-01");
      expect(after.active_period.has_ritual).toBe(false);
      // The old noon close no longer matters: late morning is already the new day.
      for (const asOf of ["2026-10-01T11:59:59+10:00", "2026-10-01T12:00:00+10:00"]) {
        const late = yield* report("2026-09-30", "2026-09-30", asOf);
        expect(late.records[0].period).toBe("closed");
        expect(late.active_period.date).toBe("2026-10-01");
      }
      expect((yield* store.counts).rituals).toBe(count);
    }),
  );

  it.effect("zero applicable and outside coverage", () =>
    Effect.gen(function* () {
      const { seed, report } = yield* setup;
      yield* seed;
      const result = yield* report("2026-08-23", "2026-09-14");
      expect(result.by_habit.wall_sit).toEqual({ done: 0, applicable: 0, percentage: null });
      const outside = yield* report("2026-10-01", "2026-10-31");
      expect(outside.records).toEqual([]);
      expect(outside.completion.percentage).toBeNull();
    }),
  );

  it.effect("melbourne 06:00 close across both DST changes", () =>
    Effect.sync(() => {
      const active = (asOf: string) => Result.getOrThrow(period(asOf)).active_date;
      // Clocks go forward at 02:00 AEST on 2026-10-04, inside the after-midnight hours of 2026-10-03.
      expect(closesAt("2026-10-03")).toBe("2026-10-04T06:00:00+11:00");
      expect(active("2026-10-03T16:30:00Z")).toBe("2026-10-03"); // 03:30 AEDT
      expect(active("2026-10-03T18:59:59Z")).toBe("2026-10-03"); // 05:59:59 AEDT
      expect(active("2026-10-03T19:00:00Z")).toBe("2026-10-04"); // 06:00 AEDT
      // Clocks go back at 03:00 AEDT on 2026-04-05; the repeated hour still belongs to 2026-04-04.
      expect(closesAt("2026-04-04")).toBe("2026-04-05T06:00:00+10:00");
      expect(active("2026-04-04T16:30:00Z")).toBe("2026-04-04"); // 02:30 AEST, after the change
      expect(active("2026-04-04T19:59:59Z")).toBe("2026-04-04"); // 05:59:59 AEST
      expect(active("2026-04-04T20:00:00Z")).toBe("2026-04-05"); // 06:00 AEST
      expect(Result.getOrThrow(period("2026-04-04T20:00:00Z")).cutoff).toBe("06:00 next day");
    }),
  );

  it.effect("export roundtrip keeps exceptions and audits", () =>
    Effect.gen(function* () {
      const { store, seed } = yield* setup;
      yield* seed;
      const snapshot = (yield* store.request({ op: "export" })) as any;
      const other = yield* openStore(yield* tempDirectory);
      const restored = (yield* other.request({ op: "restore", snapshot })) as any;
      expect(restored.data_sha256).toBe(snapshot.data_sha256);
      expect((yield* other.counts).applicability_exceptions).toBe(3);
    }),
  );

  it.effect("dashboard cells use derived status and preserve durations", () =>
    Effect.gen(function* () {
      const { root, seed } = yield* setup;
      yield* seed;
      const result = yield* generate(root);
      const page = fs.readFileSync(result.path, "utf8");
      const row = (day: string) =>
        /<tr data-date="DAY".*?<\/tr>/s.source &&
        (new RegExp('<tr data-date="' + day + '".*?</tr>', "s").exec(page) as RegExpExecArray)[0];
      expect(row("2026-09-27")).toContain('data-field="water" data-status="not_done"');
      expect(row("2026-09-17")).toContain('data-field="fruit" data-status="not_applicable"');
      for (const day of ["2026-09-15", "2026-09-16"]) expect(row(day)).toContain("1:00");
      expect(row("2026-09-14")).toContain('data-field="wall_sit" data-status="not_applicable"');
      expect(page).toContain('data-rate-habit="wall_sit"');
    }),
  );

  it.effect("gap inside coverage is view-only and future not added", () =>
    Effect.sync(() => {
      const rows = [
        { date: "2026-09-01", fruit: true },
        { date: "2026-09-03", fruit: true },
      ];
      const result = Result.getOrThrow(statusReport(HABITS, rows, [], [], "2026-09-04T12:00:00+10:00"));
      expect(result.records.map((r) => r.date)).toEqual(["2026-09-01", "2026-09-02", "2026-09-03"]);
      expect(result.records[1]!.has_ritual).toBe(false);
      expect(result.records[1]!.habits.fruit.basis).toBe("missing_after_close");
      expect(rows).toHaveLength(2);
    }),
  );
});

export const unusedTableSql = TABLE_SQL;
