import { describe, expect, it } from "vitest";
import { joinPieces, longClock, parsePiece, parseSegments, pieceStarts, speakerAt, speakerWords, turnsMarkdown } from "./voicePieces.ts";

describe("a long recording's pieces", () => {
  it("starts a 610 s piece every 610 s, the last one short", () => {
    // 1 h 43 min 6 s, as the 11 November class ran: eleven pieces, the last 86 s.
    const starts = pieceStarts(6186);
    expect(starts).toHaveLength(11);
    expect(starts.at(-1)).toBe(6100);
    expect(pieceStarts(610)).toEqual([0]);
    expect(pieceStarts(611)).toEqual([0, 610]);
    expect(pieceStarts(0)).toEqual([0]);
    expect(pieceStarts(25, 10)).toEqual([0, 10, 20]);
  });

  it("reads a piece's timed words, moved to the recording's time, and its text when it has none", () => {
    const json = JSON.stringify({
      text: "Good evening. Welcome back.",
      words: [{ word: "Good", start: 0, end: 0.2 }, { word: " evening.", start: 0.2, end: 0.6 }, { word: "", start: 1, end: 1 }, { word: "Welcome", start: 1.2 }],
    });
    expect(parsePiece(json, 610)).toEqual({
      text: "Good evening. Welcome back.",
      words: [{ word: "Good", start: 610, end: 610.2 }, { word: "evening.", start: 610.2, end: 610.6 }, { word: "Welcome", start: 611.2, end: 611.2 }],
    });
    expect(parsePiece(JSON.stringify({ text: " Only text. " }), 0)).toEqual({ text: "Only text.", words: [] });
  });

  it("reads the diarizer's stretches in order, and refuses output with none", () => {
    expect(parseSegments(JSON.stringify({ segments: [{ start: 5.3, end: 9.6, speaker: 2 }, { start: 0, end: 5.5, speaker: 1 }, { start: 1 }] }))).toEqual([
      { start: 0, end: 5.5, speaker: 1 },
      { start: 5.3, end: 9.6, speaker: 2 },
    ]);
    expect(() => parseSegments("{}")).toThrow(/no segments/);
  });

  it("gives a word to the speaker covering most of it, else the nearest within a second, else no one", () => {
    const segments = [{ start: 0, end: 5.5, speaker: 1 }, { start: 5.3, end: 9.6, speaker: 2 }, { start: 20, end: 30, speaker: 1 }];
    expect(speakerAt(segments, 5.2, 5.4)).toBe(1);
    expect(speakerAt(segments, 5.4, 6)).toBe(2);
    expect(speakerAt(segments, 10, 10.2)).toBe(2);
    expect(speakerAt(segments, 19.5, 19.5)).toBe(1);
    expect(speakerAt(segments, 14, 15)).toBeNull();
  });

  it("joins the pieces into turns that change with the speaker, across a piece's edge", () => {
    const segments = [{ start: 0, end: 12, speaker: 1 }, { start: 12, end: 30, speaker: 2 }];
    const pieces = [
      { start: 0, text: "Hello there. Welcome.", words: [{ word: "Hello", start: 1, end: 1.4 }, { word: "there.", start: 1.4, end: 2 }, { word: "Welcome.", start: 8, end: 9 }] },
      { start: 10, text: "Thanks. A question.", words: [{ word: "Thanks.", start: 11, end: 11.5 }, { word: "A", start: 13, end: 13.2 }, { word: "question.", start: 13.2, end: 14 }] },
      { start: 20, text: "", words: [] },
    ];
    const turns = joinPieces(pieces, segments);
    expect(turns).toEqual([
      { start: 1, speaker: 1, text: "Hello there. Welcome. Thanks." },
      { start: 13, speaker: 2, text: "A question." },
    ]);
    expect(speakerWords(turns)).toBe("Speaker 1 4 words, Speaker 2 2 words");
    expect(turnsMarkdown(turns)).toBe("**[0:00:01] Speaker 1:** Hello there. Welcome. Thanks.\n\n**[0:00:13] Speaker 2:** A question.");
  });

  it("makes each piece one turn, led by its start, when no diarizer ran or a piece has no word times", () => {
    const pieces = [
      { start: 0, text: "First piece.", words: [{ word: "First", start: 3, end: 3.5 }, { word: "piece.", start: 3.5, end: 4 }] },
      { start: 610, text: "Second piece, untimed.", words: [] },
    ];
    const turns = joinPieces(pieces, null);
    expect(turns).toEqual([{ start: 0, speaker: null, text: "First piece." }, { start: 610, speaker: null, text: "Second piece, untimed." }]);
    expect(speakerWords(turns)).toBe("");
    expect(turnsMarkdown(turns)).toBe("**[0:00:00]** First piece.\n\n**[0:10:10]** Second piece, untimed.");
    expect(joinPieces([pieces[1]!], [{ start: 0, end: 700, speaker: 1 }])).toEqual([{ start: 610, speaker: null, text: "Second piece, untimed." }]);
  });

  it("writes times with hours always", () => {
    expect(longClock(0)).toBe("0:00:00");
    expect(longClock(6185.9)).toBe("1:43:05");
  });
});
