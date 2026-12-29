import { describe, expect, it } from "vitest";
import { Schema, wallClock } from "life-archive/sdk/server.ts";
import { DEFAULT_KINDS, KindSettingsSchema, kindSaid, kindSettings, named, recordingKind, speakerCheck, speakerPoints } from "./kind.ts";

// Made-up recordings: places, people and lengths of no one's.
const WEDNESDAY_EVENING = wallClock("2026-11-04", "19:00");
const THURSDAY_NIGHT = wallClock("2026-11-05", "02:00");
const OWN = kindSettings({
  people: ["Riley"],
  conversationPlaces: ["Medical Clinic", "Hospital"],
  monologuePlaces: ["Example Park", "Sample St"],
  longWeekdays: [{ day: "Wednesday", why: "a weekly class" }],
});
const oneVoice = (seconds: number) => [{ start: 0, end: seconds, speaker: 1 }];
/** `seconds` of a main voice, then `other` seconds of a second. */
const twoVoices = (seconds: number, other: number) => [{ start: 0, end: seconds - other, speaker: 1 }, { start: seconds - other, end: seconds, speaker: 2 }];

describe("the speaker check", () => {
  it("counts the voices and the talk by every voice but the main one, however the stretches fall", () => {
    expect(speakerCheck([])).toEqual({ speakers: 0, otherSeconds: 0, talkSeconds: 0 });
    expect(speakerCheck(oneVoice(100))).toEqual({ speakers: 1, otherSeconds: 0, talkSeconds: 100 });
    // A teacher talks nearly all of it; three others ask now and then.
    expect(speakerCheck([{ start: 0, end: 50, speaker: 2 }, { start: 50, end: 70, speaker: 1 }, { start: 70, end: 90, speaker: 2 }, { start: 90, end: 100, speaker: 3 }]))
      .toEqual({ speakers: 3, otherSeconds: 30, talkSeconds: 100 });
  });

  it("scores none at all fully against, a few seconds nothing, and a minute or more fully for, on a log scale", () => {
    expect(speakerPoints(0, DEFAULT_KINDS)).toBe(-3);
    expect(speakerPoints(5, DEFAULT_KINDS)).toBe(0);
    expect(speakerPoints(2, DEFAULT_KINDS)).toBeCloseTo(-1.11, 2);
    expect(speakerPoints(30, DEFAULT_KINDS)).toBeCloseTo(2.16, 2);
    expect(speakerPoints(60, DEFAULT_KINDS)).toBe(3);
    expect(speakerPoints(6000, DEFAULT_KINDS)).toBe(3);
  });
});

