// What a fetch (fetch.ts) downloads with yt-dlp on the visits' host (host.ts: this Mac or the site host), and
// brings to this Mac: a video, and an Instagram post's own pictures; and the folder on the host each download works in,
// which a post's download for the owner (download.ts) works in too. yt-dlp is pinned by version (YT_DLP_VERSION) and by
// the SHA-256 its release publishes: this Mac's visits fetch their build once into their own folder (macHost.ts), and
// the site host's image holds its Linux build. It signs in to nothing and keeps no cookie of anyone's. Each download works
// in a folder of its own on the host (inspirations/work/<id> in the host's home), removed as it ends however it ends, so nothing is left
// there.
//
// An Instagram post's pictures: yt-dlp reads the post logged out (as it does a reel) and finds no video in a picture
// post, which it is told to let pass (--ignore-no-formats-error); it still writes each picture's largest size, which it
// calls its thumbnail (--write-thumbnail --skip-download), one for a single picture and one for each of a carousel's.
// Those are the post's own image files at full size, with no header, caption or anything cut off, unlike a screenshot
// of its embed. yt-dlp gives nothing of this kind for an X post's pictures (it skips them) or a TikTok photo post, so
// those stay screenshots of the tab.

import { randomUUID } from "node:crypto";
import { open } from "node:fs/promises";
import { Effect } from "effect";
import { imageType } from "../instagram.ts";
import type { VisitHost } from "./host.ts";
import { sh, VisitFailed } from "./host.ts";

/**
 * yt-dlp's version, pinned for every host: the builds below, and the site host's Linux build (the core's
 * server/siteHost/remote/Dockerfile names the same version), each checked against the SHA-256 the release publishes.
 */
export const YT_DLP_VERSION = "2026.10.26";

/** A pinned build of yt-dlp: where its release keeps it, and the SHA-256 the release's SHA2-256SUMS gives it. */
export interface YtDlpBuild {
  readonly url: string;
  readonly sha256: string;
}

const release = (file: string) => `https://github.com/yt-dlp/yt-dlp/releases/download/${YT_DLP_VERSION}/${file}`;

/**
 * yt-dlp's standalone builds at YT_DLP_VERSION: macOS's (one for both processors), fetched by this Mac's
 * visits; Linux's on x86-64, fetched by this machine's visits on Linux (the site host's image checks the same).
 */
export const YT_DLP_BUILDS = {
  macos: { url: release("yt-dlp_macos"), sha256: "0f922c15ccc0b83eefa1c8bc9104e434318c4bf16e408e1ee93b7745a6efe0aa" },
  linux: { url: release("yt-dlp_linux"), sha256: "767ba9dce7052aa196f8b12652f433d76de128ba168966fa84b6394d5e6c6795" },
} as const satisfies Record<string, YtDlpBuild>;

/** The build for `os` on `arch`, or null when none is pinned for it. */
export function ytDlpBuild(os: string = process.platform, arch: string = process.arch): YtDlpBuild | null {
  if (os === "darwin") return YT_DLP_BUILDS.macos;
  if (os === "linux" && arch === "x64") return YT_DLP_BUILDS.linux;
  return null;
}

/**
 * The shell command that puts the program at `url` at `bin` (a path /bin/sh expands) unless it is there already with
 * the SHA-256 `sha256`: downloaded, checked against it, and refused (removed, the command failing) when it differs.
 * The check is the host's own: macOS's `shasum`, else coreutils' `sha256sum` (Arch keeps `shasum` off the usual PATH).
 */
export function installChecked(bin: string, url: string, sha256: string): string {
  const matches = (file: string) => `echo "${sha256}  ${file}" | if command -v shasum >/dev/null 2>&1; then shasum -a 256 -c -s; else sha256sum -c --status; fi`;
  return `mkdir -p "$(dirname "${bin}")" && { ${matches(bin)} 2>/dev/null || { curl -fsSL -o "${bin}.part" ${sh(url)} && { ${matches(`${bin}.part`)} || { rm -f "${bin}.part"; echo "${url}: not the checksum it was pinned with" >&2; exit 1; }; } && chmod +x "${bin}.part" && mv "${bin}.part" "${bin}"; }; }`;
}

/**
 * Each step's time on the host, sized to its work so that no saved video runs out of it. There is no limit on the
 * fetch as a whole, which would cut a slow step short and lose what the others had made: each step is given its own
 * (the browser's calls theirs, macHost.ts's; a video's frames, transcript and listen theirs, media.ts,
 * server/voiceTools.ts, listen.ts). One that runs out has hung, or its budget is wrong for this Mac: a configuration
 * error, said and logged as one (parts.ts), never tried again by itself.
 */
