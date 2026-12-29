// This Mac's demo override (tools/demo/override.ts) with the shipped modules' own parts: found by the loader, as a
// build finds them, Friend Map's look among them. The override itself, on made-up modules, is the core's
// (tools/demo/override.test.ts).

import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { overrideWorkspace } from "../../../tools/demo/override.ts";

let scratch: string;
let archive: string;

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "life-archive-demo-override-"));
  archive = join(scratch, "archive");
  mkdirSync(archive, { recursive: true });
});

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("this Mac's demo override", () => {
  it("finds the modules' parts by the loader: friend map's look among them", async () => {
    const taken = await overrideWorkspace(archive, { workspace: ["friend-map"] }, [], () => {});
    expect(taken?.pages).toEqual({ modules: ["friend-map"] });
  });
});
