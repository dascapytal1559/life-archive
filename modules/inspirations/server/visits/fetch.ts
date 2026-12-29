// Fetching an inspiration on the visits' host (host.ts: this Mac or the site host): every visit to a
// social platform for the inspirations runs there, in the host's own browser, never in one of the owner's (an X post
// is read through FxTwitter instead, ../xPosts.ts). What it does, in one session with the host, for one link:
//
//   1. the host's browser, for this fetch alone and closed at its end however it ends, its window tall enough for a
//      post: this Mac's headless Chrome or the site host's Chromium, whose profile is new each session
//   2. the post opened as its platform's plan says (platforms.ts: an Instagram post as its embed, a YouTube
//      watch page, a TikTok post, any other page) and read from its semantic snapshot alone (page.ts, posts.ts), the
//      password-masking outline of its accessibility tree, never its DOM or a box's value: its author, its own words,
//      what its media is; and its picture as a screenshot of the tab
//   3. an Instagram post's pictures downloaded on the host by yt-dlp (ytdlp.ts) as its own image files at full size, a
//      carousel's each, and brought to this Mac in place of the screenshot; when they cannot be had, the screenshot
//      stands (a carousel's pictures each in turn), said missing
//   4. a video downloaded on the host by yt-dlp too and brought to this Mac, where a few frames are taken from it, its
//      sound transcribed (media.ts) and heard (listen.ts: what its music or other sounds are like, and the track its
//      words name); the video itself is not kept, and the host's copy is removed. A post that shows no media where a
//      video may hide (a TikTok short link) is asked of yt-dlp too, so a video is never kept as a page
//
// It reads nothing but the post: no feed, no inbox, no one's comments, and signs in to nothing. What it found is
// handed back as files in a temporary folder of this Mac for the caller to keep (agents.ts), and what it could not get,
// part by part (parts.ts). Each step has its own time (ytdlp.ts's VISIT_BUDGETS, and the video's own steps theirs),
// never one limit on the whole, so a slow step costs only its own part.

import { lookup as dnsLookup } from "node:dns/promises";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Clock, Effect, type Scope } from "effect";
import { moduleSettings, Schema, type Transcript, type VoiceTools } from "life-archive/sdk/server.ts";
import { macX, type XReader } from "../fxtwitter.ts";
import { isPrivateAddress, mayFetch } from "../links.ts";
import { soundName } from "../mapText.ts";
import { type Heard, listen, listener, type Listener } from "./listen.ts";
import { frames, probe, PROBE_TIMEOUT_MS, transcribe } from "./media.ts";
import { outlineNodes, type PageReading } from "./page.ts";
import { causeOf, type FetchPart, type MissingPart, noteOf } from "./parts.ts";
import { asksForUnshownVideo, fetchPlan, readWith, saysNoVideo, waitsForAuthor } from "./platforms.ts";
import { macReach } from "./macHost.ts";
import { longTime, type PageLook, type Reach, VisitFailed, VISIT_HOSTS, type Visits } from "./host.ts";
import { siteReach } from "./siteHost.ts";
import { type Downloaded, downloadPictures, downloadVideo, type Original } from "./ytdlp.ts";

/**
 * How a fetch is set up: its host (host.ts), the frames taken of a video, what hears its sound; how an X post is
 * read on this Mac instead (../xPosts.ts); and an optional DNS resolver used to refuse hosts that resolve to this
 * computer or a private network when running on this Mac (the site host enforces that in its container firewall).
 */
export interface FetchSetup {
  readonly reach: Reach;
  readonly x: XReader;
  readonly frames: number;
  readonly listener: Listener;
  readonly log: (line: string) => void;
  readonly lookup?: (host: string) => Promise<readonly string[]>;
}

export const DEFAULT_FRAMES = 4;

/** The module's own settings for its fetches (settings.json's `inspirations`; the module's README lists them). */
const FetchSettings = Schema.Struct({
  visits: Schema.optionalKey(Schema.Literals(VISIT_HOSTS)),
  chrome: Schema.optionalKey(Schema.String),
  frames: Schema.optionalKey(Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: 12 }))),
});

