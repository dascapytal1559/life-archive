// The once-only backfill of workout times from their words (src/workoutTimes.ts), on made-up workouts only: each clock
// his wall clock when he reported it (a small-hours start on the morning it was told, moving the workout to the evening
// before), the logging agent's inferences never taken as his, what it leaves untimed and why, and that it gives the
// time through rituals' own correct, once, re-timing what an earlier run read otherwise.
import { expect, layer } from "@effect/vitest";
import { Effect, Result } from "effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as path from "node:path";
import { call } from "../src/localClient.ts";
import { microsOf } from "../src/habitEvents.ts";
import { isoformatLocal, type Micros } from "../src/instants.ts";
import { openStore } from "../src/store.ts";
import { backfillWorkoutTimes, checkInIn, clockMinutes, correction, plan, receiptIn, statedTime, type Change } from "../src/workoutTimes.ts";
import { tempDirectory } from "./helpers/fixtures.ts";

const at = (stamp: string): Micros => Result.getOrThrow(microsOf(stamp));
const local = (micros: Micros | null) => (micros === null ? null : isoformatLocal(micros));

/** Told at the close of ritual date 2026-11-11 (05:59:59 the next morning), as a workout with no receipt is. */
const CLOSE = at("2026-11-12T05:59:59+11:00");

/** A made-up workout's words, and what the backfill reads, told at CLOSE: [start, end] in Melbourne time (both null: no time of his, so its receipts answer), or why none. */
const CASES: ReadonlyArray<readonly [string, readonly [string | null, string | null] | string]> = [
  ["2 hours; 19:30 to 21:30 (7:30pm to 9:30pm) Tuesday +11:00. Zones: 60% zone 1, 40% zone 2.", ["2026-11-11T19:30:00+11:00", "2026-11-11T21:30:00+11:00"]],
  ["140 minutes; 23:15 (11:15pm) Wed 11 Nov 2026 to 01:35 (1:35am) Thu 12 Nov 2026 +11:00.", ["2026-11-11T23:15:00+11:00", "2026-11-12T01:35:00+11:00"]],
  ["4.5 hours walking, of an evening out (19:00 to midnight Thu).", ["2026-11-11T19:00:00+11:00", "2026-11-12T00:00:00+11:00"]],
  // The agent's inferred end is not his: his stated start alone is read.
  ["20 minutes; started 15:30 (3:30pm), end inferred 15:50. Zones: 80% zone 2, 20% zone 3.", ["2026-11-11T15:30:00+11:00", null]],
  ["15 minutes; ended about 18:24, start inferred about 18:09.", [null, "2026-11-11T18:24:00+11:00"]],
  ["Easy spin, started at 6:45am.", ["2026-11-11T06:45:00+11:00", null]],
  ["Ended about 18:24.", [null, "2026-11-11T18:24:00+11:00"]],
  // A "7:30" with no am or pm is whichever came last before he said it.
  ["Started 7:30, felt good.", ["2026-11-11T19:30:00+11:00", null]],
  ["Squats: 60 kg x 5. Notes: squat finished at 55kg, bit sketch.", [null, null]],
  ["Gym: yes (push, in progress, logged 23:10)\n- bench: 20kg x10 (logged 23:23)", [null, null]],
  ["Started 15:30; after a puncture, started 16:10.", "its words give more than one start"],
  // Gym words are not clocks: "2 AMRAPs" is no 2 am.
  ["Finished 2 AMRAPs, then started 3 amrap rounds.", [null, null]],
  // Lap times, paces and typos read as a span: listed, not given a day-long or made-up time.
  ["Walk splits 10:12 - 10:05.", "its start to its end is over 8 hours and it states no duration"],
  ["2 hours ride, pace 10:30 to 11:00 /km.", "its start to its end disagrees with the duration it states"],
  ["40 minutes; started 18:00, ended 17:50.", "its start to its end disagrees with the duration it states"],
];

/** A source import of made-up workouts, as rituals' first workouts came in: no time fields at all. */
const legacy = (workouts: ReadonlyArray<{ id: string; date: string; type: string; details: string }>) => ({
  op: "import",
  bundle: { format: "ritual-source-import-v1", documents: [], checkpoints: [], rituals: [], workouts, uncertainties: ["Made-up workouts for a test."] },
});

/** A made-up later report that changed a workout's words, received at `received`. */
const reworded = (id: string, revision: number, details: string, received: string) => ({
  op: "correct", entity: "workouts", id, patch: { details }, expected_revision: revision, reason: "He said more",
  request_id: `made-up-report:${id}:${received}`, source_text: `Made-up words. Source ID made-up-report. Received at ${received}.`,
});