describe("a recording's kind", () => {
  it("takes a short recording of one voice for a monologue", () => {
    const call = recordingKind({ title: "Example Park 4", startedAt: THURSDAY_NIGHT, seconds: 1200, speakers: oneVoice(1200) }, OWN);
    expect(call).toEqual({
      kind: "monologue",
      score: -5,
      decidedBy: "score",
      signals: [
        { signal: "speakers", points: -3, said: "one voice, no other at all" },
        { signal: "length", points: -0.5, said: "20 min, not over 1 h" },
        { signal: "place", points: -1.5, said: "recorded at Example Park, a place he journals" },
      ],
    });
    expect(kindSaid(call)).toBe("monologue, score -5 (speakers -3, length -0.5, place -1.5)");
  });

  it("takes a long Wednesday evening class, its teacher talking nearly all of it, for a conversation", () => {
    const call = recordingKind({ title: "Community Hall", startedAt: WEDNESDAY_EVENING, seconds: 7200, speakers: twoVoices(7200, 150) }, OWN);
    expect(call.kind).toBe("conversation");
    expect(call.score).toBe(7);
    expect(call.signals.map((s) => [s.signal, s.points])).toEqual([["speakers", 3], ["length", 3], ["weekday", 1]]);
    expect(call.signals[0]!.said).toBe("2 voices; 150 s of talk by voices other than the main one (5 s says nothing either way, 60 s or more is a conversation)");
    expect(call.signals[2]!.said).toBe("a long one on a Wednesday (a weekly class)");
  });

  it("weighs a long recording against a far side barely heard, and lets a place tip a doubtful one", () => {
    // A call on the Mac's speakers: two hours, the far side heard for two seconds, at home.
    const call = { title: "Sample St 10", startedAt: THURSDAY_NIGHT, seconds: 7200, speakers: twoVoices(7200, 2) };
    expect(recordingKind(call)).toMatchObject({ kind: "conversation", score: 1.89 });
    expect(recordingKind(call, OWN)).toMatchObject({ kind: "conversation", score: 0.39 });
    // A long walk alone is a monologue: one voice outweighs its length.
    expect(recordingKind({ title: null, startedAt: THURSDAY_NIGHT, seconds: 4000, speakers: oneVoice(4000) }).kind).toBe("monologue");
    // A short visit with a few seconds of another voice says little; at a hospital it is a conversation.
    const doubtful = { startedAt: THURSDAY_NIGHT, seconds: 170, speakers: twoVoices(170, 6) };
    expect(recordingKind({ ...doubtful, title: null }, OWN).kind).toBe("monologue");
    expect(recordingKind({ ...doubtful, title: "City Hospital" }, OWN).kind).toBe("conversation");
  });

  it("never leaves one unclear: no speaker check, and a score of nothing, are a monologue", () => {
    const none = recordingKind({ title: null, startedAt: THURSDAY_NIGHT, seconds: 600, speakers: { none: "NeMo-Speech.cpp is not on this Mac" } });
    expect(none).toMatchObject({ kind: "monologue", score: -0.5 });
    expect(none.signals[0]).toEqual({ signal: "speakers", points: null, said: "no speaker check: NeMo-Speech.cpp is not on this Mac" });
    expect(kindSaid(none)).toBe("monologue, score -0.5 (length -0.5, no speaker check)");
    expect(recordingKind({ title: null, startedAt: THURSDAY_NIGHT, seconds: 600, speakers: [] }).signals[0]).toEqual({ signal: "speakers", points: null, said: "no speaker check: the diarizer heard no one" });
    const even = kindSettings({ weights: { short: 0 } });
    expect(recordingKind({ title: null, startedAt: THURSDAY_NIGHT, seconds: 600, speakers: twoVoices(600, 5) }, even)).toMatchObject({ kind: "monologue", score: 0 });
  });

  it("decides outright from a title he typed: a kind of conversation, a person, or a journal", () => {
    const alone = { startedAt: THURSDAY_NIGHT, seconds: 600, speakers: oneVoice(600) };
    expect(recordingKind({ ...alone, title: "Team meeting" }, OWN)).toEqual({
      kind: "conversation", score: null, decidedBy: "title", signals: [{ signal: "title", points: null, said: "the title says \"meeting\", so a conversation" }],
    });
    expect(recordingKind({ ...alone, title: "With riley at lunch" }, OWN)).toMatchObject({ kind: "conversation", decidedBy: "title" });
    expect(kindSaid(recordingKind({ ...alone, title: "Birth CLASS 3" }, OWN))).toBe("conversation, by its title");
    const many = { startedAt: WEDNESDAY_EVENING, seconds: 7200, speakers: twoVoices(7200, 3000) };
    expect(recordingKind({ ...many, title: "Journal, long" }, OWN)).toMatchObject({ kind: "monologue", decidedBy: "title" });
    // Whole words only: a street whose name holds "call" or "class" is no call or class.
    expect(recordingKind({ ...alone, title: "Recall St" }, OWN).decidedBy).toBe("score");
    expect(recordingKind({ ...alone, title: "Classic Ave" }, OWN).decidedBy).toBe("score");
  });
});

describe("its settings", () => {
  it("names whole words and phrases, any case, any spacing", () => {
    expect(named("Example  Way Reserve 4", ["example way reserve"])).toBe("example way reserve");
    expect(named("Sample St 2", ["Sample St"])).toBe("Sample St");
    expect(named("Sample Street", ["Sample St"])).toBeNull();
    expect(named("A (made-up) title", ["made-up"])).toBe("made-up");
  });

  it("keeps each default a key leaves out, and refuses what the schema does not know", () => {
    const own = kindSettings({ monologuePlaces: ["Example Park"], weights: { place: 3 }, otherVoiceSeconds: { full: 120 } });
    expect(own.monologuePlaces).toEqual(["Example Park"]);
    expect(own.conversationWords).toEqual(DEFAULT_KINDS.conversationWords);
    expect(own.weights).toEqual({ ...DEFAULT_KINDS.weights, place: 3 });
    expect(own.otherVoiceSeconds).toEqual({ neutral: 5, full: 120 });
    expect(kindSettings(undefined)).toBe(DEFAULT_KINDS);
    const decode = Schema.decodeUnknownSync(KindSettingsSchema);
    expect(() => decode({ longWeekdays: [{ day: "Wensday" }] }, { onExcessProperty: "error" })).toThrow();
    expect(() => decode({ placez: [] }, { onExcessProperty: "error" })).toThrow();
    expect(decode({ longWeekdays: [{ day: "Wednesday", why: "a class" }], otherVoiceSeconds: { neutral: 3 } }, { onExcessProperty: "error" }))
      .toEqual({ longWeekdays: [{ day: "Wednesday", why: "a class" }], otherVoiceSeconds: { neutral: 3 } });
  });
});
