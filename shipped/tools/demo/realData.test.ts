// What of a demo built with real data is real (tools/demo/realData.ts), of the modules this repository ships: none
// names a service no module hands its real data on through, and the real rituals reach what the demo's check has always
// compared (Rituals' own, the calendar's and the Fitness page's). The mechanism, on made-up modules, is the core's
// (tools/demo/realData.test.ts).

import { describe, expect, it } from "vitest";
import { dependenceProblems, listedPaths, reachedBy, reachOf } from "../../../tools/demo/realData.ts";
import { demoModules } from "../../../tools/demo/snapshot.ts";

describe("what a build with real data holds real", () => {
  it("names, of the modules installed here, no service that no module hands its real data on through", async () => {
    expect(dependenceProblems(await demoModules())).toEqual([]);
  });

  it("is, for the real rituals, what the check has always compared: rituals' own, the calendar's and the Fitness page's", async () => {
    const reach = reachOf(["rituals"], await demoModules())!;
    expect([...reach.databases].sort()).toEqual(["calendar.sqlite", "modules/exercise/exercise.sqlite"]);
    expect([...reach.questions].sort()).toEqual(
      ["/api/m/rituals", "/api/habits", "/api/ritual-days", "/api/calendar/days", "/api/m/exercise/activities", "/api/m/exercise/pillars", "/api/workouts"].sort(),
    );
    // Of the activities' pages and playbacks, only those of the activities logged in Rituals.
    const activities = "/api/m/exercise/activities";
    const listed = listedPaths(reach, () => ({ status: 200, body: { activities: [{ id: "polar-1", logged: null }, { id: "rituals-2026-03-14-1", logged: { title: "made up" } }, null] } }));
    expect(listed).toEqual(new Map([[activities, new Set([`${activities}/rituals-2026-03-14-1`, `${activities}/rituals-2026-03-14-1/playback`])]]));
    expect(reachedBy(reach, `${activities}/polar-1`, listed)).toBe(false);
    expect(reachedBy(reach, `${activities}/rituals-2026-03-14-1/playback`, listed)).toBe(true);
  });
});
