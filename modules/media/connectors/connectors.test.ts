// The media module's connectors, on made-up data alone: a profile's feed read as copies (a list left out, the review's
// length kept and never its words, a rewatch and a like); the feed's address from a username, none from a name
// Letterboxd would not allow; Audible's listening file (its columns assumed: read.ts) as one copy per audiobook, begun
// on its first day with the minutes listened; and the checks of its two kinds of event (events.ts).

import { describe, expect, it } from "vitest";
import { validateEvent } from "life-archive/sdk/testing.ts";
import { MEDIA_KINDS } from "../events.ts";
import { parseCsv } from "../server/csv.ts";
import { feedEntries, reviewLength } from "../server/letterboxd.ts";
import { listeningEntries } from "./audible-export/read.ts";
import { feedOf } from "./letterboxd-rss/read.ts";

const FEED = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:letterboxd="https://letterboxd.com" xmlns:tmdb="https://themoviedb.org" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel><title>Letterboxd - made-up member</title>
<item>
  <title>Quiet harbour, 2023 - ★★★★½</title>
  <link>https://letterboxd.com/made-up-member/film/quiet-harbour/</link>
  <guid isPermaLink="false">letterboxd-review-9001</guid>
  <letterboxd:watchedDate>2026-11-10</letterboxd:watchedDate>
  <letterboxd:rewatch>No</letterboxd:rewatch>
  <letterboxd:filmTitle>Quiet harbour</letterboxd:filmTitle>
  <letterboxd:filmYear>2023</letterboxd:filmYear>
  <letterboxd:memberRating>4.5</letterboxd:memberRating>
  <letterboxd:memberLike>Yes</letterboxd:memberLike>
  <tmdb:movieId>900001</tmdb:movieId>
  <description><![CDATA[ <p><img src="https://a.example.org/poster.jpg"/></p> <p>Made-up words &amp; more.</p> ]]></description>
</item>
<item>
  <title>The lantern keeper, 2019</title>
  <link>https://letterboxd.com/made-up-member/film/the-lantern-keeper/1/</link>
  <guid isPermaLink="false">letterboxd-watch-9002</guid>
  <letterboxd:watchedDate>2026-11-08</letterboxd:watchedDate>
  <letterboxd:rewatch>Yes</letterboxd:rewatch>
  <letterboxd:filmTitle>The lantern keeper</letterboxd:filmTitle>
  <letterboxd:filmYear>2019</letterboxd:filmYear>
  <tmdb:movieId>900002</tmdb:movieId>
  <description><![CDATA[ <p><img src="https://a.example.org/poster2.jpg"/></p> <p>Watched on Saturday November 8, 2026.</p> ]]></description>
</item>
<item>
  <title>A made-up list</title>
  <guid isPermaLink="false">letterboxd-list-9003</guid>
  <description><![CDATA[ <p>A list.</p> ]]></description>
