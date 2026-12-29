// The photos module's part of the static demo's build (docs/demo.md; sdk/server.ts's DemoRecorder): the made-up library
// alone, painted stand-ins that are nobody's photographs (../fixtures/madeUp.ts), never a picture of a Photos library.
// It refuses to keep anything over a folder that is not a testing folder with the made-up library's marker, or whose
// server shows any library but the made-up one, so no build, whatever it is handed, can carry one of his pictures.
//
// It keeps what the Photos page asks of the made-up library: the index (facts), and each picture made of the painted
// scenes, as a file at its own address, as the page loads them from the server: the colours, each atlas page and each
// photo's small picture, the made-up day's among them (../fixtures/madeUpDay.ts). A photo at its full size is not kept
// (the page shows its small picture in the demo: viewer/PhotosSection.tsx). The picture reads it leaves in the trail are the made-up folder's.

import type { DemoRecorder } from "life-archive/sdk/server.ts";
import { madeUpCount } from "../fixtures/madeUp.ts";
import { ATLAS_PER_PAGE, atlasPath, coloursPath, indexPath, thumbPath, type PhotosIndex } from "../wire.ts";

export async function recordPhotos(recorder: DemoRecorder): Promise<void> {
  if ((await madeUpCount(recorder.folder)) === null) throw new Error("the photos module's demo is of the made-up library alone, and the folder it was built over has none (no testing folder's marker): nothing of it is kept");
  const index = await recorder.json<PhotosIndex>(indexPath());
  if (index.source !== "made-up") throw new Error(`the photos module's demo is of the made-up library alone, and the server showed ${JSON.stringify(index.source)}: nothing of it is kept`);
  const pages = Math.ceil(index.taken.length / ATLAS_PER_PAGE);
  const kept = await Promise.all([
    ...(index.colour ? [recorder.file(coloursPath(index.version))] : []),
    ...Array.from({ length: pages }, (_, page) => recorder.file(atlasPath(page, index.version))),
    ...index.taken.map((_, slot) => recorder.file(thumbPath(slot, index.version))),
  ]);
  const missing = kept.filter((got) => !got).length;
  if (missing > 0) throw new Error(`the photos module's server had no answer for ${missing} of the made-up library's pictures`);
}
