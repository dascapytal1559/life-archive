// Friend map's part of its owner's workspace in a local demo (demoWorkspace.ts), over made-up folders: his saved view
// settings are copied into the made-up folder, the saved settings alone; none saved is an empty set.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { takeFriendMapWorkspace } from "./demoWorkspace.ts";
import { pageFolder } from "./page/savedSettingsPlugin.ts";
import { viewSettingsFile } from "./page/viewSettings.ts";

const scratch = mkdtempSync(join(tmpdir(), "friend-map-demo-workspace-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("friend map's workspace part", () => {
  it("copies the saved view settings alone into the made-up folder", async () => {
    const archive = join(scratch, "archive");
    mkdirSync(pageFolder(archive), { recursive: true });
    writeFileSync(viewSettingsFile(pageFolder(archive)), JSON.stringify({ "web.colour": "amber", "web.spokes": "14", "web.shadow": "sideways", other: "left out" }));
    const folder = join(scratch, "made-up");
    await takeFriendMapWorkspace(archive, folder);
    expect(JSON.parse(readFileSync(viewSettingsFile(pageFolder(folder)), "utf8"))).toEqual({ "web.colour": "amber", "web.spokes": "14" });
  });

  it("copies an empty set when none is saved", async () => {
    const folder = join(scratch, "made-up-2");
    await takeFriendMapWorkspace(join(scratch, "nothing"), folder);
    expect(JSON.parse(readFileSync(viewSettingsFile(pageFolder(folder)), "utf8"))).toEqual({});
  });
});