</item>
</channel></rss>`;

describe("a Letterboxd profile's feed", () => {
  it("is a copy of each diary entry, a list left out, its review's length kept and never its words", () => {
    const events = feedEntries(FEED);
    expect(events).toEqual([
      { kind: "film-watch", id: "letterboxd-review-9001", title: "Quiet harbour", year: 2023, day: "2026-11-10", rating: 4.5, rewatch: false, liked: true, tmdb: "900001", letterboxd: "quiet-harbour", reviewChars: "Made-up words & more.".length },
      { kind: "film-watch", id: "letterboxd-watch-9002", title: "The lantern keeper", year: 2019, day: "2026-11-08", rewatch: true, liked: false, tmdb: "900002", letterboxd: "the-lantern-keeper" },
    ]);
    for (const event of events) expect(validateEvent(event, MEDIA_KINDS)).toEqual({ event });
    expect(JSON.stringify(events)).not.toContain("Made-up words");
    expect(reviewLength("<p>Watched on Saturday November 8, 2026.</p>")).toBe(0);
  });

  it("is read from the profile his username names, and from none until it is set", () => {
    expect(feedOf({ username: "made_up_member" })).toBe("https://letterboxd.com/made_up_member/rss/");
    expect(feedOf({})).toBeNull();
    expect(feedOf({ username: "../elsewhere" })).toBeNull();
  });
});

describe("Audible's listening file (its columns assumed)", () => {
  it("is one copy per audiobook, begun on its first day, with the minutes listened; a row it cannot read counted", () => {
    const rows = parseCsv(
      [
        "Start Date,Product Name,ASIN,Event Duration Milliseconds",
        "2026-10-02T21:00:00Z,The long way to the lighthouse,B0MADEUP01,1800000",
        "2026-10-01T08:00:00Z,The long way to the lighthouse,B0MADEUP01,1200000",
        "2026-10-05,Another made-up book,B0MADEUP02,600000",
        "not a day,Broken,B0MADEUP03,1",
      ].join("\r\n"),
    );
    const { events, unread } = listeningEntries(rows);
    expect(events).toEqual([
      { kind: "book-read", id: "audible/B0MADEUP01", title: "The long way to the lighthouse", format: "audio", asin: "B0MADEUP01", started: "2026-10-01", listenedMinutes: 50 },
      { kind: "book-read", id: "audible/B0MADEUP02", title: "Another made-up book", format: "audio", asin: "B0MADEUP02", started: "2026-10-05", listenedMinutes: 10 },
    ]);
    expect(unread).toBe(1);
    for (const event of events) expect(validateEvent(event, MEDIA_KINDS)).toEqual({ event });
  });

  it("counts a session once when the export's folder gives the file twice (its zip and the folder unpacked from it)", () => {
    const file = [
      "Start Date,Product Name,ASIN,Event Duration Milliseconds",
      "2026-10-02T21:00:00Z,The long way to the lighthouse,B0MADEUP01,1800000",
      "2026-10-01T08:00:00Z,The long way to the lighthouse,B0MADEUP01,1200000",
    ].join("\r\n");
    const { events } = listeningEntries([...parseCsv(file), ...parseCsv(file)]);
    expect(events).toEqual([
      { kind: "book-read", id: "audible/B0MADEUP01", title: "The long way to the lighthouse", format: "audio", asin: "B0MADEUP01", started: "2026-10-01", listenedMinutes: 50 },
    ]);
  });
});

describe("the checks of a film-watch and a book-read", () => {
  it("refuse a review's words, a rating off the scale, a day that is none, and a reading with no day", () => {
    const watch = { kind: "film-watch", id: "x", title: "Quiet harbour", day: "2026-11-10", rewatch: false };
    expect(validateEvent(watch, MEDIA_KINDS)).toEqual({ event: watch });
    expect(validateEvent({ ...watch, text: "words" }, MEDIA_KINDS)).toMatchObject({ error: expect.stringMatching(/no text/) });
    expect(validateEvent({ ...watch, rating: 4.2 }, MEDIA_KINDS)).toMatchObject({ error: expect.stringMatching(/halves/) });
    expect(validateEvent({ ...watch, day: "10/11/2026" }, MEDIA_KINDS)).toMatchObject({ error: expect.stringMatching(/day/) });
    const read = { kind: "book-read", id: "y", title: "A book", format: "print" };
    expect(validateEvent(read, MEDIA_KINDS)).toMatchObject({ error: expect.stringMatching(/started or finished/) });
    expect(validateEvent({ ...read, started: "2026-11-02", finished: "2026-11-01" }, MEDIA_KINDS)).toMatchObject({ error: expect.stringMatching(/after finished/) });
    expect(validateEvent({ ...read, format: "scroll", finished: "2026-11-01" }, MEDIA_KINDS)).toMatchObject({ error: expect.stringMatching(/format/) });
  });
});
