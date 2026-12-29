// The journal module's part of the static demo's build (docs/demo.md; sdk/server.ts's DemoRecorder): everything the
// Journal page can ask of the made-up vault, asked beforehand, as every question of it is known once the days are: the
// days, each day, each raw file a day names (its sources' transcripts and edit lists, and the edit lists no source
// claims), and each recording and picture of its assets/, kept as a file at its own path, which the page's player and
// pictures load as they would from the server. Run over the testing data alone; the journal reads in the trail it
// leaves are the made-up folder's.

import type { DemoRecorder } from "life-archive/sdk/server.ts";
import { noteAsset } from "../viewer/links.ts";
import { assetPath, dayPath, daysPath, rawPath, type JournalDay, type JournalDays } from "../wire.ts";

/** The pictures a day's Markdown shows from its assets/ (links.ts's noteAsset), by their address. */
const picturesOf = (markdown: string | null): string[] =>
  [...(markdown ?? "").matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)].flatMap(([, src]) => {
    const address = noteAsset(src!);
    return address ? [address] : [];
  });

export async function recordJournal(recorder: DemoRecorder): Promise<void> {
  const list = await recorder.json<JournalDays>(daysPath());
  await Promise.all(
    list.days.map(async ({ day }) => {
      const answer = await recorder.json<JournalDay>(dayPath(day));
      const raws = new Set([...answer.sources.flatMap((source) => [...source.transcripts.map((t) => t.file), ...(source.edits ? [source.edits] : [])]), ...answer.edits]);
      const files = new Set([...[...answer.sources.flatMap((source) => (source.audio ? [source.audio] : [])), ...answer.recordings].map((path) => assetPath(day, path)), ...picturesOf(answer.markdown)]);
      await Promise.all([
        ...[...raws].map((file) => recorder.json(rawPath(day, file))),
        ...[...files].map(async (path) => {
          if (!(await recorder.file(path))) throw new Error(`the journal's server had no answer for ${path}, which a made-up day names`);
        }),
      ]);
    }),
  );
}
