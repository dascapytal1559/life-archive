import { describe, expect, it } from "vitest";
import { type ArrayReaction, type NoticeRecord, pairedNotices, reactionNotice } from "./reactionNotices.ts";

describe("reactionNotice", () => {
  it("knows Instagram's two notices, and nothing else", () => {
    expect(reactionNotice("Reacted 🙌🏾 to your message ")).toEqual({ emoji: "🙌🏾" });
    expect(reactionNotice("Reacted ❤️ to your message")).toEqual({ emoji: "❤️" });
    expect(reactionNotice("Liked a message")).toEqual({ like: true });
    for (const text of ["See you at the climbing gym", "Reacted to your message", "I liked a message you sent", "liked a message", "Reacted 😂 to your story"]) {
      expect(reactionNotice(text), text).toBeNull();
    }
  });
});

describe("pairedNotices", () => {
  const notice = (sender: string, sentAt: number, emoji?: string): NoticeRecord<string> =>
    ({ sender, sentAt, notice: emoji === undefined ? { like: true } : { emoji } });
  const reaction = (actor: string, targetAt: number, emoji: string, at: number | null): ArrayReaction<string> => ({ actor, targetAt, emoji, at });

  it("pairs a timed reaction with its actor's notice within its second, the same emoji", () => {
    const exact = notice("Ada", 10_000_400, "🎉");
    const otherSecond = notice("Ada", 10_001_200, "🎉");
    const otherPerson = notice("Bo", 10_000_400, "🎉");
    const otherEmoji = notice("Ada", 20_000_100, "😂");
    const paired = pairedNotices([exact, otherSecond, otherPerson, otherEmoji], [
      reaction("Ada", 9_000_000, "🎉", 10_000_000),
      reaction("Ada", 19_000_000, "❤", 20_000_000),
    ]);
    expect([...paired]).toEqual([exact]);
  });

  it("matches emoji with or without their presentation selector, and a like with any", () => {
    const heart = notice("Ada", 5_000_000, "❤️");
    const like = notice("Ada", 6_000_900);
    expect(pairedNotices([heart, like], [reaction("Ada", 1, "❤", 5_000_000), reaction("Ada", 2, "👍", 6_000_000)]).size).toBe(2);
  });

  it("pairs an untimed reaction with its actor's next notice after the message, nearest message first, each once", () => {
    const first = notice("Ada", 3_000);
    const second = notice("Ada", 7_000);
    const third = notice("Ada", 9_000);
    const paired = pairedNotices([third, second, first], [
      reaction("Ada", 1_000, "❤", null),
      reaction("Ada", 5_000, "❤", null),
      // On a message after every notice: nothing to pair.
      reaction("Ada", 10_000, "❤", null),
    ]);
    expect(paired).toEqual(new Set([first, second]));
  });

  it("leaves unpaired a notice whose reaction is not in the arrays, and one only a timed reaction of another second could match", () => {
    const gone = notice("Ada", 50_000, "😮");
    const late = notice("Ada", 80_000, "😮");
    expect(pairedNotices([gone, late], [reaction("Ada", 10_000, "😮", 70_000)]).size).toBe(0);
  });
});
