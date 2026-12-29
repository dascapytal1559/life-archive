// The posts' media downloaded for the owner (downloadTool.ts's inspirations_download), on this Mac: files he asked an
// agent for, not the archive's records, so nothing of them is in the module's database and they are not kept for good.
// Each download is a folder of its own in the module's folder of the archive's folder, named by a random id:
//
//   modules/inspirations/downloads/<id>/<platform>-<post>[-<n>].<ext>   each of the post's media, in its order
//   modules/inspirations/downloads/<id>/download.json                   what it is: the link, when, each file's facts
//
// kept KEEP_DAYS days from when it was made, then removed (sweepDownloads, as each download is asked for and as the
// module's work goes round). Saving one in Inspirations (inspirations_save) is what keeps a post for good.
//
// The owner opens each file on this Mac at its path, or at its link on the archive's own address, and on his phone at
// its link on the tailnet's (the archive's Tailscale name, the first of LIFE_ARCHIVE_ALLOWED_HOSTS that is one, served
// by Tailscale Serve's /life-archive mount): the module's route answers GET downloads/<id>/<name> (http.ts), a byte
// range at a time so a phone's player can play and seek it. The random id, never listed anywhere, is what names it.
//
// A video whose picture and sound came apart (YouTube's) is joined here by ffmpeg into one file, copied as it is (no
// re-encoding); each video's length is read by ffprobe (visits/media.ts). The bytes are never looked at otherwise.

import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { Clock, Effect } from "effect";
import { moduleApi, run } from "life-archive/sdk/server.ts";
import type { CanonicalLink } from "./links.ts";
import type { Brought } from "./visits/download.ts";
import { ffmpegTool, probe, PROBE_TIMEOUT_MS } from "./visits/media.ts";
import { DownloadRefused } from "./visits/postMedia.ts";
import { longTime } from "./visits/host.ts";

/** The folder of the module's folder the downloads are in. */
export const DOWNLOADS = "downloads";

/** How long a download is kept. */
export const KEEP_DAYS = 7;
const DAY_MS = 86_400_000;

/** How long a folder with no record of what it is (a download cut short by a restart) is left before it is removed. */
const UNFINISHED_MS = DAY_MS;

/** How long ffmpeg is given to join a picture and its sound, copied as they are: seconds for an hour's video. */
const JOIN_TIMEOUT_MS = 10 * 60_000;

/** Each download's record of itself, in its folder. */
export const RECORD = "download.json";

/** A download's id: a random UUID. */
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A downloaded file's name: no folder, no leading dot. */
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/;

/** The downloads' folder in the module's folder `moduleFolder`. */
export const downloadsFolder = (moduleFolder: string): string => join(moduleFolder, DOWNLOADS);

/** One downloaded file: its name in its download's folder, what it is, its size and, for a video, its length. */
export interface DownloadedFile {
  readonly name: string;
  readonly kind: "video" | "picture";
  readonly mime: string;
  readonly bytes: number;
  readonly seconds: number | null;
}

/** A download as its record keeps it. */
export interface Download {
  readonly id: string;
  /** The post's canonical link, and its platform. */
  readonly link: string;
  readonly platform: string;
  readonly at: number;
  readonly keptUntil: number;
  readonly files: readonly DownloadedFile[];
  /** What it could not get, a line each. */
  readonly notes: readonly string[];
}

/** Where a download's files are answered, on this Mac and on the phone: the archive's own address, and its tailnet's (null when it has none). */
export interface DownloadOrigins {
  readonly mac: string;
  readonly phone: string | null;
}

/** The phone's way to the archive: https at its Tailscale name, the first admitted host that is one (`<machine>.<tailnet>.ts.net`); null when none is. */
export function phoneOrigin(hosts: readonly string[]): string | null {
  const host = hosts.find((name) => /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/i.test(name));
  return host ? `https://${host.toLowerCase()}` : null;
}

/** A file's address under the module's route, from `origin`. */
export const downloadLink = (origin: string, id: string, name: string): string => `${origin.replace(/\/+$/, "")}${moduleApi("inspirations")}/${DOWNLOADS}/${id}/${encodeURIComponent(name)}`;

