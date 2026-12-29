// What of the Fitness page's answers the rituals module's real data reaches (realDemo.ts): of the activities' pages and
// playbacks, only those of the activities the activities answer lists with their log in Rituals; and every one where
// no such answer reads. Whether the services it names are rituals' own is held beside both modules
// (shipped/tools/demo/realData.test.ts, and shipped/modules/exercise/services.test.ts for the keys).

import { describe, expect, it } from "vitest";
import definition from "./module.ts";
import { EXERCISE_DEPENDS_ON, loggedActivityPaths } from "./realDemo.ts";
import { ACTIVITIES_API } from "./wire.ts";

describe("what the real rituals reach of the Fitness page", () => {
  it("is the pages and playbacks of the activities logged in Rituals alone", () => {
    const answer = { status: 200, body: { activities: [{ id: "polar-2026-05-20T07:30", logged: null }, { id: "rituals-2026-03-14-1", logged: { title: "made up" } }, null] } };
    expect(loggedActivityPaths(answer)).toEqual([`${ACTIVITIES_API}/rituals-2026-03-14-1`, `${ACTIVITIES_API}/rituals-2026-03-14-1/playback`]);
    expect(loggedActivityPaths({ status: 200, body: { activities: [] } })).toEqual([]);
    expect(loggedActivityPaths(null)).toBeNull();
    expect(loggedActivityPaths({ status: 500, body: { error: "made up" } })).toBeNull();
  });

  it("is declared in module.ts", () => {
    expect(definition.demo?.dependsOn).toBe(EXERCISE_DEPENDS_ON);
  });
});
