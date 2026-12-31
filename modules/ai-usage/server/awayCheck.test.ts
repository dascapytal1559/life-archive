// What left this Mac, looked for in a listing longer than one string can hold. What was asked: the nightly check goes on
// as the biggest source's listing passes 512 MB, which it reads a line at a time. What the check finds of a real
// repository is transcriptVersions.test.ts's and awayFiles.test.ts's.

import { constants } from "node:buffer";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Restic, runPromise } from "life-archive/sdk/server.ts";
import { FolderRepository } from "life-archive/sdk/testing.ts";
import { checkAway } from "./awayCheck.ts";
import { openForWriting } from "./transcriptIndex.ts";

const SNAPSHOT = "6d1f".repeat(16);
const LEFT = { size: 412, sha256: "a".repeat(64), snapshot: SNAPSHOT, snapshotTime: "2026-12-27T06:00:41.120331+11:00", leftAt: "2026-12-30T19:14:02.511Z" };

/** A file as `restic ls --json` of restic 0.19.1 lists it. */
const node = (name: string, size: number) =>
  `${JSON.stringify({ name, type: "file", path: `/modules/ai-usage/transcripts/infinitary/runs/garden/${name}`, uid: 501, gid: 20, size, mode: 384, permissions: "-rw-------", mtime: "2026-12-20T06:00:00+11:00", atime: "2026-12-20T06:00:00+11:00", ctime: "2026-12-20T06:00:00+11:00", inode: 4021, message_type: "node", struct_type: "node" })}\n`;

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ai-usage-away-check-"));
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

/** A restic whose one snapshot lists `first`, then files that never left until the listing is longer than a string may be, then `last`. */
function longListing(first: string, last: string): Restic {
  const others = Array.from({ length: 4000 }, (_, n) => node(`instructions-${n}.md.zst`, 9000)).join("");
  writeFileSync(join(root, "others"), others);
  const times = Math.ceil(constants.MAX_STRING_LENGTH / others.length);
  writeFileSync(join(root, "restic.mjs"), `
    import { readFileSync } from "node:fs";
    import { once } from "node:events";
    const say = async (text) => process.stdout.write(text) || (await once(process.stdout, "drain"));
    if (process.argv.includes("snapshots")) await say(${JSON.stringify(JSON.stringify([{ id: SNAPSHOT, short_id: SNAPSHOT.slice(0, 8), time: LEFT.snapshotTime }]))});
    else {
      const others = readFileSync(${JSON.stringify(join(root, "others"))});
      await say(${JSON.stringify(first)});
      for (let n = 0; n < ${times}; n++) await say(others);
      await say(${JSON.stringify(last)});
    }
  `);
  writeFileSync(join(root, "restic"), `#!/bin/sh\nexec "${process.execPath}" "${join(root, "restic.mjs")}" "$@"\n`, { mode: 0o755 });
  return new Restic(join(root, "restic"), new FolderRepository(join(root, "repo")), { command: "true", has: () => Effect.succeed(true), store: () => Effect.void });
}

it("finds what left at both ends of a listing longer than one string can hold, and says what is not in it", async () => {
  const index = await openForWriting(root);
  index.save({ name: "infinitary", root: "/made-up" }, []);
  index.saveLeft("infinitary", ["beans.jsonl", "peas.jsonl", "leeks.jsonl"].map((name) => ({ path: `runs/garden/${name}`, version: 1, left: LEFT })));
  index.close();
  const restic = longListing(node("beans.jsonl.zst", 412), node("peas.jsonl.zst", 400));
  expect(await runPromise(checkAway({ dataDir: root, restic: Effect.succeed(restic) }))).toEqual({
    versions: 3,
    looked: 3,
    lost: [
      "infinitary/runs/garden/leeks.jsonl version 1: snapshot 6d1f6d1f does not hold it",
      expect.stringMatching(/^infinitary\/runs\/garden\/peas\.jsonl version 1: snapshot 6d1f6d1f holds .* of its /),
    ],
  });
}, 60_000);
