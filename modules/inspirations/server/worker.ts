// The server's work on inspirations: each item a capture brings (from the share sheet's route, http.ts, or the CLI's
// inspiration add, in any process) waits in the module's database (Inspirations' queue: preview_state, ai_state) until the
// server, which alone runs the AI service and fetches previews, gets to it. One fiber looks every few seconds: first
// every preview waiting (previews.ts, asked from the visits' host: visits/previews.ts, visits/host.ts; X's read on this
// Mac through FxTwitter, one post at a time at its pace, x.ts, each keeping its picture as Instagram's is), then at most
// one Instagram post, when its slow pace says one is due, also asked from the host (instagram.ts, visits/instagram.ts:
// its picture kept by content hash in the module's files/, files.ts), then every item whose AI tags are waiting and due
// (aiTags.ts), one at a time, so the model is told what the preview found. While the host cannot be reached, both kinds
// wait, the item first in line saying so, and are asked again after HOST_WAIT_MS; after
// UNREACHABLE_TRIES of those in a row for one item it is set aside (store.ts's SET_ASIDE), still waiting but behind
// every other, so the rest of the queue goes on, and is asked again once its turn comes back, HOST_WAIT_MS after it
// last was, on a wait of its own that holds nothing else back; an item's AI
// tags wait for its preview (Instagram's aside), so for the host too. It tells no one
// anything: the archive houses an inspiration, it never reads his words as a request to build it.
// An AI that cannot answer (Codex signed out, say) leaves the item waiting, tried again after a growing wait
// (Inspirations.aiFailed), and given up on after a few tries until asked again.
//
// Written in Effect (docs/effect.md): the loop is a Schedule, its time Effect's Clock, and it runs as the module's work
// (module.ts), interrupted as the server stops, before the AI service and the archive close.

import { Readable } from "node:stream";
import { Clock, Effect, Random, Schedule } from "effect";
import type { Ai } from "life-archive/sdk/server.ts";
import { SET_ASIDE, type Inspirations, type KeptFile, type PreviewWork } from "./store.ts";
import { askAiTags } from "./aiTags.ts";
import { keepFile } from "./files.ts";
import { INSTAGRAM, INSTAGRAM_PACE, instagramCode, paceAt, settle, type InstagramPace, type TryPost } from "./instagram.ts";
import type { PreviewFailed, PreviewFound, PreviewPicture } from "./previews.ts";
import type { Unreachable } from "./siteGet.ts";
import { X, X_PACE, type XPace } from "./x.ts";

/** What the work is done on: the inspirations' store, and the module's folder its files are kept in (files.ts). */
export interface Kept {
  readonly store: Inspirations;
  readonly folder: string;
}

/** How one item's preview is had: from the visits' host (visits/previews.ts), X's through FxTwitter, or a made-up site in a test. */
export type HavePreview = (work: PreviewWork) => Effect.Effect<PreviewFound, PreviewFailed | Unreachable>;

/** How long the visits' host is waited for, once it could not be reached, before it is asked again. */
export const HOST_WAIT_MS = 10 * 60_000;

/** How many times in a row the host may not be reached for one item before it is set aside (store.ts's SET_ASIDE). */
export const UNREACHABLE_TRIES = 5;

export interface WorkOptions {
  /** How every other link's preview is had (previews.ts): from the visits' host, X's through FxTwitter. */
  preview: HavePreview;
  /** How Instagram is asked about a post: from the visits' host (visits/instagram.ts), or a made-up Instagram in a test. */
  instagram: TryPost;
  /** How slowly Instagram is asked; INSTAGRAM_PACE unless said (a test's is quicker). */
  instagramPace?: InstagramPace;
  /** How slowly X is asked; X_PACE unless said (a test's is quicker). */
  xPace?: XPace;
  /** How long the host is waited for when it cannot be reached; HOST_WAIT_MS unless said. */
  hostWaitMs?: number;
  /** How often it looks for work; 5 s unless said. */
  everyMs?: number;
  log?: (line: string) => void;
}

/**
 * The previews' state, kept in memory for as long as the work runs: when they may next ask the visits' host, after it
 * could not be reached for an item not set aside. One host serves both kinds, so either finding it away makes both
 * wait; an item set aside waits on its own (hostAway), so it never holds the rest back. A restart asks at once,
 * then waits again if the host is still away. And when X may next be asked (x.ts's pace), 0 for now. And how many
 * times in a row the host could not be reached for each item not yet set aside, by its id: a restart counts afresh,
 * while what is set aside stays so (its note says it).
 */
export interface HostLane {
  hostWaitUntil: number;
  xNextAt?: number;
  unreachable?: Map<number, number>;
}

