// An Instagram post's pictures as a fetch keeps them (fetch.ts's keepPictures): its own files at full size when the
// host's yt-dlp brought them (ytdlp.ts), a single picture's or each of a carousel's, and the screenshots of its page
// left unasked for; else those screenshots, with `originals` missing and why, so an agent says what it has is a
// screenshot. Made-up files only: no Space, no Instagram.

import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { type FetchedFile, keepPictures, turnedThrough } from "./fetch.ts";
import { VisitFailed } from "./host.ts";
import type { Original } from "./ytdlp.ts";

const shot = (i: number): FetchedFile => ({ path: `/made-up/fetch/picture-${i}.png`, name: `picture-${i}.png`, mime: "image/png" });

/** Screenshots that note whether they were asked for: the carousel's are taken by clicking through it, so only when needed. */
const screenshots = (files: readonly FetchedFile[]) => {
  const asked = { times: 0 };
  return { asked, effect: Effect.sync(() => (asked.times++, files)) };
};

const keep = (originals: Effect.Effect<readonly Original[], VisitFailed>, shots: ReturnType<typeof screenshots>) => Effect.runPromise(keepPictures(originals, shots.effect));

describe("an Instagram post's pictures as kept", () => {
  it("keeps a single picture's own file in place of the screenshot, missing nothing", async () => {
    const shots = screenshots([shot(1)]);
    const kept = await keep(Effect.succeed([{ path: "/made-up/fetch/original-1.jpg", mime: "image/jpeg" }]), shots);
    expect(kept).toEqual({ files: [{ path: "/made-up/fetch/original-1.jpg", name: "picture-1.jpg", mime: "image/jpeg" }], missing: [] });
    expect(shots.asked.times).toBe(0);
  });

  it("keeps each of a carousel's own files, in order and by type, without clicking through it", async () => {
    const shots = screenshots([shot(1), shot(2), shot(3)]);
    const kept = await keep(
      Effect.succeed([
        { path: "/made-up/fetch/original-01.jpg", mime: "image/jpeg" },
        { path: "/made-up/fetch/original-02.webp", mime: "image/webp" },
        { path: "/made-up/fetch/original-03.png", mime: "image/png" },
      ]),
      shots,
    );
    expect(kept.files.map((file) => [file.name, file.mime])).toEqual([["picture-1.jpg", "image/jpeg"], ["picture-2.webp", "image/webp"], ["picture-3.png", "image/png"]]);
    expect(kept.missing).toEqual([]);
    expect(shots.asked.times).toBe(0);
  });

  it("falls back to the screenshots when its own files cannot be had, saying why: a carousel's each", async () => {
    const shots = screenshots([shot(1), shot(2)]);
    const kept = await keep(Effect.fail(new VisitFailed({ message: "on this Mac, yt-dlp failed: ERROR: [Instagram] MADEUP001: login required" })), shots);
    expect(kept.files).toEqual([shot(1), shot(2)]);
    expect(kept.missing).toEqual([
      { part: "originals", why: "its own picture files could not be fetched (on this Mac, yt-dlp failed: ERROR: [Instagram] MADEUP001: login required), so screenshots of its page stand for them", cause: "failed" },
    ]);
    expect(shots.asked.times).toBe(1);
  });

  it("says a download that ran out of its time as timed out, a configuration error", async () => {
    const kept = await keep(Effect.fail(new VisitFailed({ message: "on this Mac, yt-dlp took longer than the 5 minutes it was given", timedOut: true })), screenshots([shot(1)]));
    expect(kept.files).toEqual([shot(1)]);
    expect(kept.missing).toMatchObject([{ part: "originals", cause: "timed out" }]);
  });

  it("keeps the carousel's screenshots taken before a turn through it failed, its pictures said missing beside its originals", async () => {
    const turns = (taken: FetchedFile[]) => Effect.gen(function* () {
      taken.push(shot(2));
      return yield* new VisitFailed({ message: "this Mac's browser did not answer a click" });
    });
    const kept = await Effect.runPromise(
      Effect.gen(function* () {
        const lost: unknown[] = [];
        const pictures = yield* keepPictures(
          Effect.fail(new VisitFailed({ message: "yt-dlp wrote 4 of the post's 5 pictures (not 3)" })),
          turnedThrough([shot(1)], turns).pipe(Effect.map((turned) => (lost.push(...turned.missing), turned.files))),
        );
        return { ...pictures, lost };
      }),
    );
    expect(kept.files).toEqual([shot(1), shot(2)]);
    expect(kept.lost).toEqual([{ part: "pictures", why: "only 2 of its carousel's pictures were taken: turning to the next failed (this Mac's browser did not answer a click)", cause: "failed" }]);
    expect(kept.missing).toMatchObject([{ part: "originals", cause: "failed" }]);
  });

  it("a carousel turned through to its end misses nothing", async () => {
    const turned = await Effect.runPromise(turnedThrough([shot(1)], (taken) => Effect.sync(() => void taken.push(shot(2), shot(3)))));
    expect(turned).toEqual({ files: [shot(1), shot(2), shot(3)], missing: [] });
  });
});
