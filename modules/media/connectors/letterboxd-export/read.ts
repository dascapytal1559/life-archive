// The letterboxd-export connector: his diary from Letterboxd's account export, filed as every platform's export is
// (platform-exports/letterboxd/<export date>/, its zip or unpacked; docs/data.md's "Platform exports"), and only read.
// diary.csv's entries are film-watch copies (../../server/letterboxd.ts's exportEntries), reviews.csv gives each its
// review's length; what the export keeps of deleted entries (its deleted/ and orphaned/ folders) is left out, and a
// row it cannot read is counted (tally letterboxd-rows-not-read), never guessed at. An export imported again changes
// nothing; a newer one adds what is new.

import { whole, type Connector } from "life-archive/sdk/connector.ts";
import type { FilmWatchEvent } from "../../events.ts";
import { parseCsv } from "../../server/csv.ts";
import { exportEntries } from "../../server/letterboxd.ts";
import { exportTexts, inDeleted, nameOf } from "../exportFiles.ts";
import { manifest } from "./manifest.ts";

export const UNREAD_TALLY = "letterboxd-rows-not-read";

const WANTED = (path: string) => !inDeleted(path) && (nameOf(path) === "diary.csv" || nameOf(path) === "reviews.csv");

export const letterboxdExport: Connector<FilmWatchEvent> = {
  manifest,
  history: ({ sources, emit }) =>
    whole(async () => {
      let unread = 0;
      let diaries = 0;
      for (const source of sources) {
        const files = await exportTexts(source, WANTED);
        const reviews = files.filter((file) => nameOf(file.path) === "reviews.csv").flatMap((file) => parseCsv(file.text));
        for (const diary of files.filter((file) => nameOf(file.path) === "diary.csv")) {
          diaries++;
          const read = exportEntries(parseCsv(diary.text), reviews);
          unread += read.unread;
          for (const event of read.events) await emit(event);
        }
      }
      if (diaries === 0) throw new Error("no diary.csv in the export: is it Letterboxd's account export (Settings, Data, Export your data)?");
      if (unread > 0) await emit({ kind: "tally", name: UNREAD_TALLY, count: unread });
    }),
};
