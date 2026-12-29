// The inspirations' server half (sdk/server.ts's defineModule): the captain's saved things, each with his caption and
// his tags, and the AI's tags apart; a part of the core until 8 November 2026. Its database is its own
// (server/db.ts: modules/inspirations/inspirations.sqlite, its tables and its change log), and so are its kept files (server/files.ts: modules/inspirations/files/).
//
//   database   its tables and its change log (server/db.ts)
//   agents     its tools at the archive's MCP door: save a link with his caption, fetch what it shows on the visits'
//              host (this Mac unless set; an X post through FxTwitter), read an item whole, read a social post by link
//              without saving it to Inspirations (`inspirations_read_post`), and keep an agent's description and words
//              (server/agents.ts, server/visits/); and download a post's media as files for him, kept a week, no record
//              of the archive's (server/downloadTool.ts, server/downloads.ts)
//   routes     the Inspirations page's routes and the share sheet's capture (server/http.ts), mounted at the address
//              they had while they were the core's (wire.ts's INSPIRATIONS_API, where the iPhone's Inspire shortcut
//              posts) as well as the module's own
//   work       the server's work on what a capture leaves waiting: previews and AI tags (the SDK's AiService;
//              server/worker.ts), and the map's: each item described, embedded, clustered (server/mapWork.ts). It
//              tells no one anything: his words are only kept, never read as a request
//   services   the map's embeddings model, run on this Mac (server/embedder.ts), which its routes and work share; and
//              the fibers its agents' fetches run in, interrupted as the server stops (server/fetchRuns.ts)
//   commands   npm run archive -- inspiration ... and inspiration-tag ... (server/cli.ts)
//   checkData  its problems, for npm run check-data (server/store.ts's inspirationProblems)
//   fixtures   its made-up data, for the testing data (fixtures/)
//   demo       what the static demo's build keeps of its routes' answers (its live reads are demo.ts)
//
// The core finds this file by its place (server/modules/loader.ts) and loads it while the module is on (settings.json's
// modules.inspirations, unfinished: docs/modules.md's "Ready pages"): switched off, nothing of it runs, its routes
// answer 404 to a GET (the share sheet's capture, a POST, 405), its commands are not offered and its page is not in the rail. Its page half is viewer.tsx; README.md says
// what the module is.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { DatabaseSync } from "node:sqlite";
import { admittedHosts, AiService, archiveUrl, defineModule, Effect, Layer, liveVoiceTools } from "life-archive/sdk/server.ts";
import { writeMadeUpInspirations } from "./fixtures/inspirations.ts";
import { inspirationsAgents } from "./server/agents.ts";
import { downloadsFolder, keepDownloadsSwept, phoneOrigin } from "./server/downloads.ts";
import { INSPIRATION_HELP, INSPIRATION_OPTIONS, runInspirationCommand } from "./server/cli.ts";
import { INSPIRATIONS_DATABASE, INSPIRATIONS_DB } from "./server/db.ts";
import { Embedder, embedderLayer } from "./server/embedder.ts";
import { fetchFibersLayer, type FetchFibers } from "./server/fetchRuns.ts";
import { recordMap } from "./server/mapDemo.ts";
import { keepMap } from "./server/mapWork.ts";
import { INSPIRATIONS, inspirationsFolder, keepFile } from "./server/files.ts";
import { macX } from "./server/fxtwitter.ts";
import { inspirationsRoute } from "./server/http.ts";
import { openInspirations } from "./server/part.ts";
import { fetchPreview } from "./server/previews.ts";
import { inspirationProblems, Inspirations } from "./server/store.ts";
import { downloadOnHost } from "./server/visits/download.ts";
import { fetchOnHost, fetchSetup, visitReach } from "./server/visits/fetch.ts";
import { tryInstagramOnHost } from "./server/visits/instagram.ts";
import { previewOnHost } from "./server/visits/previews.ts";
import { keepInspirations } from "./server/worker.ts";
import { X } from "./server/x.ts";
import { downloadXPost, fetchXPost } from "./server/xPosts.ts";
import { INSPIRATIONS_API } from "./wire.ts";

