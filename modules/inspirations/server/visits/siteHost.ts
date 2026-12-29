// The inspirations' visits on the site host (host.ts's "site-host"; docs/site-host.md): a Linux machine reached by ssh,
// which gives each session a container of its own and throws it away, with everything a visit left in it, as the
// session ends. Its image holds yt-dlp's Linux build at the version ytdlp.ts pins (checked against its SHA-256 when the
// image is built: server/siteHost/remote/Dockerfile), curl, and Chromium, whose page is read as the same semantic
// outline this Mac's browser gives (server/siteHost/remote/outline.ts), so page.ts and posts.ts read either alike. Its
// browser keeps no profile: each session's starts empty.

import { Effect, type Scope } from "effect";
import { settings, type SiteHostFailed, type SiteSession, siteSession } from "life-archive/sdk/server.ts";
import type { HostBrowser, Reach, VisitHost } from "./host.ts";
import { longTime, VisitFailed } from "./host.ts";

/** yt-dlp in the site host's image. */
const YT_DLP_BIN = "/usr/local/bin/yt-dlp";
/** The browser's window: as tall as a post, as this Mac's is. */
const WIDTH = 620;
const HEIGHT = 740;

const said = (error: SiteHostFailed) => new VisitFailed({ message: error.message, timedOut: error.timedOut });

/** The site host's session `session` as a host the visits run on. */
export function siteHostOf(session: SiteSession): VisitHost {
  const at = "on the site host";
  return {
    name: "the site host",
    at,
    run: (command, seconds, what = command.split(" ")[0]) =>
      Effect.gen(function* () {
        const ran = yield* session.run(command, seconds).pipe(
          Effect.mapError((error) => (error.timedOut ? new VisitFailed({ message: `${at}, ${what} took longer than the ${longTime(seconds * 1000)} it was given`, timedOut: true }) : said(error))),
        );
        const output = ran.output.trim();
        if (ran.exit !== 0) return yield* new VisitFailed({ message: `${at}, ${what} failed: ${output.split("\n").slice(-3).join(" ").slice(0, 300) || `exit ${ran.exit}`}` });
        return output;
      }),
    bringOut: (path, folder, ms) =>
      Effect.gen(function* () {
        const name = path.split("/").at(-1)!;
        const file = `${folder}/${name}`;
        yield* session.readOut(path, file, ms).pipe(Effect.mapError((error) => new VisitFailed({ message: `the ${name} could not be brought out of the site host: ${error.message}`, timedOut: error.timedOut })));
        return file;
      }),
    ytDlp: Effect.succeed(YT_DLP_BIN),
    browser: Effect.gen(function* () {
      const tab = yield* session.browser(WIDTH, HEIGHT).pipe(Effect.mapError((error) => new VisitFailed({ message: `the site host's browser did not start: ${error.message}`, timedOut: error.timedOut })));
      return {
        navigate: (url) => tab.navigate(url).pipe(Effect.mapError(said)),
        look: ({ query, screenshot }) =>
          tab.look({ query, screenshot }).pipe(
            Effect.map((look) => ({ outline: look.outline, title: look.title, refs: look.refs, image: look.image ?? null })),
            Effect.mapError((error) => new VisitFailed({ message: `the site host's browser could not read the page: ${error.message}`, timedOut: error.timedOut })),
          ),
        click: (ref) => tab.click(ref).pipe(Effect.mapError(said)),
      } satisfies HostBrowser;
    }),
  };
}

/** The site host the settings name (siteHost.visits), as a visit's Reach; one ssh session for the scope. */
export const siteReach = (session: (host: string) => Effect.Effect<SiteSession, SiteHostFailed, Scope.Scope> = siteSession): Reach => () =>
  Effect.gen(function* () {
    const host = settings().siteHost.visits;
    if (!host) return yield* new VisitFailed({ message: "no site host is set: name its ssh alias in settings.json's siteHost.visits" });
    return siteHostOf(yield* session(host).pipe(Effect.mapError((error) => new VisitFailed({ message: `the site host could not be reached: ${error.message}`, timedOut: error.timedOut }))));
  });