/** One pass: every preview waiting, then every AI tagging due. Returns how many items it worked on. */
export const workOnce = (kept: Kept, ai: Ai, options: WorkOptions, lane: HostLane = { hostWaitUntil: 0 }): Effect.Effect<number> =>
  Effect.gen(function* () {
    const { store } = kept;
    let done = 0;
    done += yield* previewsOnce(kept, options, lane);
    done += yield* instagramOnce(kept, options, lane);
    for (let item = store.nextAiTags(yield* Clock.currentTimeMillis); item; item = store.nextAiTags(yield* Clock.currentTimeMillis)) {
      const work = item;
      done++;
      const asked = yield* Effect.result(askAiTags(ai, work, store.tags()));
      const now = yield* Clock.currentTimeMillis;
      if (asked._tag === "Failure") {
        options.log?.(`inspiration #${work.id}: no AI tags yet (${asked.failure.message})`);
        store.aiFailed(work.id, asked.failure.message, now);
        continue;
      }
      store.setAiTags(work.id, asked.success.tags, ai.model ?? "unknown", now);
    }
    return done;
  });

/**
 * The host could not be reached for an item, and the item's note says until when it waits. Unless it was set aside
 * already, the lane waits too, so a host that is away is waited for. After UNREACHABLE_TRIES in a row for it, or when
 * it was set aside already, it is set aside (SET_ASIDE): still waiting, behind every other, with the end of its wait as
 * its retryAt, so it is not asked again before then. Otherwise it stays first in line (retryAt 0).
 */
const hostAway = Effect.fnUntraced(function* (options: WorkOptions, lane: HostLane, work: { id: number; aside?: true }, why: string) {
  const now = yield* Clock.currentTimeMillis;
  const until = now + (options.hostWaitMs ?? HOST_WAIT_MS);
  if (!work.aside) lane.hostWaitUntil = until;
  const after = new Date(until).toISOString();
  const unreachable = (lane.unreachable ??= new Map());
  const inRow = (unreachable.get(work.id) ?? 0) + 1;
  if (!work.aside && inRow < UNREACHABLE_TRIES) {
    unreachable.set(work.id, inRow);
    return { retryAt: 0, note: `waiting for the visits' host (${why}); asked again after ${after} (try ${inRow} of ${UNREACHABLE_TRIES} before it is set aside)` };
  }
  unreachable.delete(work.id);
  const times = work.aside ? "still" : `${inRow} times in a row`;
  return { retryAt: until, note: `${SET_ASIDE}the visits' host could not be reached for it ${times} (${why}); the rest of the queue goes first, then it is asked again, not before ${after}` };
});

/**
 * Every preview waiting but Instagram's, unless the host is being waited for, X's one at a time at its pace (x.ts).
 * When the host cannot be reached the item stays waiting, first in line until it is set aside (hostAway), saying so,
 * and the lane waits (one set aside waits alone): never asked from this Mac. Any other answer for it counts its run of those afresh. When X refuses
 * one, it waits the same way, and X's lane stops for a while. Returns how many it worked on.
 */
const previewsOnce = Effect.fnUntraced(function* (kept: Kept, options: WorkOptions, lane: HostLane) {
  const { store } = kept;
  const pace = options.xPace ?? X_PACE;
  let done = 0;
  for (;;) {
    const now = yield* Clock.currentTimeMillis;
    if (now < lane.hostWaitUntil) break;
    const work = store.nextPreview(now, now < (lane.xNextAt ?? 0) ? [X] : []);
    if (!work) break;
    done++;
    const found = yield* Effect.result(options.preview(work));
    if (work.platform === X) lane.xNextAt = (yield* Clock.currentTimeMillis) + (yield* Random.nextBetween(pace.gapMs, pace.gapMs + pace.jitterMs));
    if (found._tag === "Success" || found.failure._tag !== "Unreachable") lane.unreachable?.delete(work.id);
    // A preview settled says only what it found of its own (a wait it may have said is over, and it is no longer set aside).
    const settled = { tries: 0, retryAt: 0, note: found._tag === "Success" ? (found.success.note ?? null) : null };
    if (found._tag === "Success") {
      const picture = found.success.picture ? yield* keepPicture(kept, found.success.picture) : null;
      if (picture && "failed" in picture) settled.note = `no picture: it could not be kept: ${picture.failed}`;
      store.setPreview(work.id, found.success.state, found.success.preview, settled, picture && "file" in picture ? { file: picture.file, at: yield* Clock.currentTimeMillis } : undefined);
    } else if (found.failure._tag === "Unreachable") {
      const { note, retryAt } = yield* hostAway(options, lane, work, found.failure.message);
      store.setPreview(work.id, "pending", {}, { tries: 0, retryAt, note });
      options.log?.(`inspiration #${work.id}: preview ${note}`);
    } else if (work.platform === X && found.failure.reason === "refused") {
      // X's own doing, not the post's: it waits, first in line, and X is not asked again for a while.
      lane.xNextAt = (yield* Clock.currentTimeMillis) + pace.pauseMs;
      const note = `X refused (${found.failure.message}); asked again after ${new Date(lane.xNextAt).toISOString()}`;
      store.setPreview(work.id, "pending", {}, { tries: 0, retryAt: 0, note });
      options.log?.(`inspiration #${work.id}: preview ${note}`);
    } else {
      options.log?.(`inspiration #${work.id}: no preview (${found.failure.message})`);
      store.setPreview(work.id, "failed", {}, settled);
    }
  }
  return done;
});

