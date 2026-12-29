// Made-up visits' hosts for the tests of the visits (server/visits/*.test.ts): one whose curl answers from made-up sites,
// and one whose yt-dlp writes made-up files; never a real host, never a site. Each notes every command run on it and holds
// the folders made on it, so a test sees what is asked and what is left behind.

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import type { SiteAnswer } from "../server/siteGet.ts";
import { longTime, type Reach, VisitFailed, type VisitHost } from "../server/visits/host.ts";
import { installChecked, VISIT_BUDGETS, YT_DLP_BUILDS } from "../server/visits/ytdlp.ts";

export const HOME = "/Users/made-up";

/** What it calls itself, as the hosts' messages start: "on the made-up host, curl failed: ...". */
export const AT = "on the made-up host";

/** The shell words of a command, as /bin/sh reads single-quoted ones (all that curlCommand writes). */
export function words(command: string): string[] {
  return [...command.matchAll(/'((?:[^']|'\\'')*)'|(\S+)/g)].map((m) => (m[1] !== undefined ? m[1].replace(/'\\''/g, "'") : m[2]));
}

/**
 * What a made-up host is told to fail: being reached at all (its reason), every command from the `n`th on, every file
 * brought out; or its curl's exit every time, its first `drops` curls cut by the network, its curl stopped past its
 * time, or a first redirect.
 */
export interface HostDown {
  reach?: string;
  fromCommand?: number;
  curlExit?: number;
  drops?: number;
  curlTimesOut?: boolean;
  redirect?: string;
  bringOut?: boolean;
}

export interface MadeUpHost {
  readonly reach: Reach;
  readonly host: VisitHost;
  /** Every command run on it, and every request its curl made (the link, its headers and its flags). */
  readonly ran: string[];
  readonly curled: Array<{ url: string; headers: Record<string, string>; flags: string[] }>;
  /** The folders it holds now. */
  readonly folders: Set<string>;
}

/** A made-up host whose curl answers each link with `answer`, unless `down` says what to fail. */
export function madeUpHost(answer: (url: string) => SiteAnswer, down: HostDown = {}): MadeUpHost {
  const ran: string[] = [];
  const curled: MadeUpHost["curled"] = [];
  const folders = new Set<string>();
  const bodies = new Map<string, Uint8Array>();
  const run = (command: string, seconds: number, what = command.split(" ")[0]): Effect.Effect<string, VisitFailed> =>
    Effect.gen(function* () {
      ran.push(command);
      if (down.fromCommand !== undefined && ran.length >= down.fromCommand) return yield* new VisitFailed({ message: "the made-up host went away" });
      const made = /^d="\$HOME\/(inspirations\/previews\/[0-9a-f-]+)" && mkdir -p "\$d" && cd "\$d" && pwd$/.exec(command);
      if (made) {
        folders.add(`${HOME}/${made[1]}`);
        return `${HOME}/${made[1]}`;
      }
      const removed = /^rm -rf '([^']+)'$/.exec(command);
      if (removed) {
        folders.delete(removed[1]);
        return "";
      }
      const said = words(command);
      if (said[2] === "&&" && said.includes("curl")) {
        const dir = said[1];
        const end = said.findIndex((w) => w.startsWith("2>"));
        const url = said[end - 1];
        const headers = Object.fromEntries(said.flatMap((w, i) => (said[i - 1] === "-H" ? [w.split(/: (.*)/s).slice(0, 2)] : [])));
        const flags = said.slice(said.indexOf("curl"), end).filter((w) => w.startsWith("-"));
        curled.push({ url, headers, flags });
        if (down.curlTimesOut) return yield* new VisitFailed({ message: `${AT}, ${what} took longer than the ${longTime(seconds * 1000)} it was given`, timedOut: true });
        if (down.curlExit) return `answered 000 \ntype \ncurl ${down.curlExit}\ncurl: (${down.curlExit}) Could not resolve host: ${new URL(url).hostname}`;
        if (down.drops && curled.length <= down.drops) return `answered 000 \ntype \ncurl 56\ncurl: (56) Recv failure: Connection reset by peer`;
        if (down.redirect && curled.length === 1) return `answered 302 ${down.redirect}\ntype text/html\ncurl 0`;
        const answered = answer(url);
        const n = said.find((w, i) => said[i - 1] === "-o")!;
        bodies.set(`${dir}/${n}`, answered.body);
        return `answered ${answered.status} ${answered.location ?? ""}\ntype ${answered.contentType ?? ""}\ncurl 0`;
      }
      return yield* new VisitFailed({ message: `${AT}, ${what} failed: no such command` });
    });
  const host: VisitHost = {
    name: "the made-up host",
    at: AT,
    run,
    bringOut: (path, folder) =>
      Effect.gen(function* () {
        const name = path.split("/").at(-1)!;
        if (down.bringOut) return yield* new VisitFailed({ message: "the made-up host went away" });
        const body = bodies.get(path);
        if (!body) return yield* new VisitFailed({ message: `the ${name} could not be brought out of the made-up host: no such file` });
        yield* Effect.promise(() => writeFile(join(folder, name), body));
        return join(folder, name);
      }),
    ytDlp: Effect.die("no yt-dlp in these tests"),
    browser: Effect.die("no browser in these tests"),
  };
  const reach: Reach = () => (down.reach ? Effect.fail(new VisitFailed({ message: down.reach })) : Effect.succeed(host));
  return { reach, host, ran, curled, folders };
}