export const VISIT_BUDGETS = {
  /** yt-dlp's build, about 35 MB, fetched into this Mac's visits' folder once (macHost.ts). */
  installSeconds: 180,
  /**
   * A video downloaded on the host. Its length is not known before (asking would be one more request of the platform),
   * so this is far past any saved video's: an hour's at 720p is under a gigabyte. A connection that stalls fails long
   * before, by yt-dlp's own SOCKET_TIMEOUT_SECONDS, as a failure rather than a timeout.
   */
  downloadSeconds: 30 * 60,
  /** A post's pictures downloaded on the host: a carousel's twenty at full size are a few megabytes. */
  picturesSeconds: 5 * 60,
  /** A downloaded file brought out of the host onto this Mac: a copy here, or over the site host's ssh. */
  bringOutMs: 15 * 60_000,
} as const;

/** How long yt-dlp waits on a connection that sends nothing before it fails. */
const SOCKET_TIMEOUT_SECONDS = 60;

/** yt-dlp's choices: a video with its sound, at most 720p; else (YouTube offers none now) its picture and its sound apart. */
const WHOLE = "b[height<=720][ext=mp4]/b[height<=720]/b[ext=mp4]/b";
const PICTURE_ONLY = "bv*[height<=720][ext=mp4]/bv*[height<=720]/bv*";
const SOUND_ONLY = "ba[ext=m4a]/ba";

/** Where downloads work on the host: a folder of each one's own under it. */
const WORK = "inspirations/work";

/** A host's folder of its own for one download: a yt-dlp run in it, what it holds, and a file of it brought out. */
export interface Work {
  readonly ytDlp: (args: string, seconds: number) => Effect.Effect<string, VisitFailed>;
  readonly list: () => Effect.Effect<readonly string[], VisitFailed>;
  readonly bringOut: (name: string) => Effect.Effect<string, VisitFailed>;
}

/**
 * `use` given a fresh folder on the host, with yt-dlp there (pinned), its files brought out into `folder` on this Mac;
 * the host's folder removed after, however it ends.
 */
export const inWork = <A>(host: VisitHost, folder: string, use: (work: Work) => Effect.Effect<A, VisitFailed>) =>
  Effect.gen(function* () {
    const ytDlp = yield* host.ytDlp;
    const dir = yield* host.run(`d="$HOME/${WORK}/${randomUUID()}" && mkdir -p "$d" && cd "$d" && pwd`, 30, "mkdir");
    if (!dir.startsWith("/") || !dir.includes(`/${WORK}/`)) return yield* new VisitFailed({ message: `${host.name} gave no folder to download in (${dir.slice(0, 100)})` });
    const work: Work = {
      ytDlp: (args, seconds) => host.run(`cd ${sh(dir)} && ${ytDlp} --no-progress --no-warnings --socket-timeout ${SOCKET_TIMEOUT_SECONDS} ${args} >/dev/null`, seconds, "yt-dlp"),
      list: () => host.run(`cd ${sh(dir)} && ls`, 120).pipe(Effect.map((said) => said.split("\n").map((line) => line.trim()).filter(Boolean))),
      bringOut: (name) => host.bringOut(`${dir}/${name}`, folder, VISIT_BUDGETS.bringOutMs),
    };
    return yield* use(work).pipe(Effect.ensuring(host.run(`rm -rf ${sh(dir)}`, 120).pipe(Effect.ignore)));
  });

/** A video brought out of the host: the file its picture is taken from, and the one its sound is (the same, or apart). */
export interface Downloaded {
  readonly video: string;
  readonly sound: string;
}

/**
 * The video at `link`, downloaded on the host and brought into `folder` on this Mac. The host has no ffmpeg to join
 * a picture stream to a sound stream, so where there is no whole video (YouTube) the two are fetched as two files.
 */
