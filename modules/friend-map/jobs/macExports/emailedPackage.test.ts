// Discord's package fetched from its email (emailedPackage.ts), on made-up mail and a made-up Discord: the ask of
// 30 December 2026 that the owner need no longer open the link, and that a link from a late, second or foreign message,
// or to another host, is refused and noted and never logged. A scratch archive and folders, never the archive.

import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { Effect, Layer } from "effect";
import { ARCHIVE_COMMAND, archiveCommandsLayer, exportBrowser, type Mail, MailFailed, type MailFound, Notifier, writeZip } from "life-archive/sdk/server.ts";
import { afterEach, beforeEach, expect, it } from "vitest";
import { discordPackageFiles } from "../../fixtures/discord-package.ts";
import { openArchive } from "../../server/db.ts";
import { ALL_ON_MAC, parseEvents } from "../cuaExports/plan.ts";
import { exportRound, type ExportSide, readState, SHARED, writeState } from "../cuaExports/round.ts";
import { fetchEmailedPackage } from "./emailedPackage.ts";
import { MAC_STATE, macLayer, roundFolder } from "./host.ts";

const REQUESTED = "2027-01-05T06:10:00+11:00";
const NOW = Date.parse("2027-01-05T07:00:00+11:00");
const DAY = 86_400_000;
const LINK = "https://click.discord.com/ls/click?upn=made-up-secret-1";
const PACKAGE = "https://storage.googleapis.com/discord-harvest-prd/1234567890123456789/package.zip?Signature=made-up-secret-2";
/** A package as Discord sends it: its attachments are links, so it holds no media. */
async function madeUpPackage(): Promise<Buffer<ArrayBuffer>> {
  await writeZip(join(root, "made-up.zip"), discordPackageFiles().filter(({ name }) => /\.(json|txt)$/.test(name)));
  return Buffer.from(await readFile(join(root, "made-up.zip")));
}
/** The email as Discord words it, the package's link first and a help page's after. */
const wordsWith = (link: string) => `Hello sample.captain,\n\nyour data package is ready. You can download it here.: ${link}\n\nSee our help center article: https://click.discord.com/ls/click?upn=made-up-help for more.`;

let root: string;
let dataDir: string;
let downloads: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "emailed-package-"));
  dataDir = join(root, "data");
  downloads = join(root, "downloads");
  openArchive(join(dataDir, "modules", "friend-map", "archive.sqlite")).close();
  await mkdir(roundFolder(dataDir), { recursive: true });
  await writeFile(join(roundFolder(dataDir), SHARED.playbook), "made-up playbook");
  await writeFile(join(roundFolder(dataDir), SHARED.settings), "{}");
  await writeFile(join(roundFolder(dataDir), SHARED.events), `${JSON.stringify({ id: "event-requested-1", at: REQUESTED, kind: "requested", platform: "discord" })}\n`);
  await writeState(dataDir, { schedule: { at: "06:00", enabled: false, model: "made-up-model" }, seen: [], imports: [], rounds: [] }, MAC_STATE);
});
afterEach(() => rm(root, { recursive: true, force: true }));

const place = { name: "this Mac's export browser", screen: "in the made-up export browser", status: "made-up status", nudge: "made-up nudge", silent: "made-up silence", fetchesEmailed: true };
const side: ExportSide = { host: "mac", stateFile: MAC_STATE, hosting: ALL_ON_MAC, ownerEvents: Effect.succeed([]), place };

const message = (id: number, at: string, from = "Discord <noreply@discord.com>"): MailFound => ({ id, at, from, subject: "Your Discord data package is ready!" });
const ANSWER = message(501, "2027-01-05T06:27:00+11:00");

