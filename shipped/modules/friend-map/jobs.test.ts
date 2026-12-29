// What Friend Map's scheduled jobs write in their launchd agents, with the module where this repository ships it, under
// modules/: each agent starts its job's launcher (the core's server/launcher.c, named after the job: what macOS shows,
// and what a grant is given to), and each script's name is, character for character, what it was when the module named
// it by hand, so an agent's plist written again runs what it ran. The module works each name out from where its own
// file is (so it holds kept beside a checkout too); here it is held to the value.

import { describe, expect, it } from "vitest";
import { plist as macCallsPlist, SCRIPT as MAC_CALLS_SCRIPT } from "../../../modules/friend-map/connectors/whatsapp-db/macCalls.ts";
import { plist as macImportsPlist, SCRIPT as MAC_IMPORTS_SCRIPT } from "../../../modules/friend-map/jobs/macImports/live.ts";
import { launcherPath } from "../../../server/jobs.ts";

const program = (text: string) => /<key>ProgramArguments<\/key><array>(.*?)<\/array>/.exec(text)?.[1];
const strings = (items: string[]) => items.map((item) => `<string>${item}</string>`).join("");
const job = { node: "/opt/node/bin/node", repo: "/opt/life-archive", logFile: "/tmp/job.log", home: "/home/sample" };

describe("Friend Map's jobs, with the module under modules/", () => {
  it("write mac-imports' agent: its launcher, then the module's command", () => {
    expect(MAC_IMPORTS_SCRIPT).toBe("modules/friend-map/jobs/mac-imports.ts");
    expect(program(macImportsPlist(job))).toBe(strings([launcherPath("local.life-archive-mac-imports"), "/opt/node/bin/node", "--no-warnings", "modules/friend-map/jobs/mac-imports.ts", "run"]));
  });

  it("write the Mac WhatsApp calls' agent with the program it had, through its launcher, run in the checkout", () => {
    expect(MAC_CALLS_SCRIPT).toBe("modules/friend-map/connectors/whatsapp-db/macCalls.ts");
    const text = macCallsPlist(job);
    expect(text).toContain("<key>Label</key><string>local.life-archive-whatsapp-calls</string>");
    expect(program(text)).toBe(strings([launcherPath("local.life-archive-whatsapp-calls"), "/opt/node/bin/node", "--no-warnings", "modules/friend-map/connectors/whatsapp-db/macCalls.ts"]));
    expect(text).toContain("<key>WorkingDirectory</key><string>/opt/life-archive</string>");
    expect(text).toContain("<key>StandardOutPath</key><string>/tmp/job.log</string>");
  });
});
