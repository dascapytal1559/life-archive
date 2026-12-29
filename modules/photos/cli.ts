// The photos module's command (README.md), `npm run module -- photos`:
//
//   npm run module -- photos status      what the server holds now, in counts, and how its automatic load is getting on
//                                        (it reads the library's facts as it starts and every 15 minutes after, and its
//                                        small pictures from when something first asks)
//   npm run module -- photos helper [test]
//                                        builds the Mac app that reads Photos for the archive (server/helper.ts); with
//                                        `test`, has the archive's server launch it to hand over a picture it draws
//                                        itself, touching no library, and say whether Photos lets it in
//
// It prints counts, times and errors, never a name, a place or a path inside the library.

import { parseArgs } from "node:util";
import { DATA_OPTION } from "life-archive/sdk/command.ts";
import { archiveUrl, LOCALE, TIME_ZONE } from "life-archive/sdk/server.ts";
import { buildHelper, deliverUrl, HELPER_APP, HELPER_NAME } from "./server/helper.ts";
import { indexPath, PHOTOS_API, type PhotosIndex } from "./wire.ts";

const { positionals } = parseArgs({ options: { ...DATA_OPTION }, allowPositionals: true });
const [command = "status", what] = positionals;

const at = (ms: number) => new Date(ms).toLocaleTimeString(LOCALE, { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" });

if (command === "status") {
  try {
    const index = (await (await fetch(`${archiveUrl()}${indexPath({ peek: true })}`)).json()) as PhotosIndex & { error?: string };
    if (index.error) throw new Error(index.error);
    const left = index.leftOut, load = index.load;
    console.log(index.source === "none" ? "No photos are loaded yet." : `${index.taken.length.toLocaleString("en")} photos loaded${index.source === "made-up" ? " (made-up)" : ""}, ${index.loadedAt ? new Date(index.loadedAt).toLocaleString(LOCALE, { timeZone: TIME_ZONE }) : ""}; colour ${index.colour ? "on" : "off"}.`);
    if (index.source !== "none") console.log(`Left out: ${left.screenshots} screenshots, ${left.savedByChat} saved by chat apps, ${left.savedBySocial} saved by social apps, ${left.hidden} hidden, ${left.videos} videos, ${left.noThumbnail} with no small picture on this Mac.`);
    const said = {
      off: "The archive loads nothing by itself here (the made-up library).",
      starting: "The automatic load has not begun yet.",
      idle: "The library's names are loaded; small pictures wait until something asks (Photos page, day reconcile, or an agent tool).",
      asking: `macOS is asking whether ${HELPER_NAME} may read Photos: click Allow on the Mac.`,
      loading: "A load is under way.",
      loaded: `The last load ended well${load.seconds !== null ? `, in ${load.seconds.toFixed(1)} s` : ""}.`,
      failed: `The last load failed: ${load.error ?? "it did not say why"}`,
    }[load.state];
    console.log(said);
    if (index.loading) console.log(`Reading small pictures: ${index.loading.done.toLocaleString("en")} of ${index.loading.total.toLocaleString("en")}.`);
    if (load.nextAt !== null) console.log(`The next load begins at ${at(load.nextAt)}.`);
  } catch (error) {
    console.error(`The archive's server did not answer at ${archiveUrl()}: ${(error as Error).message}`);
    process.exitCode = 1;
  }
} else if (command === "helper") {
  const built = await buildHelper();
  console.log(`${HELPER_NAME} is ${built === "built" ? "built" : "already built"} at ${HELPER_APP}, to hand over to ${deliverUrl()} alone.`);
  if (built === "built") console.log(`The archive's next load (within 15 minutes, or as the server starts) makes macOS ask once: "${HELPER_NAME}" would like to access your Photos.`);
  if (what === "test") {
    // Through the archive's server, the only address the app speaks to: the server makes a ticket for the app's test,
    // launches it, and says what came back. The app draws its test picture itself; no library is touched.
    try {
      const answer = await fetch(`${archiveUrl()}${PHOTOS_API}/helper/test`, { method: "POST" });
      const got = (await answer.json()) as { bytes?: number; permission?: string | null; error?: string };
      if (!answer.ok) throw new Error(got.error ?? `the server answered ${answer.status}`);
      console.log(`The helper launched, took its order from the server and handed over its test picture (${got.bytes} bytes). Photos for it: ${got.permission ?? "not said"}.`);
    } catch (error) {
      console.error(`The helper's test did not come back: ${(error as Error).message}`);
      process.exitCode = 1;
    }
  }
} else {
  console.error("npm run module -- photos status | helper [test]");
  process.exitCode = 2;
}