/** The host the visits run on unless the settings say: this Mac (the captain's call of 1 December 2026). */
export const DEFAULT_VISITS: Visits = "mac";

/** Resolves every address of `host` through this machine's resolver. */
const lookupHost = async (host: string): Promise<readonly string[]> => (await dnsLookup(host, { all: true })).map((entry) => entry.address);

/** How this archive's fetches are set up: its settings, else this Mac and four frames; X through FxTwitter on this Mac. */
export function fetchSetup(log: (line: string) => void): FetchSetup {
  const own = moduleSettings("inspirations", FetchSettings);
  const chosen = own.visits ?? DEFAULT_VISITS;
  return {
    reach: visitReach(chosen),
    x: macX,
    frames: own.frames ?? DEFAULT_FRAMES,
    listener: listener(),
    log,
    ...(chosen === "mac" ? { lookup: lookupHost } : {}),
  };
}

/**
 * The host every visit of the inspirations runs on (a fetch, a download, each preview's try): the module's `visits`
 * setting, "mac" (this Mac, its browser `chrome` names or the usual one; the default) or "site-host" (the core's
 * siteHost.visits). A host that cannot be reached says which it is and where it is chosen, so its failure says what to do.
 */
export function visitReach(visits?: Visits): Reach {
  const own = moduleSettings("inspirations", FetchSettings);
  const chosen = visits ?? own.visits ?? DEFAULT_VISITS;
  const reach = chosen === "mac" ? macReach(own.chrome) : siteReach();
  return () => reach().pipe(Effect.mapError((error) => new VisitFailed({ ...error, message: `${unreachableWords(chosen)}: ${error.message}` })));
}

/** How a host that cannot be reached is said: which it is, and where it is chosen. */
export const unreachableWords = (visits: Visits): string =>
  `the inspirations' visits run ${visits === "mac" ? "on this Mac" : "on the site host"} (settings.json's inspirations.visits is "${visits}"${visits === DEFAULT_VISITS ? ", or unset" : `; "${DEFAULT_VISITS}" runs them on this Mac`}), and it could not be reached`;

/** A file the fetch made on this Mac, to be kept. */
export interface FetchedFile {
  readonly path: string;
  readonly name: string;
  readonly mime: string;
}

/** What a fetch found. */
export interface Fetched extends PageReading {
  readonly opened: string;
  /** Its sound's words; null with an engine when it was transcribed and has none (nothing to hear: music, other sounds, silence). */
  readonly transcript: string | null;
  readonly transcriptEngine: string | null;
  /** What its sound is like, heard on this Mac (listen.ts), and what heard it. */
  readonly heard: string | null;
  readonly heardEngine: string | null;
  /** What it could not get, part by part, with why and its cause (parts.ts); empty when it got everything. */
  readonly missing: readonly MissingPart[];
  /** The same in a line (parts.ts's noteOf); null when it got everything. */
  readonly note: string | null;
  /** The pictures, or the video's frames, in order. */
  readonly files: readonly FetchedFile[];
}

const sleep = (ms: number) => Effect.sleep(`${ms} millis`);

/** A screenshot of the tab, written to `file`; false when the look gave none. */
const screenshot = (answer: PageLook, file: string) =>
  Effect.gen(function* () {
    const image = answer.image;
    if (!image) return false;
    yield* Effect.promise(() => writeFile(file, Buffer.from(image, "base64")));
    return true;
  });

/** A kept picture's extension by its type. */
const EXTENSIONS: Readonly<Record<string, string>> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** A post's pictures as kept, and the part missing when its own files could not be had. */
export interface KeptPictures {
  readonly files: readonly FetchedFile[];
  readonly missing: readonly MissingPart[];
}

/**
 * A post's pictures: its own image files at full size (`originals`, downloaded on the host: ytdlp.ts), one for a
 * single picture and one for each of a carousel's; else, when they could not be had, the screenshots of its page
 * (`screenshots`: the tab, or each of a carousel's pictures in turn), with `originals` missing and why, so an agent
 * says the pictures it has are screenshots.
 */