/** This Mac's collector over made-up mail and a made-up web: every address `web` does not name is asked for in vain. */
function mac({ found = [ANSWER], words = wordsWith(LINK), web = {}, mailDown = false }: { found?: MailFound[]; words?: string; web?: Record<string, () => Response>; mailDown?: boolean }) {
  const asked = { searches: 0, read: [] as number[], addresses: [] as string[] };
  const logged: string[] = [];
  const notes: Array<[id: string, text: string]> = [];
  const mail: Mail = {
    search: () => Effect.suspend(() => (asked.searches++, mailDown ? Effect.fail(new MailFailed({ message: "the mail service does not answer", unanswered: true })) : Effect.succeed(found))),
    words: (id) => Effect.sync(() => (asked.read.push(id), words)),
    image: () => Effect.die("no image is asked for"),
    attachment: () => Effect.die("no attachment is asked for"),
  };
  const get = (async (url: URL) => {
    asked.addresses.push(url.href);
    const answer = web[url.href];
    // As fetch does, the error quotes the address.
    if (!answer) throw new TypeError(`fetch failed: ${url.href}`);
    return answer();
  }) as typeof fetch;
  const layer = Layer.mergeAll(
    macLayer(dataDir, exportBrowser(dataDir, { app: "/made-up/Chrome Beta.app" }), async () => 4242, [{ folder: downloads, takes: () => true }]),
    archiveCommandsLayer(dataDir),
    Layer.succeed(Notifier, { note: (id: string, text: string) => Effect.sync(() => void notes.push([id, text])) }),
  );
  const log = (line: string) => void logged.push(line);
  const look = (now = NOW) => Effect.runPromise(fetchEmailedPackage({ dataDir, now, dryRun: false, log, mail, downloads, place, get }).pipe(Effect.provide(layer)));
  const collect = () => Effect.runPromise(exportRound({ dataDir, now: NOW, side, log }).pipe(Effect.provide(layer)));
  return { asked, logged, notes, look, collect };
}

const redirect = (to: string) => () => new Response(null, { status: 302, headers: { location: to } });
const downloaded = async () => parseEvents(await readFile(join(roundFolder(dataDir), SHARED.events), "utf8")).events.filter((event) => event.kind === "downloaded");
/** Everything kept or said of the fetch, where the link must never be. */
const kept = async (run: ReturnType<typeof mac>) =>
  [...run.logged, ...run.notes.flat(), JSON.stringify(await readState(dataDir, MAC_STATE)), await readFile(join(roundFolder(dataDir), SHARED.events), "utf8")].join("\n");

it("imports the package from the email that answers the request, and refuses a late, a second and a foreign one, with nobody opening a link", async () => {
  await promisify(execFile)(process.execPath, ["--no-warnings", ARCHIVE_COMMAND, "enable", "discord-package", "--data", dataDir]);
  const zip = await madeUpPackage();
  const run = mac({
    found: [
      message(503, "2027-01-05T06:40:00+11:00"),
      ANSWER,
      message(502, "2027-01-05T06:20:00+11:00", '"noreply@discord.com" <noreply@discord.com.example>'),
      message(500, "2027-01-05T06:09:00+11:00"),
    ],
    web: { [LINK]: redirect(PACKAGE), [PACKAGE]: () => new Response(zip) },
  });

  await run.look();
  expect(run.asked.read).toEqual([501]);
  expect(run.asked.addresses).toEqual([LINK, PACKAGE]);
  expect(run.notes.map(([id, text]) => [id, /was refused: ([^.]*)\./.exec(text)?.[1]])).toEqual([
    ["mac-exports-event-requested-1-email-500-refused", "it was sent before the request"],
    ["mac-exports-event-requested-1-email-502-refused", "it was not sent from Discord's own address"],
    ["mac-exports-event-requested-1-email-503-refused", "it is a second message for the same request"],
  ]);

  const { imported } = await run.collect();
  expect(imported).toEqual([expect.objectContaining({ platform: "discord", folder: "platform-exports/discord/2027-01-05", ok: true, detail: expect.stringMatching(/^Messages: [1-9]\d* new/) })]);
  expect(await readFile(join(dataDir, "platform-exports", "discord", "2027-01-05", "package.zip"))).toEqual(zip);
  expect(await readdir(downloads)).toEqual([]);
  expect(await kept(run)).not.toMatch(/https:|made-up-secret/);

  // Its request answered, the mail is left alone.
  await run.look(NOW + DAY);
  expect(run.asked.searches).toBe(1);
}, 120_000);

