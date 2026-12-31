// Discord's data package fetched from the email that brings its link (docs/data.md's "Exports on this Mac"), so nobody
// has to open it. Before each run of this Mac's collector, while a Discord request of ours is pending and no round runs:
//
//   1. the mail is searched for the message that answers the request: from Discord's own sender, the first one sent
//      after the request. One from another sender, from before the request, or a second one is refused
//   2. its first link is followed, by this program and not the signed-in browser: https, on Discord's own hosts, to
//      where Discord serves packages, and nowhere else
//   3. what comes is saved among the export browser's downloads, checked to be a Discord package, and reported in
//      events.jsonl as a round reports a download, so the collector takes and imports it as any other
//
// A refusal is noted once and not tried again; the request stays pending, so a round still takes a package the owner
// opened himself. A mail service or a download that fails is tried again each run, and noted once it has failed a day.
//
// Anyone with the link can download the package, so the link is in no log, note, state or error: what fetch throws can
// quote it, and is never passed on. The email's words are looked through for the link and are used for nothing else.

import { randomUUID } from "node:crypto";
import { createWriteStream, existsSync } from "node:fs";
import { appendFile, mkdir, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Data, Effect } from "effect";
import { addDays, dayKey, hashedDownloads, type Mail, type MailFound, MASKED_LINK, prepareExportBrowserStorage } from "life-archive/sdk/server.ts";
import { runNotes } from "../cuaExports/notes.ts";
import { type ExportEvent, NOTE_HEAD, type NotePlace, openedByHand, parseEvents, pendingRequest } from "../cuaExports/plan.ts";
import { type EmailedState, readState, RoundHost, SHARED, updateState } from "../cuaExports/round.ts";
import { isDiscordPackage } from "./downloads.ts";
import { MAC_STATE, roundFolder } from "./host.ts";

/** The address each package's email has come from (October to December 2026). */
export const PACKAGE_SENDER = "noreply@discord.com";
const SUBJECT = "discord data package";

/** Where Discord serves its packages: its own bucket, since anyone may have one on the same host. */
const PACKAGE_HOST = "storage.googleapis.com";
const PACKAGE_FOLDER = "/discord-harvest-prd/";

/** How many addresses a link may lead through: the emails' leads straight from Discord's click counter to the package. */
const MOST_HOPS = 5;
/** How long the whole download may take: hung, it would hang the collector, which launchd does not start twice. */
const DOWNLOAD_LIMIT_MS = 60 * 60_000;
/** How long the mail or the download may fail before the owner is asked to open the link himself. */
const FAILING_MS = 24 * 60 * 60_000;

/** Why a message of the search is not the one that answers the request. */
const NOT_THE_ANSWER = {
  sender: "it was not sent from Discord's own address",
  early: "it was sent before the request",
  second: "it is a second message for the same request",
} as const;

/** Why the request's own email gave no package. */
const NO_PACKAGE = {
  masked: "the mail service masks its link",
  page: "its link leads to a page of Discord's and not to the package, so it may ask for a sign-in",
  gone: "its link no longer gives the package",
  "no-link": "it holds no link",
  "not-https": "its link is not https",
  host: "its link leads outside Discord's own hosts",
  hops: "its link leads through too many addresses",
  "not-package": "what its link gave is not a Discord package",
} as const;
export type NoPackage = keyof typeof NO_PACKAGE;

/** The ones where the link is Discord's as far as it could be told, so the owner may open it. */
const HIS_TO_OPEN: readonly NoPackage[] = ["masked", "page", "gone"];

/** The email's link gave no package, and asking again will not change that. */
export class PackageRefused extends Data.TaggedError("PackageRefused")<{ readonly reason: NoPackage }> {}
/** The package did not come this time. */
export class PackageUnavailable extends Data.TaggedError("PackageUnavailable")<{ readonly message: string }> {}

const addressOf = (from: string): string => (/<([^<>]*)>$/.exec(from.trim())?.[1] ?? from).trim().toLowerCase();

/** `found` (a search's answer) judged for the request made at `requested`: the message that answers it, and the ones refused. */
export function answering(found: readonly MailFound[], requested: number): { answer: MailFound | null; refused: Array<{ id: number; why: string }> } {
  let answer: MailFound | null = null;
  const refused: Array<{ id: number; why: string }> = [];
  for (const message of [...found].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    if (addressOf(message.from) !== PACKAGE_SENDER) refused.push({ id: message.id, why: NOT_THE_ANSWER.sender });
    else if (!(Date.parse(message.at) > requested)) refused.push({ id: message.id, why: NOT_THE_ANSWER.early });
    else if (answer) refused.push({ id: message.id, why: NOT_THE_ANSWER.second });
    else answer = message;
  }
  return { answer, refused };
}

