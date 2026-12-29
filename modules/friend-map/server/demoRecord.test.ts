// Friend map's part of the demo's build (demoRecord.ts), over a recorder answering as the server would for a made-up
// archive of one person and one tag: it records the tags themselves, which the page reads, and no tag's people, which
// only No name except… asks (shownNames.ts), and the demo offers no picking.

import { expect, test } from "vitest";
import type { DemoRecorder } from "life-archive/sdk/server.ts";
import { DEFAULT_SETTINGS } from "../page/src/settings.ts";
import { recordFriendMap } from "./demoRecord.ts";

test("the demo records the tags and no tag's people", async () => {
  const asked: string[] = [];
  const answers: Record<string, unknown> = {
    "/api/settings": { settings: DEFAULT_SETTINGS, problems: [] },
    "/api/archive/people": { people: [{ id: 1 }] },
    "/api/archive/tags": [{ name: "climbing", count: 1 }],
    "/api/archive/people/1/groups": [],
    "/api/archive/changes": [],
  };
  const recorder: DemoRecorder = {
    folder: "/made-up",
    network: false,
    json: async <T,>(path: string) => {
      asked.push(path);
      const route = path.replace(/^.*?\/api\//, "/api/").replace(/\?.*$/, "");
      return (answers[route] ?? {}) as T;
    },
    file: async () => false,
  };
  await recordFriendMap(recorder);
  expect(asked.filter((path) => path.endsWith("/api/archive/tags"))).toHaveLength(1);
  expect(asked.filter((path) => /\/api\/archive\/people\?/.test(path))).toEqual([]);
});
