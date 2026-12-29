// The module's small Mac app (helper/main.swift, "Life Archive Photos"): the only part of the archive macOS lets into
// the Photos library, through PhotoKit, Apple's own door to it. The archive's server is never let in itself (it would
// need Full Disk Access, a door to everything), so the app does the reading for it:
//
// - a load (loader.ts), as the server starts and every 15 minutes after (autoload.ts): the copy of the library's
//   database the facts are read from, and, once something has asked for them, the small pictures Photos keeps on this Mac;
// - a photo at full size, for one look on the page (http.ts), which PhotoKit fetches from iCloud when only a small
//   version is on this Mac.
//
// The app is built on this Mac outside any checkout (as the jobs' launchers are, so a pull leaves it and its permission
// alone), and the server launches it for each of these through macOS's own launcher, so that it is the app macOS asks
// about, not the server's Node. Its first load makes macOS ask its owner once: "Life Archive Photos" would like to
// access your Photos.
//
// Since the app holds that permission, it is a door to every photo, so it opens only for the archive's server: the
// server launches it with a ticket alone (tickets.ts), the app claims the ticket's order from the server (a load, which
// photo at full size and how big) and hands back to the server alone what the order asked for, and the only address it
// ever speaks to is the server's own on this Mac's loopback, written into its Info.plist as it is built and sealed there
// by its signature. A program that launches it itself has no ticket the server made, and cannot point it anywhere else.
// The one file it writes is the copy of the database a load's order asks for, into the folder the server made for it.
//
// Its signature is ad hoc, so macOS knows it by the hash of what was built: each rebuild (a change to main.swift, to
// its Info.plist, or to the archive's port) is a new app to macOS, which asks about Photos again. The server launches
// only the app built from the source it runs (helperCurrent), so an older build is never used. macOS only: elsewhere
// the photos are not loaded, and a photo at full size is refused, saying so.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { archiveUrl } from "life-archive/sdk/server.ts";
import { deliverPath } from "../wire.ts";
import type { HelperRun } from "./http.ts";

const run = promisify(execFile);
const SOURCE = fileURLToPath(new URL("../helper/main.swift", import.meta.url));

/** The app's name as macOS shows it, and its identity to macOS's privacy settings. */
export const HELPER_NAME = "Life Archive Photos";
export const HELPER_ID = "local.life-archive.photos";
/** Where it is built: beside the jobs' launchers, outside any checkout. */
export const HELPER_APP = join(homedir(), "Library", "Application Support", "LifeArchive", `${HELPER_NAME}.app`);

/** Who an app is built as: its identity to macOS, and the one address it speaks to. */
export interface HelperBuild {
  readonly id: string;
  readonly deliver: string;
}

/** The archive's server's own address for the app, on this Mac's loopback at the port the server listens on. */
export const deliverUrl = (): string => `http://127.0.0.1:${Number(new URL(archiveUrl()).port || 80)}${deliverPath()}`;
const ARCHIVE_BUILD = (): HelperBuild => ({ id: HELPER_ID, deliver: deliverUrl() });

export const binaryOf = (app: string): string => join(app, "Contents", "MacOS", "life-archive-photos");
/** What the app at `app` was built from, kept beside it (inside it, it would break the seal of its signature). */
const stampOf = (app: string) => `${app}.source.sha256`;

const xml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The app's Info.plist: its identity, and the server's address it alone speaks to (LifeArchiveDeliver). */
export const infoPlist = ({ id, deliver }: HelperBuild): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>${xml(id)}</string>
  <key>CFBundleName</key><string>${HELPER_NAME}</string>
  <key>CFBundleDisplayName</key><string>${HELPER_NAME}</string>
  <key>CFBundleExecutable</key><string>life-archive-photos</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSUIElement</key><true/>
  <key>NSPhotoLibraryUsageDescription</key><string>The life archive shows your photos on its Photos page: it reads the small pictures Photos keeps on this Mac, and a photo at full size when you open one. The pictures are held in the archive's memory only, never kept.</string>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>LifeArchiveDeliver</key><string>${xml(deliver)}</string>
</dict>
</plist>
`;

/** What an app built now as `build` would be built from. */
const stampFor = (build: HelperBuild) => createHash("sha256").update(readFileSync(SOURCE)).update(infoPlist(build)).digest("hex");

/** Whether the helper is built at `app`. */
export const helperBuilt = (app = HELPER_APP): boolean => existsSync(binaryOf(app));

/** Whether the app at `app` was built from the source this server runs, as `build`: the only one the server launches. */
export function helperCurrent(app = HELPER_APP, build = ARCHIVE_BUILD()): boolean {
  if (!helperBuilt(app)) return false;
  try {
    return readFileSync(stampOf(app), "utf8").trim() === stampFor(build);
  } catch {
    return false;
  }
}

/**
 * Builds the helper at `app` from helper/main.swift, signed ad hoc under its own identity, to speak to `build`'s
 * address alone: "built" when it is new or what it is built from changed (macOS then asks about Photos again),
 * "unchanged" when what is there was built from this, which keeps its permission.
 */
export async function buildHelper(app = HELPER_APP, build = ARCHIVE_BUILD()): Promise<"built" | "unchanged"> {
  if (process.platform !== "darwin") throw new Error("the helper is a Mac app: a photo at full size needs macOS's Photos");
  if (helperCurrent(app, build)) return "unchanged";
  const stamp = stampFor(build);
  await mkdir(dirname(app), { recursive: true });
  const work = await mkdtemp(join(dirname(app), ".building-"));
  try {
    const built = join(work, "app");
    await mkdir(join(built, "Contents", "MacOS"), { recursive: true });
    await run("/usr/bin/xcrun", ["swiftc", "-O", "-swift-version", "5", "-o", binaryOf(built), SOURCE]);
    await chmod(binaryOf(built), 0o755);
    await writeFile(join(built, "Contents", "Info.plist"), infoPlist(build));
    await run("/usr/bin/codesign", ["--sign", "-", "--force", "--identifier", build.id, built]);
    await rm(app, { recursive: true, force: true });
    await rename(built, app);
    await writeFile(stampOf(app), `${stamp}\n`);
    return "built";
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** Launches the helper with `args`, in the background, as an app of its own (so macOS's question names it). */
export async function launchHelper(args: readonly string[], app = HELPER_APP): Promise<void> {
  await run("/usr/bin/open", ["-g", "-n", "-a", app, "--args", ...args]);
}

/** Why the archive's server cannot launch the app now, in words with what to do; null when it can. */
export function helperUnready(app = HELPER_APP, build = ARCHIVE_BUILD()): string | null {
  if (process.platform !== "darwin") return "Photos is a Mac's library, and this archive's server is not running on a Mac";
  if (!helperBuilt(app)) return `${HELPER_NAME}, the app that reads Photos for the archive, is not built yet: run \`npm run module -- photos helper\` on the Mac`;
  if (!helperCurrent(app, build)) return `${HELPER_NAME}, the app that reads Photos for the archive, was built from other code than the server runs: run \`npm run module -- photos helper\` on the Mac (macOS then asks about Photos once more)`;
  return null;
}

/** Runs the archive's helper on `order` (http.ts's HelperRun): a ticket made, the app launched with it alone, and what it hands back waited for. */
export const runHelper: HelperRun = async (order, tickets) => {
  const why = helperUnready();
  if (why) throw new Error(why);
  const { ticket, arrives } = tickets.expect(order);
  launchHelper([ticket]).catch((error: Error) => tickets.cancel(ticket, new Error(`the helper could not be launched: ${error.message}`)));
  return arrives;
};