/** The first link of `words`, which is the package's in each email so far; the later ones are help pages. */
export function firstLink(words: string): string {
  const link = /https?:\/\/[^\s<>"'()[\]]+/i.exec(words);
  const masked = words.indexOf(MASKED_LINK);
  if (masked >= 0 && (!link || masked < link.index)) throw new PackageRefused({ reason: "masked" });
  if (!link) throw new PackageRefused({ reason: "no-link" });
  return link[0].replace(/[.,;:!?]+$/, "");
}

/** Whether `url` is where Discord serves packages. */
const servesPackages = (url: URL): boolean => url.host === PACKAGE_HOST && url.pathname.startsWith(PACKAGE_FOLDER);
/** Whether `url` is on Discord's own hosts. discordapp.com is left out: its cdn serves files anyone uploaded. */
const isDiscords = (url: URL): boolean => url.host === "discord.com" || url.host.endsWith(".discord.com");

/** `address` as one the package may be fetched through, or refused. */
function allowed(address: string, base?: URL): URL {
  if (!URL.canParse(address, base)) throw new PackageRefused({ reason: "host" });
  const url = new URL(address, base);
  if (url.protocol !== "https:") throw new PackageRefused({ reason: "not-https" });
  if (url.username || url.password || !(isDiscords(url) || servesPackages(url))) throw new PackageRefused({ reason: "host" });
  return url;
}

/** Follows `link` to the package, one redirect at a time so each address is judged before it is asked: the package's answer, its body unread. */
export async function openPackage(link: string, get: typeof fetch = fetch, signal: AbortSignal = AbortSignal.timeout(DOWNLOAD_LIMIT_MS)): Promise<Response> {
  let url = allowed(link);
  for (let hop = 0; hop < MOST_HOPS; hop++) {
    let answer: Response;
    try {
      answer = await get(url, { redirect: "manual", signal });
    } catch {
      throw new PackageUnavailable({ message: "Discord's link could not be reached" });
    }
    if (answer.ok && servesPackages(url)) return answer;
    await answer.body?.cancel().catch(() => {});
    if (answer.ok) throw new PackageRefused({ reason: "page" });
    const next = answer.status >= 300 && answer.status < 400 ? answer.headers.get("location") : null;
    if (next !== null) url = allowed(next, url);
    else if (answer.status >= 500 || answer.status === 408 || answer.status === 429) throw new PackageUnavailable({ message: `Discord's link answered ${answer.status}` });
    else throw new PackageRefused({ reason: "gone" });
  }
  throw new PackageRefused({ reason: "hops" });
}

/** Saves the package `link` leads to in `downloads`, under a name none there has: its name. Nothing is left there when it fails. */
export async function savePackage(link: string, downloads: string, get: typeof fetch = fetch): Promise<string> {
  // An emailed download can arrive before the first job takes the browser.
  prepareExportBrowserStorage(dirname(downloads));
  const signal = AbortSignal.timeout(DOWNLOAD_LIMIT_MS);
  const answer = await openPackage(link, get, signal);
  // A name starting with a dot is listed to no round, so none reports the file before it is whole.
  const partial = join(downloads, ".discord-package.part");
  try {
    try {
      await mkdir(downloads, { recursive: true });
      await pipeline(Readable.fromWeb(answer.body as Parameters<typeof Readable.fromWeb>[0]), createWriteStream(partial, { mode: 0o600 }), { signal });
    } catch {
      throw new PackageUnavailable({ message: "the package's download did not finish" });
    }
    if (!isDiscordPackage(partial)) throw new PackageRefused({ reason: "not-package" });
    let name = "package.zip";
    for (let n = 1; existsSync(join(downloads, name)); n++) name = `package-${n}.zip`;
    await rename(partial, join(downloads, name));
    return name;
  } finally {
    await rm(partial, { force: true });
  }
}

export interface EmailedOptions {
  readonly dataDir: string;
  readonly now: number;
  readonly dryRun: boolean;
  readonly log: (line: string) => void;
  readonly mail: Mail;
  /** The export browser's downloads. */
  readonly downloads: string;
  readonly place: NotePlace;
  /** `fetch`, unless a test's. */
  readonly get?: typeof fetch;
}

/** Fetches the package Discord emailed for the pending request, if there is one and its email has come. */
export const fetchEmailedPackage = Effect.fn("fetchEmailedPackage")(function* (options: EmailedOptions) {
  const { dataDir, now, log, mail, downloads, place } = options;
  const host = yield* RoundHost;
  const notes = yield* runNotes({ dataDir, stateFile: MAC_STATE, now, log });
  const request = pendingRequest(parseEvents((yield* host.read(SHARED.events)) ?? "").events, "discord", dayKey(now));
  if (!request) return;
  const kept = (yield* Effect.promise(() => readState(dataDir, MAC_STATE))).emailed;
  const state: EmailedState = kept?.request === request.id ? kept : { request: request.id, refused: [] };
  if (state.gaveUp) return;
  if (options.dryRun) return log("discord: would look for the package's email");
  // A round could report the same package, and it would then be taken twice.
  if ((yield* host.runs).some((run) => run.alive)) return log("discord: a round is running, so the next run looks for the package's email");

  /** The state kept, once what is asked of the mail or the link was answered. */
  const answered = Effect.suspend(() => {
    if (!state.failingSince && !state.gaveUp) return Effect.void;
    delete state.failingSince;
    delete state.failureTold;
    return keep;
  });
  const keep = Effect.promise(() => updateState(dataDir, (newest) => void (newest.emailed = state), MAC_STATE));
  const note = (what: string, text: string) => notes.note(`mac-exports-${request.id}-email-${what}`, `${NOTE_HEAD} Discord: ${text}`);

  yield* Effect.gen(function* () {
    // A day more than the request's own, whose day the mail service may count in another time zone.
    const found = yield* mail.search(`subject:"${SUBJECT}" -in:sent after:${addDays(dayKey(Date.parse(request.at)), -1)}`);
    const { answer, refused } = answering(found, Date.parse(request.at));
    for (const { id, why } of refused.filter(({ id }) => !state.refused.includes(id))) {
      log(`discord: refused message ${id}: ${why}`);
      yield* note(`${id}-refused`, `an email about a data package (message ${id} in mail-axi) was refused: ${why}. Its link was not opened, and nobody needs to open it.`);
      state.refused.push(id);
      yield* keep;
    }
    if (!answer) return yield* answered;
    const words = yield* mail.words(answer.id);
    const name = yield* Effect.tryPromise({
      try: () => savePackage(firstLink(words), downloads, options.get),
      catch: (error) => (error instanceof PackageRefused || error instanceof PackageUnavailable ? error : new PackageUnavailable({ message: "the package could not be saved" })),
    }).pipe(
      Effect.catchTag("PackageRefused", ({ reason }) =>
        Effect.gen(function* () {
          const why = NO_PACKAGE[reason];
          log(`discord: no package from message ${answer.id}: ${why}`);
          yield* note(`${answer.id}-no-package`, `the package could not be fetched from its email (message ${answer.id} in mail-axi): ${why}. ` +
            (HIS_TO_OPEN.includes(reason) ? `The link is still to be opened by hand: ${openedByHand(place)}.` : "Nobody should open that link before firstmate has looked at the message."));
          state.gaveUp = why;
          return null;
        })),
    );
    if (name) {
      const { files } = yield* Effect.promise(() => hashedDownloads([{ name, path: join(downloads, name) }]));
      const event: ExportEvent = { id: randomUUID(), at: new Date(now).toISOString(), kind: "downloaded", platform: "discord", files };
      yield* Effect.promise(() => appendFile(join(roundFolder(dataDir), SHARED.events), `${JSON.stringify(event)}\n`));
      log(`discord: fetched the package from message ${answer.id}`);
    }
    yield* answered;
  }).pipe(
    Effect.catchTag(["MailFailed", "PackageUnavailable"], (failed) =>
      Effect.gen(function* () {
        log(`discord: the package's email: ${failed.message}; the next run tries again`);
        state.failingSince ??= new Date(now).toISOString();
        if (!state.failureTold && now - Date.parse(state.failingSince) >= FAILING_MS) {
          yield* note("failing", `the package could not be looked for in the mail, or downloaded, for a day (\`${place.status}\` says since when, the job's log why). The collector goes on trying. If Discord's email has come, ${openedByHand(place)}.`);
          state.failureTold = true;
        }
        yield* keep;
      })),
  );
});