export const keepPictures = <E, R>(originals: Effect.Effect<readonly Original[], VisitFailed>, screenshots: Effect.Effect<readonly FetchedFile[], E, R>): Effect.Effect<KeptPictures, E, R> =>
  Effect.gen(function* () {
    const got = yield* Effect.result(originals);
    if (got._tag === "Success") {
      return { files: got.success.map((original, i) => ({ path: original.path, name: `picture-${i + 1}.${EXTENSIONS[original.mime] ?? "jpg"}`, mime: original.mime })), missing: [] };
    }
    const error = got.failure;
    return {
      files: yield* screenshots,
      missing: [{ part: "originals", why: `its own picture files could not be fetched (${error.message}), so screenshots of its page stand for them`, cause: causeOf(error) }],
    };
  });

/**
 * A carousel's screenshots: `first`, then those `turns` adds to them as it clicks through the rest; when a turn fails,
 * those taken stand, with `pictures` missing and why.
 */
export const turnedThrough = <R>(first: readonly FetchedFile[], turns: (taken: FetchedFile[]) => Effect.Effect<void, VisitFailed, R>): Effect.Effect<{ files: FetchedFile[]; missing: MissingPart[] }, never, R> =>
  Effect.gen(function* () {
    const taken = [...first];
    const turned = yield* Effect.result(turns(taken));
    if (turned._tag === "Success") return { files: taken, missing: [] };
    return { files: taken, missing: [{ part: "pictures", why: `only ${taken.length} of its carousel's pictures were taken: turning to the next failed (${turned.failure.message})`, cause: causeOf(turned.failure) }] };
  });

/** `effect`, a step on this Mac given `ms`: its failure said as `what`'s, and running past its time a timeout (parts.ts). */
const within = <A, E extends { readonly message: string; readonly timedOut?: boolean }, R>(what: string, ms: number, effect: Effect.Effect<A, E, R>): Effect.Effect<A, VisitFailed, R> =>
  effect.pipe(
    Effect.mapError((error) => new VisitFailed({ message: `${what}: ${error.message}`, timedOut: error.timedOut })),
    Effect.timeoutOrElse({ duration: ms, orElse: () => Effect.fail(new VisitFailed({ message: `${what} took longer than the ${longTime(ms)} it was given`, timedOut: true })) }),
  );

/** What a video's own steps made of it on this Mac: its frames, its transcript, its sound heard, and what they could not make. */
interface VideoParts {
  readonly taken: ReadonlyArray<{ readonly path: string }>;
  readonly transcript: Transcript | null;
  readonly heard: Heard | null;
  readonly missing: readonly MissingPart[];
}

/**
 * The video's frames, its sound transcribed and heard, each step on its own and each kept whatever another did: a
 * step that fails or runs out of time leaves its part missing, with why, and the rest made.
 */
export const videoParts = (downloaded: Downloaded, postWords: string | null, setup: FetchSetup, folder: string, timed: Timed): Effect.Effect<VideoParts, never, VoiceTools> =>
  Effect.gen(function* () {
    const missing: MissingPart[] = [];
    const lost = (part: FetchPart, why: string, error: VisitFailed) => missing.push({ part, why: `${why} (${error.message})`, cause: causeOf(error) });
    const probing = (file: string) => Effect.result(timed("ffprobe", within("ffprobe", PROBE_TIMEOUT_MS, probe(file))));
    const video = yield* probing(downloaded.video);
    let taken: ReadonlyArray<{ readonly path: string }> = [];
    if (video._tag === "Failure") lost("frames", "no frames could be taken: its video could not be read", video.failure);
    else if (video.success.seconds === null) missing.push({ part: "frames", why: "no frames could be taken: its video's length could not be read", cause: "failed" });
    else {
      const framed = yield* Effect.result(timed("frames", within("ffmpeg", PROBE_TIMEOUT_MS * setup.frames, frames(downloaded.video, video.success.seconds, setup.frames, folder))));
      if (framed._tag === "Failure") lost("frames", "no frames could be taken", framed.failure);
      else taken = framed.success;
    }
    const sound = downloaded.sound === downloaded.video ? video : yield* probing(downloaded.sound);
    if (sound._tag === "Failure") {
      lost("transcript", "no transcript: its sound could not be read", sound.failure);
      lost("sound", "its sound was not described: its sound could not be read", sound.failure);
      return { taken, transcript: null, heard: null, missing };
    }
    const said = yield* timed("transcript", transcribe(downloaded.sound, sound.success));
    const heard = yield* timed("listen", listen(setup.listener, downloaded.sound, sound.success, postWords, taken.map((frame) => frame.path)));
    // No sound at all is no part missing; a sound with no words is a transcript made, with nothing in it to hear.
    if ("why" in said && said.cause !== "no sound") missing.push({ part: "transcript", why: `no transcript: ${said.why}`, cause: said.cause });
    if ("why" in heard && heard.cause !== "no sound") missing.push({ part: "sound", why: `its sound was not described: ${heard.why}`, cause: heard.cause });
    return { taken, transcript: "why" in said ? null : said, heard: "why" in heard ? null : heard, missing };
  });