it.each<{ what: string; words?: string; web?: Record<string, () => Response>; asked: string[]; why: RegExp }>([
  { what: "a link to another host", words: wordsWith("https://discord.com.example/package.zip"), asked: [], why: /leads outside Discord's own hosts.*Nobody should open/ },
  { what: "a link to what people upload to Discord", words: wordsWith("https://cdn.discordapp.com/attachments/1/2/package.zip"), asked: [], why: /leads outside.*Nobody should open/ },
  { what: "a link that is not https", words: wordsWith(LINK.replace("https", "http")), asked: [], why: /is not https.*Nobody should open/ },
  { what: "a redirect to another's folder where Discord keeps packages", web: { [LINK]: redirect(PACKAGE.replace("discord-harvest-prd", "made-up-bucket")) }, asked: [LINK], why: /leads outside.*Nobody should open/ },
  { what: "a masked link, though a help page's follows", words: wordsWith("[sign-in or reset link masked]"), asked: [], why: /masks its link.*the captain opens it in the made-up export browser/ },
  { what: "a page that asks for a sign-in", web: { [LINK]: redirect("https://discord.com/login"), "https://discord.com/login": () => new Response("<html>") }, asked: [LINK, "https://discord.com/login"], why: /may ask for a sign-in.*the captain opens it/ },
  { what: "a link run out", web: { [LINK]: redirect(PACKAGE), [PACKAGE]: () => new Response("", { status: 400 }) }, asked: [LINK, PACKAGE], why: /no longer gives the package.*the captain opens it/ },
])("refuses $what, notes it once and follows it no further", async ({ words, web, asked, why }) => {
  const run = mac({ words, web });
  await run.look();
  await run.look(NOW + DAY);
  expect(run.asked.addresses).toEqual(asked);
  expect(run.notes.map(([, text]) => text)).toEqual([expect.stringMatching(why)]);
  expect(await downloaded()).toEqual([]);
  expect(await kept(run)).not.toMatch(/https?:|made-up-secret/);
});

it("keeps nothing of a zip that is not a Discord package", async () => {
  await writeZip(join(root, "other.zip"), [{ name: "notes.txt", data: "made up" }]);
  const other = Buffer.from(await readFile(join(root, "other.zip")));
  const run = mac({ web: { [LINK]: redirect(PACKAGE), [PACKAGE]: () => new Response(other) } });
  await run.look();
  expect(run.notes.map(([, text]) => text)).toEqual([expect.stringMatching(/is not a Discord package/)]);
  expect(await readdir(downloads)).toEqual([]);
  expect(await downloaded()).toEqual([]);
});

it("tries a link that cannot be reached again, asks for it to be opened by hand once it has failed a day, and takes it when it works", async () => {
  const zip = await madeUpPackage();
  const web: Record<string, () => Response> = {};
  const run = mac({ web });
  await run.look();
  await run.look(NOW + DAY / 2);
  expect(run.notes).toEqual([]);
  await run.look(NOW + DAY);
  await run.look(NOW + DAY + 1);
  expect(run.notes.map(([, text]) => text)).toEqual([expect.stringMatching(/goes on trying.*the captain opens it in the made-up export browser/)]);
  expect(await kept(run)).not.toMatch(/https:|made-up-secret/);
  Object.assign(web, { [LINK]: redirect(PACKAGE), [PACKAGE]: () => new Response(zip) });
  await run.look(NOW + DAY + 2);
  expect(await downloaded()).toEqual([expect.objectContaining({ files: [expect.objectContaining({ name: "package.zip", bytes: zip.length })] })]);
});

it("counts a mail service's failures from the latest time it worked", async () => {
  await mac({ mailDown: true }).look();
  await mac({ found: [] }).look(NOW + DAY / 2);
  const later = mac({ mailDown: true });
  await later.look(NOW + DAY);
  expect(later.notes).toEqual([]);
});
