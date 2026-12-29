// Friend map's work folders (the core's openWorkFolder, server/workFolder.ts): where a connector copies, or decrypts,
// what it reads (an app's database, the files taken out of an iPhone backup) to read it there, in the media folder's
// hidden .incoming (../mediaStore.ts), which nothing walks or backs up.

import { join } from "node:path";
import { INCOMING_FOLDER } from "../mediaStore.ts";

/** Where the work folders of the media folder `mediaDir` are. */
export const workFolders = (mediaDir: string): string => join(mediaDir, INCOMING_FOLDER);