/** The names a post's files are given, in order: its platform and its own id (`x-2123...`), numbered when it has several. */
export function fileNames(link: CanonicalLink, extensions: readonly string[]): string[] {
  const post = (link.nativeId ?? "post").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60) || "post";
  const base = `${link.platform.replace(/[^a-z0-9-]/g, "") || "web"}-${post}`;
  return extensions.map((ext, i) => (extensions.length === 1 ? `${base}.${ext}` : `${base}-${i + 1}.${ext}`));
}

/** A video's type by its extension. */
const VIDEO_TYPES: Readonly<Record<string, string>> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska" };
const PICTURE_EXTENSIONS: Readonly<Record<string, string>> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

const extOf = (path: string): string => extname(path).slice(1).toLowerCase();

/** The extension of a picture and a sound joined: mp4 when both are mp4's own (H.264 or AV1 with AAC), else Matroska, which holds any. */
export const joinedExtension = (video: string, sound: string): string => (extOf(video) === "mp4" && ["m4a", "mp4"].includes(extOf(sound)) ? "mp4" : "mkv");

/** Fails as the download's failure, said as `what`'s. */
const failed = (what: string) => (error: { readonly message: string }) => new DownloadRefused({ reason: "failed", message: `${what}: ${error.message}` });

/** A picture and its sound joined into `out`, copied as they are, the mp4's index at its front so a phone plays it at once. */
const joinStreams = (video: string, sound: string, out: string) =>
  run(ffmpegTool("ffmpeg"), ["-v", "error", "-y", "-i", video, "-i", sound, "-map", "0:v:0", "-map", "1:a:0", "-c", "copy", ...(out.endsWith(".mp4") ? ["-movflags", "+faststart"] : []), out]).pipe(
    Effect.mapError(failed("its picture and sound could not be joined")),
    Effect.timeoutOrElse({ duration: JOIN_TIMEOUT_MS, orElse: () => Effect.fail(new DownloadRefused({ reason: "failed", message: `joining its picture and sound took longer than the ${longTime(JOIN_TIMEOUT_MS)} it was given` })) }),
  );

/**
 * What `brought` brought (into a folder inside the download's folder `dir`), made the download `id` of `link`: each media
 * moved (or a picture and sound apart joined) into `dir` under its name, each video's length read, and its record
 * written; `at` is when it was made. A video whose length cannot be read is kept with none.
 */
export const finishDownload = (brought: Brought, dir: string, id: string, link: CanonicalLink, at: number): Effect.Effect<Download, DownloadRefused> =>
  Effect.gen(function* () {
    const extensions = brought.media.map((media) => (media.kind === "picture" ? PICTURE_EXTENSIONS[media.mime]! : media.sound ? joinedExtension(media.path, media.sound) : extOf(media.path) || "mp4"));
    const names = fileNames(link, extensions);
    const files = yield* Effect.forEach(brought.media, (media, i) =>
      Effect.gen(function* () {
        const name = names[i]!;
        const path = join(dir, name);
        if (media.kind === "video" && media.sound) yield* joinStreams(media.path, media.sound, path);
        else yield* Effect.tryPromise({ try: () => rename(media.path, path), catch: (error) => failed(`${name} could not be kept`)(error as Error) });
        const bytes = (yield* Effect.tryPromise({ try: () => stat(path), catch: (error) => failed(`${name} could not be read`)(error as Error) })).size;
        if (media.kind === "picture") return { name, kind: "picture", mime: media.mime, bytes, seconds: null } satisfies DownloadedFile;
        const probed = yield* probe(path).pipe(
          Effect.timeoutOrElse({ duration: PROBE_TIMEOUT_MS, orElse: () => Effect.succeed({ seconds: null, sound: false }) }),
          Effect.orElseSucceed(() => ({ seconds: null, sound: false })),
        );
        return { name, kind: "video", mime: VIDEO_TYPES[extensions[i]!] ?? "video/mp4", bytes, seconds: probed.seconds === null ? null : Math.round(probed.seconds * 100) / 100 } satisfies DownloadedFile;
      }),
    );
    const download: Download = { id, link: link.link, platform: link.platform, at, keptUntil: at + KEEP_DAYS * DAY_MS, files, notes: [...brought.notes] };
    yield* Effect.tryPromise({ try: () => writeFile(join(dir, RECORD), `${JSON.stringify(download, null, 2)}\n`), catch: (error) => failed("its record could not be written")(error as Error) });
    return download;
  });

