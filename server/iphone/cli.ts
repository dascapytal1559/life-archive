// The iPhone driver by hand (docs/iphone.md): `npm run iphone -- <word> ...`, a step at a time, for whoever writes or
// mends a job's flow on the phone. A job calls the same steps (phone.ts) in one run of its own.
//
//   check                          the iPhone this Mac would use, whether it is connected and unlocked, and whether the
//                                  runner's signing is set; touches nothing
//   open <bundle id> --expect <t>  opens the app afresh and waits for words its first screen shows
//   look --app <bundle id>         the labels on that app's screen now (agent-device's accessibility snapshot)
//   tap <label> --app <bundle id> --expect <t>      taps the control so labelled and waits for the next screen's words
//   scroll <down|up|top|bottom> --app <bundle id>   scrolls the screen
//   home                           sends the phone home and ends the session (its runner stopped)
//   on-cable [--looks <times>]     the cable trigger's run (onCable.ts): when the phone is on the cable, runs
//                                  settings.json's iphone.onCable commands, and waits for the unlock when one needs it;
//                                  what launchd runs when the phone is plugged in and at --looks (08:00,00:05)
//   install [--dry-run]            writes the trigger's two launchd agents, the run's (local.life-archive-iphone) and the
//                                  one that starts it as the phone is plugged in (local.life-archive-iphone-plugged),
//                                  each with its program, and loads them; says what to grant
//   uninstall                      unloads and deletes them
//
// `look` prints what is on the phone's screen: use it only on a screen you mean to read, and never paste what it
// prints into a log, a commit or a prompt. Each step that does not see what it should says why, ERROR first, and
// exits 1; nothing is tried again. Each opens, reads and acts in only the app it names (`look`, `tap` and `scroll` are
// refused unless that app, opened by `open`, is in front), never one of phone.ts's NEVER_OPENED.

import "../onPinnedNode.ts";
import "../onSettings.ts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { Effect } from "effect";
import { CORE_FILE } from "../archive/coreDb.ts";
import { archiveFolder, jobNode, REPO } from "../dataHome.ts";
import { runMain } from "../effectRuntime.ts";
import { installEventAgent, installLaunchAgent, launcherPath, localTime, LOG_FOLDER, removeLaunchAgent, runArchiveFolder } from "../jobs.ts";
import { settings } from "../settings.ts";
import { onlyFor, refuseKeptByNpm } from "../trialFlags.ts";
import { LAUNCHD_LABEL, looksIn, looksOf, lookText, onCableRun, plist } from "./onCable.ts";
import { PLUGGED_LABEL, PLUGGED_SOURCE, pluggedPlist } from "./plugged.ts";
import { AgentDevice, agentDeviceLayer, signing } from "./agentDevice.ts";
import { phoneState } from "./device.ts";
import { look, openApp, type Phone, scroll, tap } from "./phone.ts";

refuseKeptByNpm("iphone");

const USAGE = `usage: npm run iphone -- check | home | on-cable [--looks <HH:MM,...>] | install [--dry-run] | uninstall
       npm run iphone -- open <bundle id> --expect <words> | look --app <bundle id>
       npm run iphone -- tap <label> --app <bundle id> --expect <words> | scroll <down|up|top|bottom> --app <bundle id>`;

const { positionals, values } = parseArgs({ allowPositionals: true, options: { expect: { type: "string" }, app: { type: "string" }, looks: { type: "string" }, "dry-run": { type: "boolean" } } });
const [command, argument] = positionals;
onlyFor(["install"], "--dry-run", values["dry-run"], command);

function usage(): never {
  console.error(USAGE);
  process.exit(2);
}

const log = (line: string) => console.log(line);
/** The one session a person's steps share, so each is a step of one walk. */
const SESSION = "life-archive-iphone";

const LOG_FILE = join(LOG_FOLDER, "iphone.log");
const LAUNCHER = launcherPath(LAUNCHD_LABEL);
const GRANT = `System Settings > Privacy & Security > Full Disk Access: click +, press Cmd-Shift-G, paste ${LAUNCHER}, choose Open, and check its switch is on (for the iPhone's backup folder, which friend map's backup reads)`;
const written = <A>(work: () => Promise<A>) => Effect.tryPromise({ try: work, catch: (error) => error as Error });