export const downloadVideo = (host: VisitHost, link: string, folder: string): Effect.Effect<Downloaded, VisitFailed> =>
  inWork(host, folder, (work) => {
    const fetchAs = (format: string, name: string) => work.ytDlp(`--no-playlist -f ${sh(format)} -o ${sh(`${name}.%(ext)s`)} ${sh(link)}`, VISIT_BUDGETS.downloadSeconds);
    const bringOut = (name: string) =>
      Effect.gen(function* () {
        const file = (yield* work.list()).find((line) => line.startsWith(`${name}.`));
        if (!file) return yield* new VisitFailed({ message: `yt-dlp left no ${name} file` });
        return yield* work.bringOut(file);
      });
    return Effect.gen(function* () {
      const whole = yield* fetchAs(WHOLE, "video").pipe(
        Effect.as(true),
        Effect.catch((error: VisitFailed) => (/Requested format is not available/i.test(error.message) ? Effect.succeed(false) : Effect.fail(error))),
      );
      if (whole) {
        const video = yield* bringOut("video");
        return { video, sound: video } satisfies Downloaded;
      }
      yield* fetchAs(PICTURE_ONLY, "video");
      yield* fetchAs(SOUND_ONLY, "sound");
      return { video: yield* bringOut("video"), sound: yield* bringOut("sound") } satisfies Downloaded;
    });
  });

/**
 * What yt-dlp is asked for a post's own pictures (see the top): each picture's largest size, written as
 * `original-<n>-of-<count>.<ext>` in its order in the post (1 of 1 for a single picture), and nothing else: no video, no
 * other file. The count in each name says how many the post has, so a picture yt-dlp failed to write (a failure in a
 * playlist is only a warning to it) is seen missing.
 */
export const PICTURES_ARGS = (link: string): string =>
  `--skip-download --ignore-no-formats-error --write-thumbnail --no-write-playlist-metafiles -o ${sh("original-%(playlist_index|1)s-of-%(playlist_count|1)s.%(ext)s")} ${sh(link)}`;

/**
 * The pictures yt-dlp wrote, as a folder's listing names them, in the post's order (its numbers may be zero-padded),
 * and the numbers of those the post has that it did not write.
 */
export function originalsIn(listing: readonly string[]): { names: string[]; unwritten: number[] } {
  const found = listing
    .flatMap((name) => {
      const said = /^original-(\d+)-of-(\d+)\.[A-Za-z0-9]+$/.exec(name);
      return said ? [{ name, n: Number(said[1]), of: Number(said[2]) }] : [];
    })
    .sort((a, b) => a.n - b.n);
  const count = Math.max(0, ...found.map((one) => Math.max(one.n, one.of)));
  const written = new Set(found.map((one) => one.n));
  return { names: found.map((one) => one.name), unwritten: Array.from({ length: count }, (_, i) => i + 1).filter((n) => !written.has(n)) };
}

/** A picture brought to this Mac: its path and its type, read from its own first bytes. */
export interface Original {
  readonly path: string;
  readonly mime: string;
}

/** The first bytes of the file `path` on this Mac, brought out as `name` (its type is read from them); failing when it cannot be read. */
export const head = (path: string, name: string) =>
  Effect.tryPromise({
    try: async () => {
      const file = await open(path);
      try {
        const buffer = Buffer.alloc(16);
        const { bytesRead } = await file.read(buffer, 0, 16, 0);
        return new Uint8Array(buffer.subarray(0, bytesRead));
      } finally {
        await file.close();
      }
    },
    catch: (error) => new VisitFailed({ message: `yt-dlp's ${name}, brought out, could not be read: ${(error as Error).message}` }),
  });

/**
 * The post at `link`'s own pictures (see the top), downloaded on the host and brought into `folder` on this Mac, in
 * order; failing when yt-dlp fails, writes none, writes fewer than the post has, or writes one that is not a JPEG, PNG
 * or WebP.
 */
export const downloadPictures = (host: VisitHost, link: string, folder: string): Effect.Effect<readonly Original[], VisitFailed> =>
  inWork(host, folder, (work) =>
    Effect.gen(function* () {
      yield* work.ytDlp(PICTURES_ARGS(link), VISIT_BUDGETS.picturesSeconds);
      const { names, unwritten } = originalsIn(yield* work.list());
      if (names.length === 0) return yield* new VisitFailed({ message: "yt-dlp found no picture in it" });
      if (unwritten.length > 0) return yield* new VisitFailed({ message: `yt-dlp wrote ${names.length} of the post's ${names.length + unwritten.length} pictures (not ${unwritten.join(", ")})` });
      return yield* Effect.forEach(names, (name) =>
        Effect.gen(function* () {
          const path = yield* work.bringOut(name);
          const mime = imageType(yield* head(path, name));
          if (!mime) return yield* new VisitFailed({ message: `yt-dlp's ${name} is not a JPEG, PNG or WebP` });
          return { path, mime } satisfies Original;
        }),
      );
    }),
  );