/** A new download's folder in the downloads' folder `root`: its id, the folder, and the one inside it the host's files are brought into. */
export async function newDownloadFolder(root: string): Promise<{ id: string; dir: string; parts: string }> {
  const id = randomUUID();
  const dir = join(root, id);
  const parts = join(dir, ".parts");
  await mkdir(parts, { recursive: true });
  return { id, dir, parts };
}

/** Download `id`'s record in `root`, or null when it has none (or none that reads). */
async function recordOf(root: string, id: string): Promise<Download | null> {
  try {
    const kept = JSON.parse(await readFile(join(root, id, RECORD), "utf8")) as Download;
    return kept && kept.id === id && typeof kept.link === "string" && typeof kept.keptUntil === "number" && Array.isArray(kept.files) ? kept : null;
  } catch {
    return null;
  }
}

/** The downloads' ids in `root` (an absent folder holds none). */
async function ids(root: string): Promise<string[]> {
  const names = await readdir(root).catch((error: NodeJS.ErrnoException) => (error.code === "ENOENT" ? [] : Promise.reject(error)));
  return names.filter((name) => ID.test(name));
}

/** Removes every download in `root` kept past its time at `now`, and every folder cut short a day ago: how many it removed. */
export async function sweepDownloads(root: string, now: number): Promise<number> {
  let removed = 0;
  for (const id of await ids(root)) {
    const record = await recordOf(root, id);
    const expired = record ? record.keptUntil <= now : ((await stat(join(root, id)).catch(() => null))?.mtimeMs ?? 0) <= now - UNFINISHED_MS;
    if (expired) {
      await rm(join(root, id), { recursive: true, force: true });
      removed++;
    }
  }
  return removed;
}

/** The newest download of the canonical `link` in `root` still kept at `now` with every file of it there, or null. */
export async function findDownload(root: string, link: string, now: number): Promise<Download | null> {
  let found: Download | null = null;
  for (const id of await ids(root)) {
    const record = await recordOf(root, id);
    if (!record || record.link !== link || record.keptUntil <= now || (found && found.at >= record.at)) continue;
    const whole = await Promise.all(record.files.map((file) => stat(join(root, id, file.name)).then((s) => s.isFile(), () => false)));
    if (whole.every(Boolean)) found = record;
  }
  return found;
}

/** Where the file `name` of download `id` is in `root`, and its record's facts of it; null when it is not one, or no longer kept at `now`. */
export async function downloadedFileAt(root: string, id: string, name: string, now: number): Promise<{ path: string; file: DownloadedFile } | null> {
  if (!ID.test(id) || !NAME.test(name) || name === RECORD) return null;
  const record = await recordOf(root, id);
  const file = record && record.keptUntil > now ? record.files.find((one) => one.name === name) : undefined;
  return file ? { path: join(root, id, name), file } : null;
}

/** How often the module's work sweeps the downloads, beside the sweep each download asks for. */
const SWEEP_EVERY = "6 hours";

/** The module's work on the downloads in the downloads' folder `root`: those kept past their time removed, for as long as the server runs. */
export const keepDownloadsSwept = (root: string, log: (line: string) => void): Effect.Effect<never> =>
  Effect.forever(
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const removed = yield* Effect.promise(() => sweepDownloads(root, now).catch((error: Error) => (log(`the downloads could not be swept: ${error.message}`), 0)));
      if (removed > 0) log(`removed ${removed} download${removed === 1 ? "" : "s"} kept past ${KEEP_DAYS} days`);
      yield* Effect.sleep(SWEEP_EVERY);
    }),
  );
