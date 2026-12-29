import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { DISCORD_LOG_IDS as IDS, dropped, heartbeats, joined, left, logLine, stream, writeDiscordLog } from "../../fixtures/discordLog.ts";
import { voiceSessions } from "./read.ts";

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "discord-log-"));
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

const T = new Date(2026, 9, 12, 14, 0, 0).getTime();
const MIN = 60_000;

it("reads each time he was in voice once, across both logs: a drop that came back is one session, one gone quiet ends at its last sign of life, and lines after he left open nothing", async () => {
  const server = { id: IDS.channel, type: 2 };
  await writeDiscordLog(folder, [
    // A server's channel, its channel said before it connected; a stream beside it; ended by leaving.
    ...joined(T, IDS.server, server), ...heartbeats(T, T + 30 * MIN), ...stream(T + 5 * MIN, IDS.server), ...left(T + 30 * MIN, IDS.server),
  ], [
    // A direct chat's call: a drop that came back 20 seconds later, then he left.
    ...joined(T + 60 * MIN, IDS.dm, { id: IDS.dm, type: 1 }), ...heartbeats(T + 60 * MIN, T + 70 * MIN), ...dropped(T + 65 * MIN, IDS.dm, 20_000), ...left(T + 70 * MIN, IDS.dm),
    // The server again, no channel said: the Mac slept 40 minutes in, and the log went quiet.
    ...joined(T + 120 * MIN, IDS.server), ...heartbeats(T + 120 * MIN, T + 160 * MIN, MIN),
    // A slip: in and out in five seconds.
    ...joined(T + 300 * MIN, IDS.dm), ...left(T + 300 * MIN + 5_000, IDS.dm),
    // Still on as it was read.
    ...joined(T + 400 * MIN, IDS.server), ...heartbeats(T + 400 * MIN, T + 410 * MIN),
  ]);
  const read = await voiceSessions(folder, T + 411 * MIN);
  const stamp = (at: number) => logLine(at, "", "").slice(1, 24).replace(" ", "T");
  expect(read.ended).toEqual([
    { id: `${IDS.server}:${stamp(T)}`, connection: IDS.server, channel: IDS.channel, chatType: "server", at: T, endedAt: T + 30 * MIN },
    { id: `${IDS.dm}:${stamp(T + 60 * MIN)}`, connection: IDS.dm, channel: IDS.dm, chatType: "direct", at: T + 60 * MIN, endedAt: T + 70 * MIN },
    { id: `${IDS.server}:${stamp(T + 120 * MIN)}`, connection: IDS.server, chatType: "server", at: T + 120 * MIN, endedAt: T + 160 * MIN + 40 },
  ]);
  expect([read.open, read.short]).toEqual([1, 1]);
});