/** Where the made-up host keeps its yt-dlp, and the command that runs it. */
export const YT_DLP = "$HOME/inspirations/bin/yt-dlp";
export const YT_DLP_RUN = `"${YT_DLP}"`;

/** What the made-up yt-dlp does with one run, given its words: the files it writes, or the error it fails with. */
export interface Did {
  readonly writes?: Readonly<Record<string, Uint8Array>>;
  readonly fails?: string;
}

export interface MadeUpYtDlpHost {
  readonly host: VisitHost;
  /** Every command run on it, and each yt-dlp run's words. */
  readonly ran: string[];
  readonly runs: string[][];
  /** The download folders it holds now, each with its files. */
  readonly work: Map<string, Map<string, Uint8Array>>;
}

/**
 * A made-up host whose yt-dlp does as `ytDlp` says, in a folder of the download's own, its pinned build checked first
 * (ytdlp.ts's installChecked, which it only notes). Any other command goes to `curl`'s host when one is given. With
 * `unwritten`, a file it brings out is said to be on this Mac but never written there.
 */
export function madeUpYtDlpHost(ytDlp: (args: string[]) => Did, { curl, unwritten = false }: { curl?: MadeUpHost; unwritten?: boolean } = {}): MadeUpYtDlpHost {
  const ran: string[] = [];
  const runs: string[][] = [];
  const work = new Map<string, Map<string, Uint8Array>>();
  const run = (command: string, seconds: number, what = command.split(" ")[0]): Effect.Effect<string, VisitFailed> =>
    Effect.gen(function* () {
      ran.push(command);
      if (command.startsWith(`mkdir -p "$(dirname "${YT_DLP}")"`)) return "";
      const made = /^d="\$HOME\/(inspirations\/work\/[0-9a-f-]+)" && mkdir -p "\$d" && cd "\$d" && pwd$/.exec(command);
      if (made) {
        work.set(`${HOME}/${made[1]}`, new Map());
        return `${HOME}/${made[1]}`;
      }
      const said = words(command);
      if (said[0] === "rm" && said[1] === "-rf" && work.has(said[2]!)) {
        work.delete(said[2]!);
        return "";
      }
      const folder = said[0] === "cd" && said[2] === "&&" ? work.get(said[1]!) : undefined;
      if (folder && said[3] === "ls") return [...folder.keys()].join("\n");
      if (folder && said[3] === YT_DLP_RUN) {
        const asked = said.slice(4, said.indexOf(">/dev/null"));
        runs.push(asked);
        const did = ytDlp(asked);
        if (did.fails) return yield* new VisitFailed({ message: `${AT}, ${what} failed: ${did.fails}` });
        for (const [name, bytes] of Object.entries(did.writes ?? {})) folder.set(name, bytes);
        return "";
      }
      if (curl) return yield* curl.host.run(command, seconds, what);
      return yield* new VisitFailed({ message: `${AT}, ${what} failed: no such command` });
    });
  const host: VisitHost = {
    name: "the made-up host",
    at: AT,
    run,
    bringOut: (path, folder, ms) =>
      Effect.gen(function* () {
        const name = path.split("/").at(-1)!;
        const body = work.get(path.slice(0, -name.length - 1))?.get(name);
        if (!body) return curl ? yield* curl.host.bringOut(path, folder, ms) : yield* new VisitFailed({ message: `the ${name} could not be brought out of the made-up host: no such file` });
        if (!unwritten) yield* Effect.promise(() => writeFile(join(folder, name), body));
        return join(folder, name);
      }),
    ytDlp: Effect.as(run(installChecked(YT_DLP, YT_DLP_BUILDS.macos.url, YT_DLP_BUILDS.macos.sha256), VISIT_BUDGETS.installSeconds, "fetching yt-dlp"), YT_DLP_RUN),
    browser: Effect.die("no browser in these tests"),
  };
  return { host, ran, runs, work };
}