const install = Effect.gen(function* () {
  // The launcher runs this checkout on its archive: a checkout with none (a worktree, say) would run its jobs on nothing.
  const dataDir = yield* Effect.try({ try: archiveFolder, catch: (error) => error as Error });
  if (!existsSync(join(dataDir, CORE_FILE))) return yield* Effect.fail(new Error(`there is no ${CORE_FILE} in ${dataDir}: install from the checkout whose archive runs the jobs`));
  const { looks, silent } = yield* looksOf(settings().iphone.onCable);
  const repo = REPO.replace(/\/$/, "");
  const run = plist({ node: jobNode(), repo, logFile: LOG_FILE, looks });
  const plugged = pluggedPlist({ repo, logFile: LOG_FILE });
  for (const why of silent) log(`WARNING ${why}: it names no time of day to look at a phone left on the cable, so it runs only as the phone is plugged in and at the others' times.`);
  if (values["dry-run"]) {
    log(`Would build ${LAUNCHER} and write ~/Library/LaunchAgents/${LAUNCHD_LABEL}.plist:\n${run}`);
    return log(`Would build ${launcherPath(PLUGGED_LABEL)} and write ~/Library/LaunchAgents/${PLUGGED_LABEL}.plist:\n${plugged}`);
  }
  // The run's first: the other starts it at once when the phone is on the cable now.
  const runFile = yield* written(() => installLaunchAgent(LAUNCHD_LABEL, run));
  const pluggedFile = yield* written(() => installEventAgent(PLUGGED_LABEL, plugged, PLUGGED_SOURCE));
  log(`Wrote ${runFile} and ${pluggedFile} and loaded them: when the iPhone is plugged in${looks.length > 0 ? `, and at ${looks.map(lookText).join(" and ")} when it is on the cable` : ""}, settings.json's iphone.onCable runs, logging to ${LOG_FILE}. Install again after changing iphone.onCable, or a setting a command takes its time from.`);
  log(`If ${LAUNCHER} is new to macOS, give it Full Disk Access: ${GRANT}.`);
});

const program = Effect.gen(function* () {
  if (command === "install") return yield* install;
  if (command === "uninstall") {
    // What starts the run first, so nothing starts it as it goes.
    for (const label of [PLUGGED_LABEL, LAUNCHD_LABEL]) {
      const had = yield* written(() => removeLaunchAgent(label));
      log(`${had ? "Unloaded and deleted" : "There was no"} ~/Library/LaunchAgents/${label}.plist; deleted ${launcherPath(label)}.`);
    }
    return log(`${LAUNCHER}'s Full Disk Access entry is the owner's to remove.`);
  }
  if (command === "on-cable") {
    // With no archive's folder named, launchd's run says so as its failures do (raised once a day), then exits 2.
    const dataDir = runArchiveFolder({ job: "iphone", title: "Life archive: the iPhone's cable trigger", log: (line) => log(`${localTime(new Date())} ${line}`) });
    const looks = yield* Effect.try({ try: () => looksIn(values.looks ?? ""), catch: (error) => error as Error });
    yield* onCableRun({ dataDir, looks, log: (line) => log(`${localTime(new Date())} ${line}`) });
    return;
  }
  if (!["check", "look", "open", "tap", "scroll", "home"].includes(command ?? "")) return usage();
  const state = yield* phoneState;
  if (command === "check") {
    const signed = signing();
    log(`iPhone ${state.name} (${state.udid}): ${state.connected ? `connected (${state.transport ?? "?"}), ${state.unlocked ? "unlocked" : "locked"}` : "not connected"}.`);
    return log("missing" in signed ? `The runner's signing is not set: ${signed.missing.join(" and ")} in .env.local.` : `The runner is signed with team ${signed.team} as ${signed.bundle}.`);
  }
  const app = command === "open" ? argument : values.app;
  const phone: Phone = { options: { allowedApps: app ? [app] : [], log }, state };
  const run = <A>(work: Effect.Effect<A, { message: string }, AgentDevice>) => work.pipe(Effect.provide(agentDeviceLayer({ session: SESSION, udid: state.udid })));
  if (command === "open") return yield* (argument && values.expect ? run(openApp(phone, argument, values.expect)) : usage());
  if (command !== "home" && !app) return usage();
  if (command === "look") {
    for (const { ref, type, label } of yield* run(look(phone, "look"))) log(`@${ref} [${type}] ${label}`);
    return;
  }
  if (command === "tap") return yield* (argument && values.expect ? run(tap(phone, "tap", argument, { shows: values.expect })) : usage());
  if (command === "scroll") return yield* (argument === "down" || argument === "up" || argument === "top" || argument === "bottom" ? run(scroll(phone, "scroll", argument)) : usage());
  yield* run(Effect.flatMap(AgentDevice, (device) => device.run(["home"]).pipe(Effect.andThen(device.run(["close", "--shutdown"])))));
});

const outcome = await runMain(program.pipe(Effect.result));
if (outcome?._tag === "Failure") {
  const failure = outcome.failure as { message: string; step?: string };
  console.error(`ERROR ${failure.step ? `${failure.step}: ` : ""}${failure.message}`);
  process.exitCode = 1;
}
