// The server's own launchd agent (keepRunning.ts): kept running, through its launcher, in the checkout, logging beside
// the jobs.

import { access, readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { launcherPath, SERVER_LAUNCHD_LABEL } from "./jobs.ts";
import { SERVER_LOG_FILE, serverPlist } from "./keepRunning.ts";

describe("the server's launchd agent", () => {
  const text = serverPlist({ node: "/home/sample/.vite-plus/bin/node", repo: "/home/sample/life-archive", tools: ["/home/sample/.local/bin"] });

  it("starts the server through its launcher, life-archive, in the checkout, and again whenever it stops", () => {
    expect(launcherPath(SERVER_LAUNCHD_LABEL).endsWith("/life-archive")).toBe(true);
    expect(text).toContain("<key>Label</key><string>local.life-archive</string>");
    expect(text).toContain(`<key>ProgramArguments</key><array><string>${launcherPath(SERVER_LAUNCHD_LABEL)}</string><string>/home/sample/.vite-plus/bin/node</string><string>server/main.ts</string></array>`);
    expect(text).toContain("<key>WorkingDirectory</key><string>/home/sample/life-archive</string>");
    expect(text).toContain("<key>KeepAlive</key><true/>\n<key>RunAtLoad</key><true/>");
  });

  // The owner asked that the services they reach outrank the crew's builds and agents when the processors run short.
  it("runs at Interactive, launchd's highest priority for a job, above Standard", () => {
    expect(text).toContain("<key>ProcessType</key><string>Interactive</string>");
  });

  it("finds node's folder and the tools on its PATH, and logs beside the jobs, never in /tmp", () => {
    expect(text).toContain("<string>/home/sample/.vite-plus/bin:/home/sample/.local/bin:/opt/homebrew/bin:");
    expect(SERVER_LOG_FILE).toMatch(process.platform === "darwin" ? /\/Library\/Logs\/LifeArchive\/server\.log$/ : /\/life-archive\/logs\/server\.log$/);
    expect(text).toContain(`<key>StandardOutPath</key><string>${SERVER_LOG_FILE}</string><key>StandardErrorPath</key><string>${SERVER_LOG_FILE}</string>`);
  });

  it("is installed by npm run keep-running", async () => {
    const { scripts } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { scripts: Record<string, string> };
    const [command, ...args] = scripts["keep-running"]!.trim().split(/\s+/);
    expect(command).toBe("node");
    const script = args.filter((arg) => !arg.startsWith("-"));
    expect(script).toEqual(["server/keep-running.ts"]);
    await expect(access(new URL(`../${script[0]}`, import.meta.url))).resolves.toBeUndefined();
  });
});
