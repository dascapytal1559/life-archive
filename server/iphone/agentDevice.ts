// agent-device (Callstack's, MIT, pinned in package.json), as the archive's jobs run it on the owner's iPhone
// (docs/iphone.md): one command a call, `--json`, every call of a run in one session of its own. On a real iPhone it
// works through an XCTest runner it builds once and installs on the phone, signed with the owner's Apple developer team
// (IPHONE_TEAM_ID and IPHONE_RUNNER_BUNDLE_ID in .env.local), which opens the phone's own apps by their bundle ids and
// finds their controls by their accessibility labels. Nothing happens on the Mac's screen, and nothing is asked of it
// but the developer tools' own permission (DevToolsSecurity). Its state (a daemon, its logs) is kept in
// ~/Library/Application Support/LifeArchive/agent-device; its runner's build, in its own ~/.agent-device/.

import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Context, Data, Effect, Layer } from "effect";
import { envSetting } from "../dataHome.ts";

/** agent-device's own program, from the core's packages: its package's bin/, beside the dist/src/ its entry is in. */
const program = () => fileURLToPath(new URL("../../bin/agent-device.mjs", import.meta.resolve("agent-device")));
/** Where its daemon and logs are kept: outside any checkout, the owner's alone. */
export const STATE_FOLDER = join(homedir(), "Library", "Application Support", "LifeArchive", "agent-device");
/** How long one command may take; the first ever builds and installs the runner, which takes minutes. */
const CALL_MS = 10 * 60_000;

/** A command agent-device refused or failed: which, and its own code and reason when it gave them; never its words, which may quote the screen. */
export class AgentDeviceFailed extends Data.TaggedError("AgentDeviceFailed")<{ readonly command: string; readonly message: string; readonly code?: string; readonly reason?: string }> {}

/** agent-device as a run uses it: one command's `data`, its session and device named for it. */
export class AgentDevice extends Context.Service<AgentDevice, {
  readonly run: (args: readonly string[]) => Effect.Effect<Record<string, unknown>, AgentDeviceFailed>;
}>()("life-archive/AgentDevice") {}

/** What signs the runner: .env.local's IPHONE_TEAM_ID and IPHONE_RUNNER_BUNDLE_ID, or what is missing. */
export function signing(read: (key: string) => string | undefined = envSetting): { team: string; bundle: string } | { missing: string[] } {
  const team = read("IPHONE_TEAM_ID");
  const bundle = read("IPHONE_RUNNER_BUNDLE_ID");
  if (team && bundle) return { team, bundle };
  return { missing: [team ? null : "IPHONE_TEAM_ID", bundle ? null : "IPHONE_RUNNER_BUNDLE_ID"].filter((key): key is string => key !== null) };
}

/** What `--json` printed, as success's data or the failure. */
export function answerOf(command: string, stdout: string): Record<string, unknown> | AgentDeviceFailed {
  let parsed: { success?: boolean; data?: Record<string, unknown>; error?: { code?: string; details?: { reason?: string } } };
  try {
    parsed = JSON.parse(stdout) as typeof parsed;
  } catch {
    return new AgentDeviceFailed({ command, message: "agent-device printed no JSON" });
  }
  if (parsed.success) return parsed.data ?? {};
  const { code, details } = parsed.error ?? {};
  const given = [code, details?.reason].filter(Boolean).join(", ");
  return new AgentDeviceFailed({ command, message: `agent-device's ${command} failed${given ? ` (${given})` : ", and gave no reason"}`, ...(code ? { code } : {}), ...(details?.reason ? { reason: details.reason } : {}) });
}

/** agent-device on the iPhone `udid`, every command in `session`. */
export const agentDeviceLayer = ({ session, udid }: { session: string; udid: string }) =>
  Layer.sync(AgentDevice, () => ({
    run: (args: readonly string[]) =>
      Effect.gen(function* () {
        const signed = signing();
        if ("missing" in signed) return yield* new AgentDeviceFailed({ command: args[0] ?? "", message: `${signed.missing.join(" and ")} not set in .env.local: the runner is signed with the owner's Apple developer team (docs/iphone.md's "What it needs")` });
        const env = {
          ...process.env,
          AGENT_DEVICE_STATE_DIR: STATE_FOLDER,
          AGENT_DEVICE_IOS_TEAM_ID: signed.team,
          AGENT_DEVICE_IOS_BUNDLE_ID: signed.bundle,
        };
        const stdout = yield* Effect.callback<string>((resume, signal) => {
          execFile(process.execPath, [program(), ...args, "--udid", udid, "--session", session, "--json"], { env, signal, timeout: CALL_MS, maxBuffer: 32 * 1024 * 1024 }, (_error, out) => resume(Effect.succeed(String(out))));
        });
        const answer = answerOf(args[0] ?? "", stdout);
        return answer instanceof AgentDeviceFailed ? yield* answer : answer;
      }),
  }));