/** A step timed for the fetch's line in the log ("yt-dlp 41.2 s"), whatever its end. */
export type Timed = <A, E, R>(what: string, effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;

/** Refuses a link that is not public http/https or whose host resolves to this computer or a private network. */
const checkPublicLink = (links: readonly string[], lookup?: (host: string) => Promise<readonly string[]>): Effect.Effect<void, VisitFailed> =>
  Effect.gen(function* () {
    const hosts = new Set<string>();
    for (const candidate of links) {
      if (!mayFetch(candidate)) {
        return yield* new VisitFailed({ message: `${candidate} is not a link the archive fetches: only public http and https links by host name are allowed, never this computer or a private network` });
      }
      hosts.add(new URL(candidate).hostname.toLowerCase().replace(/\.+$/, ""));
    }
    if (!lookup) return;
    for (const host of hosts) {
      const addresses = yield* Effect.tryPromise({
        try: () => lookup(host),
        catch: (error) => new VisitFailed({ message: `${host} could not be resolved: ${error instanceof Error ? error.message : String(error)}` }),
      });
      if (addresses.length === 0) return yield* new VisitFailed({ message: `${host} resolved to no address` });
      if (addresses.some((address) => isPrivateAddress(address))) {
        return yield* new VisitFailed({ message: `${host} resolves to this computer or a private network, which the archive will not fetch` });
      }
    }
  });

/**
 * Fetches `link` (canonical, of `platform`) on the visits' host into the folder `folder` of this Mac: what it found. Fails
 * only when the page could not be read at all; a part it could not get (a video it could not download, frames, a
 * transcript, its sound heard) is listed in `missing`, with why, and everything else kept.
 */
export const fetchOnHost = (link: string, platform: string, folder: string, setup: FetchSetup): Effect.Effect<Fetched, VisitFailed, Scope.Scope | VoiceTools> =>
  Effect.gen(function* () {
    const took: string[] = [];
    const timed: Timed = (what, effect) =>
      Effect.gen(function* () {
        const start = yield* Clock.currentTimeMillis;
        return yield* effect.pipe(Effect.ensuring(Effect.flatMap(Clock.currentTimeMillis, (end) => Effect.sync(() => took.push(`${what} ${((end - start) / 1000).toFixed(1)} s`)))));
      });
    const plan = fetchPlan(link, platform);
    const opened = plan.opened;
    yield* checkPublicLink([link, opened], setup.lookup);
    const host = yield* setup.reach();
    setup.log(`fetching ${link} ${host.at} (${opened}, read as ${plan.reader})`);
    const tab = yield* timed("browser", host.browser);
    const nav = yield* tab.navigate(opened);
    if (nav.refusal) return yield* new VisitFailed({ message: `${host.name}'s browser would not open it: ${nav.refusal.slice(0, 200)}` });
    const look = (query?: string) => tab.look({ screenshot: true, query });
    const read = (answer: PageLook): PageReading => readWith(plan, outlineNodes(answer.outline), answer.title);
    const files: FetchedFile[] = [];
    const picture = (i: number) => ({ path: join(folder, `picture-${i}.png`), name: `picture-${i}.png`, mime: "image/png" });
    const shot = (answer: PageLook, i: number) => Effect.map(screenshot(answer, picture(i).path), (made) => (made ? [picture(i)] : []));
    let reading = yield* timed("page", Effect.gen(function* () {
      // A page settles in a few seconds; a post is read once its author shows.
      let answer = yield* sleep(4000).pipe(Effect.andThen(look()));
      let reading = read(answer);
      for (let tries = 0; tries < 3 && waitsForAuthor(plan) && !reading.author; tries++) {
        answer = yield* sleep(2500).pipe(Effect.andThen(look()));
        reading = read(answer);
      }
      files.push(...(yield* shot(answer, 1)));
      return reading;
    }));
    const missing: MissingPart[] = [];
    // An Instagram post's pictures are kept as its own files (ytdlp.ts); screenshots of the tab stand for them only when
    // those cannot be had: a carousel's each in turn, as it shows one at a time behind its Next button.
    if (plan.reader === "instagram" && (reading.kind === "picture" || reading.kind === "pictures")) {
      const carousel = turnedThrough(files, (taken) =>
        timed(
          "carousel",
          Effect.gen(function* () {
            for (let i = 2; i <= 10; i++) {
              const next = (yield* tab.look({ query: "Next", screenshot: false })).refs;
              const button = next.find((r) => r.role === "button" && r.name === "Next");
              if (!button) break;
              yield* tab.click(button.ref);
              taken.push(...(yield* shot(yield* sleep(1200).pipe(Effect.andThen(look("Next"))), i)));
            }
          }),
        ),
      ).pipe(Effect.map((turned) => (missing.push(...turned.missing), turned.files)));
      const kept = yield* keepPictures(timed("pictures", downloadPictures(host, link, folder)), reading.kind === "pictures" ? carousel : Effect.succeed([...files]));
      files.splice(0, files.length, ...kept.files);
      missing.push(...kept.missing);
    }
    let transcript: Transcript | null = null;
    let heard: Heard | null = null;
    // A post that showed no media where a video may hide (a TikTok short link) is asked of yt-dlp.
    const asking = asksForUnshownVideo(plan, reading);
    if (reading.kind === "video" || asking) {
      const downloaded = yield* Effect.result(timed("yt-dlp", downloadVideo(host, link, folder)));
      if (downloaded._tag === "Failure") {
        const error = downloaded.failure;
        if (!asking) missing.push({ part: "video", why: `its video could not be fetched (${error.message}), so its poster stands for it`, cause: causeOf(error) });
        else if (!saysNoVideo(error.message)) missing.push({ part: "video", why: `its page showed no media, and whether it has a video could not be checked (${error.message})`, cause: causeOf(error) });
      } else {
        if (asking) {
          reading = { ...reading, kind: "video" };
          setup.log(`${link}: its page showed no media; yt-dlp found its video`);
        }
        const made = yield* videoParts(downloaded.success, reading.text, setup, folder, timed);
        // The frames stand for the video; its poster (the first screenshot) goes when there are frames.
        if (made.taken.length > 0) files.splice(0, files.length, ...made.taken.map((f, i) => ({ path: f.path, name: `frame-${i + 1}.jpg`, mime: "image/jpeg" })));
        transcript = made.transcript;
        heard = made.heard;
        missing.push(...made.missing);
      }
    }
    if (files.length === 0) missing.push({ part: "pictures", why: "no picture of it could be taken", cause: "failed" });
    for (const part of missing) if (part.cause === "timed out") setup.log(`configuration error: fetching ${link}, its ${part.part} ran out of time: ${part.why}`);
    const words = transcript?.text.trim() || null;
    const sounded = transcript ? (words ? "a transcript" : "a transcript with no words (nothing to hear)") : "no transcript";
    setup.log(`fetched ${link}: ${reading.kind}, ${files.length} pictures, ${sounded}, ${heard ? "its sound heard" : "its sound not heard"}${missing.length ? `, missing ${missing.map((m) => `${m.part} (${m.cause})`).join(", ")}` : ""}; ${took.join(", ")}`);
    return {
      ...reading,
      sound: soundName(reading.sound, heard?.track ?? null),
      opened,
      transcript: words,
      transcriptEngine: transcript?.engine ?? null,
      heard: heard?.heard ?? null,
      heardEngine: heard?.engine ?? null,
      missing,
      note: noteOf(missing),
      files,
    };
  });