layer(NodeServices.layer, { excludeTestServices: true })("workout times backfill", (it) => {
  it("reads only the times its words make clear, each as his clock when he told it", () => {
    for (const [words, expected] of CASES) {
      const said = statedTime(words, () => CLOSE);
      if (typeof expected === "string") expect(said, words).toEqual({ unclear: expected });
      else expect("unclear" in said ? said : [local(said.start), local(said.end)], words).toEqual(expected);
    }
    expect([clockMinutes("11:15pm"), clockMinutes("12am"), clockMinutes("07:30"), clockMinutes("7:30"), clockMinutes("midnight"), clockMinutes("25:00")]).toEqual([[1395], [0], [450], [450, 1170], [0], null]);
    // Only the agent's inference: nothing of his, the inference kept aside for the receipt to answer.
    expect(statedTime("15 minutes; start inferred about 18:09, end inferred 18:24.", () => CLOSE)).toEqual({
      start: null, end: null, words: [], inferred: ["start inferred about 18:09", "end inferred 18:24"],
    });
  });

  it("places a small-hours time on the morning he told it, never in the future", () => {
    const early = (told: string) => {
      const said = statedTime("30 minutes run, started 05:30.", () => at(told));
      return "unclear" in said ? said : local(said.start);
    };
    // Told at 07:00 on 11 November: that morning, ritual date 10 November.
    expect(early("2026-11-11T07:00:00+11:00")).toBe("2026-11-11T05:30:00+11:00");
    expect(early("2026-11-11T05:45:00+11:00")).toBe("2026-11-11T05:30:00+11:00");
    // Told before 05:30: the morning before.
    expect(early("2026-11-11T05:00:00+11:00")).toBe("2026-11-10T05:30:00+11:00");
    // Before daylight saving began (4 October 2026), Melbourne is +10:00.
    expect(statedTime("started 18:00", () => at("2026-09-20T20:00:00+10:00"))).toMatchObject({ start: at("2026-09-20T18:00:00+10:00") });
  });

  it("reads a receipt as source texts have written it", () => {
    expect([
      receiptIn("Words. Received at 2026-10-03T12:00:00Z (2026-10-03 22:00:00 local)."),
      receiptIn("Words (received 2026-10-18T00:27+11:00, exact)."),
      receiptIn("Received at telegram 2026-11-11T18:26:24+11:00 (processing stamp)."),
      receiptIn("Words, received 2026-11-02 01:22 local."),
      receiptIn("received_at not exposed; words."),
    ].map(local)).toEqual(["2026-10-03T22:00:00+10:00", "2026-10-18T00:27:00+11:00", "2026-11-11T18:26:24+11:00", "2026-11-02T01:22:00+11:00", null]);
  });

  it("takes his wall clock from what else kept it: when his words say he logged it, the agent's writes, an older log's check-in", () => {
    const change = (id: number, action: string, recorded_at: string, details: string, source_text = "Made-up words, no receipt.") => ({
      id, action, request_id: `made-up-${id}`, recorded_at, source_text, after_json: JSON.stringify({ details }),
    });
    const workout = (id: string, date: string, details: string, type = "gym") => ({ id, date, type, title: null, details, basis: null, revision: 1 });
    const IMPORTED = "2026-09-30T17:13:11.942674Z";
    const planned = plan(
      [
        workout("w-grok", "2026-08-24", "Walk."),
        workout("w-logged", "2026-09-30", "Gym push (logged 23:10)\n- bench (logged 23:45)"),
        workout("w-late", "2026-10-02", "Bike 60 min."),
        workout("w-written", "2026-10-09", "Gym pull."),
        workout("w-run", "2026-10-07", "Run 7k.", "run"),
        workout("w-ride", "2026-10-07", "Ride, 40 minutes.", "bike"),
      ],
      new Map([
        ["w-grok", [change(1, "import", IMPORTED, "Walk.")]],
        ["w-logged", [change(2, "import", IMPORTED, "Gym push (logged 23:10)\n- bench (logged 23:45)")]],
        // First written six days after its day: no write of it that day.
        ["w-late", [change(3, "workout_add", "2026-10-08T07:23:57.065104Z", "Bike 60 min.")]],
        // Written as he reported it, set by set.
        ["w-written", [change(4, "workout_add", "2026-10-09T12:16:21.342000Z", "Gym pull."), change(5, "correct", "2026-10-09T12:52:35.325000Z", "Gym pull.")]],
        // A run and a ride told over two messages, not logged as he went: no start, but from a stated duration.
        ["w-run", [change(6, "workout_add", "2026-10-07T08:27:40Z", "Run 7k.", "Made-up. Received at 2026-10-07T19:27:36+11:00."), change(7, "correct", "2026-10-07T08:29:20Z", "Run 7k.", "Made-up. Received at 2026-10-07T19:29:16+11:00.")]],
        ["w-ride", [change(8, "workout_add", "2026-10-07T08:27:40Z", "Ride, 40 minutes.", "Made-up. Received at 2026-10-07T19:27:36+11:00."), change(9, "correct", "2026-10-07T08:29:20Z", "Ride, 40 minutes.", "Made-up. Received at 2026-10-07T19:29:16+11:00.")]],
      ]),
      at("2026-11-13T12:00:00+11:00"),
      new Map([
        ["2026-08-24", at("2026-08-25T01:01:00+10:00")],
        ["2026-09-30", at("2026-09-30T22:55:00+10:00")],
      ]),
    );
    expect(planned.map((p) => ("to" in p ? [p.id, p.to.basis === "unknown" ? null : p.by, local(p.to.started_at), local(p.to.ended_at), p.to.basis] : p))).toEqual([
      ["w-grok", "check-in", null, "2026-08-25T01:01:00+10:00", "message_received"],
      // The times its words say he logged it win over the check-in.
      ["w-logged", "logged", "2026-09-30T23:10:00+10:00", "2026-09-30T23:45:00+10:00", "message_received"],
      ["w-late", null, null, null, "unknown"],
      ["w-written", "written", "2026-10-09T23:16:21+11:00", "2026-10-09T23:52:35+11:00", "message_received"],
      ["w-run", "receipt", null, "2026-10-07T19:29:16+11:00", "message_received"],
      ["w-ride", "receipt", "2026-10-07T18:49:16+11:00", "2026-10-07T19:29:16+11:00", "message_received"],
    ]);
    expect([
      checkInIn("- Showed up: 2026-08-25 01:01 AEST (nudge was 22:00)", "2026-08-24"),
      checkInIn("- Showed up: 22:55 AEST", "2026-09-30"),
      checkInIn("- Showed up: 01:10 AEST", "2026-08-28"),
      checkInIn("- Wall sit: yes", "2026-08-28"),
    ].map(local)).toEqual(["2026-08-25T01:01:00+10:00", "2026-09-30T22:55:00+10:00", "2026-08-29T01:10:00+10:00", null]);
  });

  it.effect("lists, then gives each workout its time through correct, once, and leaves the rest untimed with why", () =>
    Effect.gen(function* () {
      const root = yield* tempDirectory;
      yield* Effect.scoped(
        Effect.gen(function* () {
          const store = yield* openStore(path.join(root, "data"));
          yield* store.request(
            legacy([
              { id: "w-range", date: "2026-10-27", type: "walk", details: CASES[0]![0] },
              { id: "w-midnight", date: "2026-11-11", type: "walk", details: CASES[1]![0] },
              { id: "w-start", date: "2026-11-11", type: "bike", details: CASES[3]![0] },
              { id: "w-sets", date: "2026-10-20", type: "gym legs", details: CASES[8]![0] },
              { id: "w-early", date: "2026-11-11", type: "run", details: "30 minutes run." },
              { id: "w-inferred", date: "2026-11-11", type: "bike", details: "15 minutes ride." },
              { id: "w-guess", date: "2026-10-21", type: "bike", details: "15 minutes; end inferred 18:24." },
              { id: "w-earlier", date: "2026-10-22", type: "bike", details: CASES[4]![0] },
              { id: "w-puncture", date: "2026-10-19", type: "bike", details: "Started 15:30; after a puncture, started 16:10." },
              { id: "w-logged", date: "2026-11-11", type: "gym push", details: "Gym push." },
              { id: "w-late", date: "2026-11-09", type: "walk", details: "Walk." },
              { id: "w-hour", date: "2026-11-11", type: "gym legs", details: "Gym legs, 60 minutes." },
            ]),
          );
          // Logged set by set too, but its words say how long: the duration wins over the receipts' span.
          yield* store.request(reworded("w-hour", (yield* store.revision("workouts", "w-hour")), "Gym legs, 60 minutes. Squats 60kg x5.", "2026-11-11T17:10:00+11:00"));
          yield* store.request(reworded("w-hour", (yield* store.revision("workouts", "w-hour")), "Gym legs, 60 minutes. Squats 60kg x5. Lunges x10.", "2026-11-11T17:30:00+11:00"));
          // A gym session logged set by set, in two reports that day, and a walk first told two days after its day.
          yield* store.request(reworded("w-logged", (yield* store.revision("workouts", "w-logged")), "Gym push. Bench 20kg x10.", "2026-11-11T19:00:00+11:00"));
          yield* store.request(reworded("w-logged", (yield* store.revision("workouts", "w-logged")), "Gym push. Bench 20kg x10. Dips x8.", "2026-11-11T19:40:00+11:00"));
          yield* store.request(reworded("w-late", (yield* store.revision("workouts", "w-late")), "Walk, an hour.", "2026-11-11T10:00:00+11:00"));
          // His later reports, each with its receipt: a run logged on the calendar date of its small-hours start, and a
          // ride the agent timed only by its own inference.
          yield* store.request(reworded("w-early", (yield* store.revision("workouts", "w-early")), "30 minutes run, started 05:30.", "2026-11-11T07:00:00+11:00"));
          yield* store.request(reworded("w-inferred", (yield* store.revision("workouts", "w-inferred")), "15 minutes; start inferred about 18:09, end inferred 18:24.", "2026-11-11T18:26:24+11:00"));
          // An earlier run of the backfill took the agent's inferred start as his, under the id a correction of it was once always given.
          yield* store.request({
            op: "correct", entity: "workouts", id: "w-earlier", patch: { started_at: "2026-10-22T18:09:00+11:00", ended_at: "2026-10-22T18:24:00+11:00", basis: "user_stated" },
            expected_revision: yield* store.revision("workouts", "w-earlier"), reason: "An earlier backfill", request_id: "backfill-workout-times:wall-clock:w-earlier", source_text: "Made-up earlier backfill.",
          });
          // One logged since with its time: the backfill leaves it alone.
          yield* store.request({ op: "workout_add", record: { date: "2026-11-01", type: "run", details: "started 08:00", basis: "unknown" }, request_id: "said-unknown", source_text: "Fictional." });
        }),
      );
      const dry = (yield* backfillWorkoutTimes(false, root)) as any;
      expect(dry.applied).toBe(false);
      // In the order rituals reads them: by date, then id.
      expect(dry.timed.map((t: any) => [t.id, t.moves_to ?? null, t.started_at, t.ended_at, t.basis, t.was])).toEqual([
        // No time in its words and no receipt kept: no wall clock exists for it.
        ["w-sets", null, null, null, "unknown", null],
        ["w-guess", null, null, null, "unknown", null],
        ["w-earlier", null, null, "2026-10-22T18:24:00+11:00", "user_stated", "user_stated"],
        ["w-range", null, "2026-10-27T19:30:00+11:00", "2026-10-27T21:30:00+11:00", "user_stated", null],
        // Its only receipt came two days after its day.
        ["w-late", null, null, null, "unknown", null],
        ["w-early", "2026-11-10", "2026-11-11T05:30:00+11:00", null, "user_stated", null],
        ["w-hour", null, "2026-11-11T16:30:00+11:00", "2026-11-11T17:30:00+11:00", "message_received", null],
        ["w-inferred", null, null, "2026-11-11T18:26:24+11:00", "message_received", null],
        // Logged set by set: its first report's receipt to its last.
        ["w-logged", null, "2026-11-11T19:00:00+11:00", "2026-11-11T19:40:00+11:00", "message_received", null],
        ["w-midnight", null, "2026-11-11T23:15:00+11:00", "2026-11-12T01:35:00+11:00", "user_stated", null],
        ["w-start", null, "2026-11-11T15:30:00+11:00", null, "user_stated", null],
      ]);
      expect(dry.left_untimed).toEqual([{ id: "w-puncture", date: "2026-10-19", why: "its words give more than one start" }]);
      expect(dry.already_timed).toBe(1);
      expect(JSON.stringify(dry)).not.toContain("Zones");
      const read = () => call({ op: "workouts", from: "2026-10-01", to: "2026-11-11" }, root).pipe(Effect.map((r: any) => new Map((r.records as Array<any>).map((w) => [w.id, w]))));
      expect((yield* read()).get("w-early").basis).toBeNull();

      const applied = (yield* backfillWorkoutTimes(true, root)) as any;
      expect(applied.timed.map((t: any) => t.replayed)).toEqual(Array(11).fill(false));
      expect(applied.timed.find((t: any) => t.id === "w-hour")).toMatchObject({ type: "gym legs", title: null });
      const after = yield* read();
      expect([after.get("w-midnight").started_at, after.get("w-midnight").ended_at, after.get("w-midnight").basis]).toEqual(["2026-11-11T12:15:00Z", "2026-11-11T14:35:00Z", "user_stated"]);
      expect([after.get("w-early").date, after.get("w-early").started_at]).toEqual(["2026-11-10", "2026-11-10T18:30:00Z"]);
      // A time from his report's receipt is its time (message_received), and rituals keeps it as when he told it too.
      expect([after.get("w-inferred").ended_at, after.get("w-inferred").basis, after.get("w-inferred").received_at]).toEqual(["2026-11-11T07:26:24Z", "message_received", "2026-11-11T07:26:24Z"]);
      expect([after.get("w-earlier").started_at, after.get("w-earlier").ended_at]).toEqual([null, "2026-10-22T07:24:00Z"]);
      expect([after.get("w-sets").basis, after.get("w-puncture").basis]).toEqual(["unknown", null]);
      expect([after.get("w-logged").started_at, after.get("w-logged").ended_at, after.get("w-logged").basis, after.get("w-logged").received_at]).toEqual(["2026-11-11T08:00:00Z", "2026-11-11T08:40:00Z", "message_received", "2026-11-11T08:40:00Z"]);
      const history = (yield* call({ op: "history", entity: "workouts", id: "w-start" }, root)) as Array<any>;
      expect(history.at(-1)).toMatchObject({ action: "correct", request_id: expect.stringMatching(/^backfill-workout-times:wall-clock:w-start:[0-9a-f]{16}$/) });
      expect(history.at(-1).source_text).toContain('"started 15:30"');
      expect(history.at(-1).source_text).toContain('inference ("end inferred 15:50") is not his and is not kept');
      // Once given, a workout is timed: a second run has nothing left to give but what stays unclear.
      const again = (yield* backfillWorkoutTimes(true, root)) as any;
      expect([again.timed, again.left_untimed.map((u: any) => u.id)]).toEqual([[], ["w-puncture"]]);
    }),
  );

  it.effect("lists a correction rituals refuses as untimed with its reason, and still gives the rest their time", () =>
    Effect.gen(function* () {
      const root = yield* tempDirectory;
      yield* Effect.scoped(
        Effect.gen(function* () {
          const store = yield* openStore(path.join(root, "data"));
          yield* store.request(
            legacy([
              { id: "w-refused", date: "2026-10-20", type: "walk", details: CASES[0]![0] },
              { id: "w-after", date: "2026-10-27", type: "bike", details: CASES[3]![0] },
            ]),
          );
        }),
      );
      // The request id the backfill's correction will have, already used for something else, so rituals refuses it.
      const records = ((yield* call({ op: "workouts", from: "2026-10-01", to: "2026-10-31" }, root)) as any).records as Array<Record<string, unknown>>;
      const history = (yield* call({ op: "history", entity: "workouts", id: "w-refused" }, root)) as Array<Change>;
      const planned = plan(records, new Map([["w-refused", history]]), at("2026-11-14T12:00:00+11:00")).find((p) => p.id === "w-refused")!;
      if ("unclear" in planned) throw new Error(planned.unclear);
      const { request_id } = correction(planned);
      yield* Effect.scoped(
        Effect.gen(function* () {
          const store = yield* openStore(path.join(root, "data"));
          yield* store.request({ op: "workout_add", record: { date: "2026-10-21", type: "run", details: "Fictional.", basis: "unknown", started_at: null, ended_at: null }, request_id, source_text: "Fictional." });
        }),
      );
      const applied = (yield* backfillWorkoutTimes(true, root)) as any;
      expect(applied.left_untimed).toEqual([{ id: "w-refused", date: "2026-10-20", why: "rituals refused its correction: request_id already used for different content" }]);
      expect(applied.timed.map((t: any) => [t.id, t.replayed])).toEqual([["w-after", false]]);
      const after = new Map(((yield* call({ op: "workouts", from: "2026-10-01", to: "2026-10-31" }, root)) as any).records.map((w: any) => [w.id, w]));
      expect([(after.get("w-refused") as any).basis, (after.get("w-after") as any).basis]).toEqual([null, "user_stated"]);
    }),
  );
});
