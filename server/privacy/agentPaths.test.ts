// agentGivenPath over a made-up home folder and archive's folder of the test's own (HOME pointed at it): the places of
// the sensitive tier the privacy policy names on this computer are refused, links followed, without case, with the same words
// whether a file is there or not; a path elsewhere is answered by where it really leads.

import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agentGivenPath } from "./agentPaths.ts";

let home: string;
let archive: string;
let outside: string;
const savedHome = process.env.HOME;

beforeAll(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), "life-archive-agent-paths-home-")));
  archive = join(home, "made-up-archive");
  outside = join(home, "Desktop");
  process.env.HOME = home;
  for (const folder of [archive, outside, join(home, "Library", "Messages", "Attachments", "ab"), join(home, "Library", "Application Support", "MobileSync", "Backup", "0000"), join(home, ".local", "share", "friend-map-bridge-lab", "media"), join(home, "Pictures", "Made-up.photoslibrary", "originals"), join(home, "Library", "MessagesOther")]) {
    await mkdir(folder, { recursive: true });
  }
  await writeFile(join(outside, "IMG_0412.jpg"), "made-up");
  await writeFile(join(home, "Library", "Messages", "Attachments", "ab", "IMG_1.jpg"), "made-up");
  await writeFile(join(home, "Library", "MessagesOther", "IMG_2.jpg"), "made-up");
  await symlink(join(home, "Library", "Messages"), join(outside, "linked"));
});

afterAll(async () => {
  process.env.HOME = savedHome;
  await rm(home, { recursive: true, force: true });
});

const refusal = (given: string) => {
  const at = agentGivenPath(given, archive);
  return "refused" in at ? at.refused.replace(given, "<path>") : null;
};

describe("agentGivenPath", () => {
  it("answers a path elsewhere by where it really leads, a file there or not", () => {
    expect(agentGivenPath(join(outside, "IMG_0412.jpg"), archive)).toEqual({ real: join(outside, "IMG_0412.jpg") });
    expect(agentGivenPath("~/Desktop/IMG_0412.jpg", archive)).toEqual({ real: join(outside, "IMG_0412.jpg") });
    expect(agentGivenPath(join(outside, "none.jpg"), archive)).toEqual({ real: join(outside, "none.jpg") });
    expect(agentGivenPath(join(home, "Library", "MessagesOther", "IMG_2.jpg"), archive)).toEqual({ real: join(home, "Library", "MessagesOther", "IMG_2.jpg") });
  });

  it("refuses a path that is not a full one", () => {
    expect(agentGivenPath("IMG_0412.jpg", archive)).toEqual({ refused: "give its full path on this computer, not IMG_0412.jpg" });
  });

  it("refuses every place of the sensitive tier on this computer, with the same words whether a file is there or not", () => {
    const words = refusal(join(home, "Library", "Messages", "Attachments", "ab", "IMG_1.jpg"));
    expect(words).toMatch(/^<path> is in a private place \(the archive's own folder, a Photos library, his camera roll, the Mac's messages, an iPhone backup or the bridge rig's data\), which no agent copies from; ask the owner for the file itself, or, for a photo of his library he approved, see it by its id \(photos_pictures_content\)/);
    for (const given of [
      join(home, "Library", "Messages", "Attachments", "ab", "IMG_9.jpg"),
      "~/Library/Messages/chat.db",
      join(home, "Library", "Application Support", "MobileSync", "Backup", "0000", "Manifest.db"),
      join(home, ".local", "share", "friend-map-bridge-lab", "media", "IMG_3.jpg"),
      join(home, "Pictures", "Made-up.photoslibrary", "originals", "IMG_4.jpg"),
      join(home, "Pictures", "Gone.photoslibrary", "IMG_5.jpg"),
      join(archive, "core.sqlite"),
      archive,
      join(home, "library", "messages", "Attachments", "ab", "IMG_1.jpg"),
      join(outside, "linked", "Attachments", "ab", "IMG_1.jpg"),
      join(outside, "linked", "Attachments", "ab", "IMG_9.jpg"),
      join(outside, "..", "Library", "Messages", "IMG_6.jpg"),
    ]) {
      expect(refusal(given), given).toBe(words);
    }
  });
});
