import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { settings, SettingsProblem, type Settings } from "life-archive/sdk/server.ts";
import { projectsOf, settingsProjects } from "./read.ts";

/** The testing settings with the module's section as given: what the core hands it once a settings.json is read (server/settings.test.ts refuses the key it had before it was the module's). */
const withAiUsage = (section: unknown): Settings => ({ ...settings(), moduleSettings: section === undefined ? {} : { "ai-usage": section } });

describe("the projects the archive's settings name", () => {
  it("are the module's own settings', as the core's `llmSessions.projects` were: as set, else none", () => {
    expect(settingsProjects(withAiUsage({ llmSessions: { projects: ["~/Projects/sample"] } }))).toEqual(["~/Projects/sample"]);
    expect(settingsProjects(withAiUsage(undefined))).toEqual([]);
    expect(settingsProjects(withAiUsage({ llmSessions: {} }))).toEqual([]);
    expect(() => settingsProjects(withAiUsage({ llmSession: {} }))).toThrow(SettingsProblem);
  });

  it("are read when the connector's own settings name none, the testing settings' at their new place", () => {
    expect(projectsOf({})).toEqual(["/home/sample/Projects/firstmate"]);
    expect(projectsOf({ projects: ["~/Projects/sample"] })).toEqual([join(homedir(), "Projects", "sample")]);
  });
});
