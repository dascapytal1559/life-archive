// The visits' yt-dlp (ytdlp.ts) is installed only with the SHA-256 it was pinned with (installChecked): the command is
// run here by /bin/sh over a stand-in program served from a file: URL, with its hash taken by node:crypto. An
// Instagram post's own pictures, downloaded by it (downloadPictures), against a made-up host whose yt-dlp writes
// made-up files: never a real host, never Instagram. A single picture, a carousel in its order, and a download that
// fails or brings what is not a picture, each leaving no folder behind.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Effect } from "effect";
import { afterAll, describe, expect, it } from "vitest";
import { madeUpJpeg } from "../../fixtures/madeUpSites.ts";
import { madeUpYtDlpHost, words, YT_DLP_RUN } from "../../testing/madeUpHost.ts";
import { downloadPictures, installChecked, originalsIn } from "./ytdlp.ts";

const scratch = mkdtempSync(join(tmpdir(), "life-archive-install-checked-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const program = join(scratch, "stand-in-yt-dlp");
writeFileSync(program, "#!/bin/sh\necho stand-in\n");
const url = pathToFileURL(program).href;
const published = createHash("sha256").update(readFileSync(program)).digest("hex");
const run = (command: string) => execFileSync("/bin/sh", ["-c", command], { stdio: "pipe" });

describe("installing a pinned program on the visits' host", () => {
  it("installs the program whose checksum is the pinned one, and keeps it", () => {
    const bin = join(scratch, "good", "bin", "yt-dlp");
    run(installChecked(bin, url, published));
    expect(readFileSync(bin, "utf8")).toBe("#!/bin/sh\necho stand-in\n");
    expect(execFileSync(bin, { encoding: "utf8" })).toBe("stand-in\n");
    run(installChecked(bin, "file:///nowhere/at/all", published));
    expect(existsSync(bin)).toBe(true);
  });

  it("refuses a download whose checksum differs, and leaves nothing behind", () => {
    const bin = join(scratch, "bad", "bin", "yt-dlp");
    expect(() => run(installChecked(bin, url, "0".repeat(64)))).toThrow(/not the checksum it was pinned with/);
    expect(existsSync(bin)).toBe(false);
    expect(existsSync(`${bin}.part`)).toBe(false);
  });

  it("checks with sha256sum where the host has no shasum, as Arch's usual PATH has none", () => {
    // A PATH of the tools the command runs, sha256sum among them and no shasum, wherever this machine has them.
    const tools = join(scratch, "no-shasum");
    mkdirSync(tools);
    const sha256sum = join(tools, "sha256sum");
    // A stand-in sha256sum where the machine has none (macOS): -c --status over the lines it is given, by node:crypto.
    writeFileSync(sha256sum, `#!/bin/sh\nwhile read -r sum file; do [ "$(${JSON.stringify(process.execPath)} -e 'process.stdout.write(require("node:crypto").createHash("sha256").update(require("node:fs").readFileSync(process.argv[1])).digest("hex"))' "$file")" = "$sum" ] || exit 1; done\n`, { mode: 0o755 });
    for (const tool of ["dirname", "mkdir", "curl", "rm", "chmod", "mv"]) symlinkSync(execFileSync("/bin/sh", ["-c", `command -v ${tool}`], { encoding: "utf8" }).trim(), join(tools, tool));
    const checked = (command: string) => execFileSync("/bin/sh", ["-c", command], { stdio: "pipe", env: { PATH: tools } });
    const bin = join(scratch, "arch", "bin", "yt-dlp");
    checked(installChecked(bin, url, published));
    expect(readFileSync(bin, "utf8")).toBe("#!/bin/sh\necho stand-in\n");
    rmSync(bin);
    expect(() => checked(installChecked(bin, url, "0".repeat(64)))).toThrow(/not the checksum it was pinned with/);
    expect(existsSync(bin)).toBe(false);
  });

  it("replaces an installed program that is not the pinned one", () => {
    const bin = join(scratch, "stale", "bin", "yt-dlp");
    run(installChecked(bin, url, published));
    writeFileSync(bin, "#!/bin/sh\necho tampered\n");
    run(installChecked(bin, url, published));
    expect(readFileSync(bin, "utf8")).toBe("#!/bin/sh\necho stand-in\n");
  });
});

const LINK = "https://www.instagram.com/p/MADEUP001/";

/** A made-up WebP's first bytes. */
const madeUpWebp = () => new Uint8Array([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBPVP8 "), 7, 7, 7, 7]);

/** A made-up host whose yt-dlp writes `writes` (each file's name and bytes) into the folder it runs in, or fails saying `fails`. */
const ytDlpHost = (writes: Readonly<Record<string, Uint8Array>>, fails?: string, unwritten = false) => madeUpYtDlpHost(() => (fails ? { fails } : { writes }), { unwritten });

const pictures = (host: ReturnType<typeof ytDlpHost>) => {
  const folder = mkdtempSync(join(scratch, "brought-"));
  return { folder, result: Effect.runPromise(Effect.result(downloadPictures(host.host, LINK, folder))) };
};

describe("an Instagram post's own pictures, downloaded on the visits' host", () => {
  it("keeps a single picture's own file, asked of the pinned yt-dlp signed in to nothing, and leaves no folder behind", async () => {
    const host = ytDlpHost({ "original-1-of-1.jpg": madeUpJpeg() });
    const { folder, result } = pictures(host);
    expect(await result).toMatchObject({ _tag: "Success", success: [{ path: join(folder, "original-1-of-1.jpg"), mime: "image/jpeg" }] });
    expect(readFileSync(join(folder, "original-1-of-1.jpg"))).toEqual(Buffer.from(madeUpJpeg()));
    const asked = words(host.ran.find((command) => command.includes(`&& ${YT_DLP_RUN} `))!);
    expect(asked).toEqual(expect.arrayContaining(["--skip-download", "--ignore-no-formats-error", "--write-thumbnail", "--no-write-playlist-metafiles", "original-%(playlist_index|1)s-of-%(playlist_count|1)s.%(ext)s", LINK]));
    expect(asked.filter((word) => /cookie|username|password|netrc|login/i.test(word))).toEqual([]);
    expect(host.ran[0]).toContain("if command -v shasum >/dev/null 2>&1; then shasum -a 256 -c -s; else sha256sum -c --status; fi");
    expect(host.work.size).toBe(0);
  });

  it("keeps a carousel's pictures in the post's order, each by its own type, and nothing else yt-dlp left", async () => {
    const host = ytDlpHost({ "original-10-of-10.jpg": madeUpJpeg(), ...Object.fromEntries([2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`original-0${n}-of-10.webp`, madeUpWebp()])), "original-01-of-10.jpg": madeUpJpeg(), "original-03-of-10.jpg.part": madeUpJpeg() });
    const { folder, result } = pictures(host);
    const got = await result;
    if (got._tag !== "Success") throw new Error(`no pictures: ${got.failure.message}`);
    const kept = got.success;
    expect(kept.map((one) => one.path)).toEqual(["01", "02", "03", "04", "05", "06", "07", "08", "09", "10"].map((n) => join(folder, `original-${n}-of-10.${n === "01" || n === "10" ? "jpg" : "webp"}`)));
    expect(kept[0]!.mime).toBe("image/jpeg");
    expect(kept[1]!.mime).toBe("image/webp");
    expect(originalsIn(["video.mp4", "original-2-of-2.png", "original-1-of-2.jpg", "original-x-of-2.jpg", "original-3.jpg"])).toEqual({ names: ["original-1-of-2.jpg", "original-2-of-2.png"], unwritten: [] });
    expect(host.work.size).toBe(0);
  });

  it("fails when yt-dlp wrote fewer of a carousel's pictures than the post has, a lost one only a warning to it", async () => {
    const host = ytDlpHost({ "original-1-of-5.jpg": madeUpJpeg(), "original-2-of-5.jpg": madeUpJpeg(), "original-4-of-5.jpg": madeUpJpeg(), "original-5-of-5.jpg": madeUpJpeg() });
    expect(await pictures(host).result).toMatchObject({ _tag: "Failure", failure: { message: "yt-dlp wrote 4 of the post's 5 pictures (not 3)" } });
    expect(host.work.size).toBe(0);
    expect(originalsIn(["original-1-of-3.jpg", "original-2-of-3.jpg"])).toEqual({ names: ["original-1-of-3.jpg", "original-2-of-3.jpg"], unwritten: [3] });
  });

  it("fails as yt-dlp failed, and leaves no folder behind", async () => {
    const host = ytDlpHost({}, "ERROR: [Instagram] MADEUP001: Requested content is not available, rate-limit reached or login required");
    expect(await pictures(host).result).toMatchObject({ _tag: "Failure", failure: { message: expect.stringMatching(/^on the made-up host, yt-dlp failed: .*login required$/) } });
    expect(host.work.size).toBe(0);
  });

  it("fails when yt-dlp wrote no picture, or one that is not a picture", async () => {
    expect(await pictures(ytDlpHost({})).result).toMatchObject({ _tag: "Failure", failure: { message: "yt-dlp found no picture in it" } });
    const page = ytDlpHost({ "original-1-of-1.jpg": new Uint8Array(Buffer.from("<!doctype html><title>Login</title>")) });
    expect(await pictures(page).result).toMatchObject({ _tag: "Failure", failure: { message: "yt-dlp's original-1-of-1.jpg is not a JPEG, PNG or WebP" } });
    expect(page.work.size).toBe(0);
  });

  it("fails, not dies, when a picture said to be brought out is not on this Mac", async () => {
    const host = ytDlpHost({ "original-1-of-1.jpg": madeUpJpeg() }, undefined, true);
    const { result } = pictures(host);
    expect(await result).toMatchObject({ _tag: "Failure", failure: { message: expect.stringMatching(/^yt-dlp's original-1-of-1\.jpg, brought out, could not be read: /) } });
    expect(host.work.size).toBe(0);
  });
});
