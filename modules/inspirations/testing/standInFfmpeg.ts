// Stand-ins for ffprobe and ffmpeg (shell scripts in a test's own folder, named to the code by FFMPEG_DIR, as
// visits/media.ts finds them): ffprobe says every file is a video of `seconds` with a sound, and ffmpeg writes made-up
// bytes to the file it is asked for (its last argument) and notes each run's arguments, a line each, in `ran`.

import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface StandInFfmpeg {
  /** Each ffmpeg run's arguments, so far. */
  readonly runs: () => string[][];
  /** Puts FFMPEG_DIR back as it was. */
  readonly restore: () => void;
}

/** The stand-ins in `folder`, named in FFMPEG_DIR until restored. */
export function standInFfmpeg(folder: string, seconds = 12.5): StandInFfmpeg {
  const dir = join(folder, "stand-in-ffmpeg");
  const log = join(dir, "ran.log");
  mkdirSync(dir, { recursive: true });
  writeFileSync(log, "");
  const script = (name: string, body: string) => {
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  };
  script("ffprobe", `echo '{"format": {"duration": "${seconds}"}, "streams": [{"codec_type": "video"}, {"codec_type": "audio"}]}'`);
  script("ffmpeg", `printf '%s\\t' "$@" >> '${log}'; echo >> '${log}'; for last in "$@"; do :; done\nprintf 'made-up joined video' > "$last"`);
  const before = process.env.FFMPEG_DIR;
  process.env.FFMPEG_DIR = dir;
  return {
    runs: () => readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => line.split("\t").filter(Boolean)),
    restore: () => {
      if (before === undefined) delete process.env.FFMPEG_DIR;
      else process.env.FFMPEG_DIR = before;
    },
  };
}