const log = (line: string) => console.log(`[inspirations] ${line}`);

export default defineModule<AiService | Embedder | FetchFibers>({
  id: INSPIRATIONS,
  database: INSPIRATIONS_DATABASE,
  routes: ({ db, folder }) => inspirationsRoute(openInspirations(db), inspirationsFolder(folder)),
  mounts: [INSPIRATIONS_API],
  agents: ({ db, folder }) =>
    inspirationsAgents(
      { part: openInspirations(db), folder: inspirationsFolder(folder) },
      {
        // An X post on this Mac through FxTwitter (server/xPosts.ts); every other link on the visits' host.
        fetch: (link, platform, temp) => (platform === X ? fetchXPost(link, temp, fetchSetup(log)) : fetchOnHost(link, platform, temp, fetchSetup(log))),
        download: (link, platform, temp) => (platform === X ? downloadXPost(link, temp, macX) : downloadOnHost(link, platform, temp, visitReach())),
        // His files are answered on the archive's own address, and on the tailnet's for his phone.
        origins: { mac: archiveUrl(), phone: phoneOrigin(admittedHosts()) },
      },
      (effect) => Effect.provide(effect, liveVoiceTools()),
    ),
  // Its own service; AiService, which its work yields too, is the core's, in the server's Layer beside it.
  services: () => Layer.mergeAll(embedderLayer({ log }), fetchFibersLayer) as Layer.Layer<AiService | Embedder | FetchFibers>,
  work: ({ db, folder }) =>
    Effect.gen(function* () {
      const ai = yield* AiService;
      const embedder = yield* Embedder;
      const part = openInspirations(db);
      yield* Effect.all([
        keepInspirations({ store: part.store, folder: inspirationsFolder(folder) }, ai, {
          log,
          // An X post's preview is read on this Mac through FxTwitter (server/fxtwitter.ts); every other from the visits'
          // host, never from this Mac (server/visits/host.ts, previews.ts, instagram.ts).
          preview: (work) => (work.platform === X ? fetchPreview(work, { get: macX.get }) : previewOnHost(work, visitReach())),
          instagram: (code, pace, wants) => tryInstagramOnHost(code, pace, wants, visitReach()),
        }),
        keepMap({ map: part.map, folder: inspirationsFolder(folder) }, ai, embedder, { log }),
        keepDownloadsSwept(downloadsFolder(inspirationsFolder(folder)), log),
      ], { concurrency: "unbounded", discard: true });
    }),
  commands: {
    names: ["inspiration", "inspiration-tag"],
    options: INSPIRATION_OPTIONS,
    help: { structure: INSPIRATION_HELP },
    run: (command, args, values, context) => runInspirationCommand(command, args, values, context),
  },
  checkData: (db, folder) => inspirationProblems(db, inspirationsFolder(folder), existsSync),
  fixtures: {
    what: "made-up inspirations, for the Inspirations page",
    write: async (dataDir, { db }) => {
      const folder = inspirationsFolder(dataDir);
      await writeMadeUpInspirations(openInspirations(db).store, (bytes, name, mime) => keepFile(folder, Readable.from([bytes]), name, mime));
    },
  },
  demo: {
    record: async (recorder) => {
      await recorder.json(`${INSPIRATIONS_API}/changes?limit=40`);
      // The Map tab's map of each set, as it stands over the made-up data (made by the server's work where it could be), and its pictures.
      await recordMap(recorder);
      // Metadata alone: which kept images there are, to ask for each.
      const db = new DatabaseSync(join(inspirationsFolder(recorder.folder), INSPIRATIONS_DB), { readOnly: true });
      try {
        await Promise.all(new Inspirations(db).fileIds().map((id) => recorder.file(`${INSPIRATIONS_API}/files/${id}`)));
      } finally {
        db.close();
      }
    },
  },
  privacy: {
    guards: [
      "every visit to a social platform for the inspirations runs on the visits' host the module's `visits` setting names, never in a browser of the owner's: this Mac by default (each command in a folder of the visits' own under the user's cache, given it as its HOME and a bare environment with none of the archive's settings or keys, so curl and yt-dlp read no configuration or cookie of the owner's; a pinned yt-dlp; and a headless Chrome whose profile is made for each visit and removed as it ends, signed in to nothing, with no sync and no keychain), or the site host (the core's `siteHost.visits`: a Linux machine reached by ssh with a key that may run its gate alone, which gives each session a container of its own under gVisor, holding no secret, reaching the public internet alone, and thrown away with everything in it as the session ends; `server/siteHost/`); an agent's fetch (`inspirations_fetch`, and `inspirations_read_post` for reading a post without saving it) refuses links that are not http or https and links to this computer or a private network (by host name, IP literal, and DNS resolution on this Mac), runs in the host's own browser (this Mac's headless Chrome or the site host's Chromium, each with a profile new each session; signed in to nothing), opens the one post (an Instagram post as its embed: no feed, no inbox, no one's comments) and reads it from its semantic outline alone (its accessibility tree, password boxes masked), never its DOM; an Instagram preview is a curl on the host, logged out (no cookie sent or kept, no browser profile read), of the post's public embed page alone (its HTML and the JSON in it) and its one small picture; every other link's preview (YouTube's public oEmbed, any other page's first megabyte, for its meta tags) is a curl on the host too, logged out the same way; an X post is read on this Mac alone, through FxTwitter's public API (its author, words and media links; no key, no sign-in, no cookie), its photos and video then fetched from X's own media servers, by a reader that asks nothing but those three addresses (`modules/inspirations/server/fxtwitter.ts`): its preview, an agent's fetch, a post read and a download alike; a video is downloaded on the host, brought to this Mac only to take a few frames, transcribe its sound with the archive's own transcriber and hear it with a local audio-language model (its first 90 seconds, with those frames and the post's own words; nothing sent anywhere), and not kept; every temporary working folder a fetch or post read creates is removed as soon as the fetch finishes, fails or is interrupted (`modules/inspirations/server/visits/`)",
      "a post's media an agent downloads for the captain at his asking (`inspirations_download`) is downloaded on the visits' host too, by its pinned yt-dlp, and an X post's photos and videos on this Mac from the media links FxTwitter gives, signed in to nothing (no cookie sent or kept): a post that is private, gone or behind a sign-in is refused with that reason, never worked around; the files are brought to this Mac only into `modules/inspirations/downloads/<random id>/`, named nowhere but in the tool's answer, answered at the module's route to someone who follows their link (another site's page is refused), and removed after 7 days (`modules/inspirations/server/downloads.ts`)",
    ],
    open: [
      "what an agent fetched of an inspiration on the visits' host (this Mac or the site host) or, for an X post, through FxTwitter (`inspiration_seen` in `modules/inspirations/inspirations.sqlite`): a post's own words as its page showed them, and its sound's transcript, made on this Mac; other people's words, read at the MCP door through `inspirations_read` (saved items) or `inspirations_read_post` (any public link, without saving anything to Inspirations) by every key",
      "a post's media downloaded for the captain at his asking (`modules/inspirations/downloads/`): the files and each download's record (its link, when, each file's name, type, size and a video's length), his requested files and not the archive's records, kept 7 days and then removed",
      "the captain's inspirations, in full: each link and what is known of it, his caption, his tags and the AI's, every save and the kept files (`modules/inspirations/`; version 1, by the captain's call)",
      "for an item an agent took in: the pictures or video frames fetched of it (kept files of role `seen`), its author, its sound's name (the page's, or the tracks its words or frames name) and what its sound is like (`heard`: its music or other sounds described by a local model on this Mac), and the agent's description and suggested words (`inspiration_agent_note`, `inspiration_agent_tag`), apart from his caption and tags as the AI's tags are",
      "the inspirations' map: the AI's description of each item (written from its title, words and kept picture), every item's vector (embedded on this Mac by a local model, nothing sent), the clusters and their names, and small copies of the kept pictures for the map's canvas, made on this Mac (`modules/inspirations/`, `thumbs/`)",
    ],
  },
});
