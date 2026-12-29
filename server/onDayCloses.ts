// Imported by a module's command (sdk/command.ts), after the archive's folder and settings: the process files by the
// days the archive settled (calendar/dayCloses.ts's followClosesFile, from the closes' file in the archive's folder),
// so a job that opens no archive (the voice journal's) puts what it files on the day its time is in, a day closing at
// 06:00 only while its morning's sleep is not in. A command that opens the archive reads the calendar's own closes from
// then on. A command named no archive's folder reads none: its days close at 06:00.

import { followClosesFile } from "./calendar/dayCloses.ts";
import { namedArchiveFolder } from "./dataHome.ts";

const folder = namedArchiveFolder();
if (folder !== null) followClosesFile(folder);