/** One Instagram post, when one is waiting, the host is not being waited for, and Instagram's pace says it is due (instagram.ts). Returns 1, or 0 for none. */
const instagramOnce = Effect.fnUntraced(function* (kept: Kept, options: WorkOptions, lane: HostLane) {
  const { store } = kept;
  const pace = options.instagramPace ?? INSTAGRAM_PACE;
  const now = yield* Clock.currentTimeMillis;
  if (now < lane.hostWaitUntil) return 0;
  if (!paceAt(store.fetchTimes(INSTAGRAM, now - 86_400_000), store.recentFetches(INSTAGRAM, 1)[0] ?? null, now, pace).due) return 0;
  const work = store.nextInstagram(now);
  if (!work) return 0;
  const code = instagramCode(work.link);
  if (!code) {
    store.setPreview(work.id, "none", {}, { tries: work.tries, retryAt: 0, note: "skipped: not a post's link, so it has no embed page" });
    return 1;
  }
  // A picture kept before is not asked for again: only the post's page is.
  const tried = yield* options.instagram(code, pace, { picture: !work.pictured });
  if (tried.outcome === "unreachable") {
    // Not Instagram's doing, and never asked from this Mac instead: no try counted, no fetch recorded, the post first in
    // line until it is set aside (hostAway).
    const { note, retryAt } = yield* hostAway(options, lane, work, tried.note);
    store.setPreview(work.id, "pending", {}, { tries: work.tries, retryAt, note });
    options.log?.(`inspiration #${work.id}: Instagram ${note}`);
    return 1;
  }
  lane.unreachable?.delete(work.id);
  let picture: KeptFile | null = null;
  if (tried.outcome === "found" && tried.picture) {
    const file = yield* keepPicture(kept, tried.picture);
    if ("file" in file) picture = file.file;
    else tried.note = `its picture could not be kept: ${file.failed}`;
  }
  const at = yield* Clock.currentTimeMillis;
  const gap = yield* Random.nextBetween(pace.gapMs, pace.gapMs + pace.jitterMs);
  const settled = settle(work, code, tried, store.recentFetches(INSTAGRAM, 20), at, gap, pace);
  store.settleFetch(work.id, { ...settled, picture });
  options.log?.(`inspiration #${work.id}: Instagram ${settled.record.outcome}${settled.progress.note ? ` (${settled.progress.note})` : ""}`);
  return 1;
});

/** Keeps a preview's picture in the module's files by its content hash (files.ts): its file, or why it could not be kept. */
const keepPicture = (kept: Kept, { bytes, mime }: PreviewPicture): Effect.Effect<{ file: KeptFile } | { failed: string }> =>
  Effect.result(Effect.tryPromise(() => keepFile(kept.folder, Readable.from([bytes]), `picture.${mime === "image/jpeg" ? "jpg" : mime.slice(6)}`, mime))).pipe(
    Effect.map((kept) => (kept._tag === "Success" ? { file: kept.success } : { failed: kept.failure.message })),
  );

/**
 * Works on inspirations every few seconds until interrupted; a pass that fails (a bug) is logged and the next goes on.
 * As it starts, what was set aside for the host is asked at once, as the rest is (Inspirations.asideDue).
 */
export const keepInspirations = (kept: Kept, ai: Ai, options: WorkOptions): Effect.Effect<never> =>
  Effect.suspend(() => {
    const lane: HostLane = { hostWaitUntil: 0 };
    const due = kept.store.asideDue();
    if (due > 0) options.log?.(`${due} item${due === 1 ? "" : "s"} set aside for the visits' host asked again at once`);
    return workOnce(kept, ai, options, lane).pipe(
      Effect.catchDefect((defect) => Effect.sync(() => options.log?.(`a pass failed: ${defect instanceof Error ? defect.message : String(defect)}`))),
      Effect.repeat(Schedule.spaced(options.everyMs ?? 5000)),
      Effect.andThen(Effect.never),
    );
  });
