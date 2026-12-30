// The owner's mail as the archive's parts ask for it (mailAxi.ts), through a made-up `mail-axi` on the PATH that answers
// as the real one does: nothing is asked without a key this checkout names, what the command refuses is passed on in its
// own words, a service that does not answer is told from one that refuses, and a server on testing data asks nothing.

import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NO_ENV_FILE, TESTING_MARK } from "./dataHome.ts";
import { MAIL_KEY, mailAxi } from "./mailAxi.ts";

/** Hands over a picture as message 7's image 1, whose name needs quoting; has no other; and does not answer for message 8. */
const SCRIPT = `
const { writeFileSync } = require("node:fs");
const [verb, message, image, , to] = process.argv.slice(2);
const end = (lines, code) => { console.log(lines.join("\\n")); process.exitCode = code; };
if (process.env.MAIL_AXI_KEY_FILE !== "/made-up/key") end(["error: the key was not handed on", "code: KEY_FILE"], 1);
else if (message === "8") end(['error: "the mail service does not answer at http://127.0.0.1:1"', "code: UNAVAILABLE"], 1);
else if (verb === "read") end([JSON.stringify(message === "7" ? { messages: [{ id: 7, text: "The pan is here: https://shop.example/pan\\n" }] } : { messages: [], missing: [9] })], 0);
else if (image !== "1") end(['error: "message 7 has no image 9: it has 1"', "code: NOT_FOUND"], 1);
else { writeFileSync(to, "made-up picture"); end(["saved: " + to, 'name: "pan: the \\\\"big\\\\" one.png"', "type: image/png", "bytes: 15"], 0); }
`;

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "life-archive-mail-axi-"));
  await writeFile(join(folder, "mail-axi.cjs"), SCRIPT);
  // Through sh, as a shebang naming Node's own path cannot run where that path holds a space.
  await writeFile(join(folder, "mail-axi"), `#!/bin/sh\nexec "${process.execPath}" "${join(folder, "mail-axi.cjs")}" "$@"\n`, { mode: 0o755 });
  vi.stubEnv(NO_ENV_FILE, "1");
  vi.stubEnv("PATH", [folder, process.env.PATH].join(delimiter));
  vi.stubEnv("TMPDIR", folder);
  vi.stubEnv(MAIL_KEY, "/made-up/key");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(folder, { recursive: true, force: true });
});

const image = (message: number, number: number) =>
  Effect.runPromise(mailAxi().image(message, number).pipe(Effect.match({ onFailure: ({ message, unanswered }) => ({ message, unanswered }), onSuccess: ({ name, content }) => ({ name, content: Buffer.from(content).toString() }) })));

it("hands over a file whole, under its own name, leaving nothing behind", async () => {
  expect(await image(7, 1)).toEqual({ name: 'pan: the "big" one.png', content: "made-up picture" });
  expect((await readdir(folder)).sort()).toEqual(["mail-axi", "mail-axi.cjs"]);
});

it("hands over a message's words with their links, and says so of a message that is not there", async () => {
  const words = (message: number) => Effect.runPromise(mailAxi().words(message).pipe(Effect.match({ onFailure: ({ message }) => ({ failed: message }), onSuccess: (text) => text })));
  expect(await words(7)).toBe("The pan is here: https://shop.example/pan\n");
  expect(await words(9)).toEqual({ failed: "mail-axi read gave no words of message 9" });
});

it("passes on why not in the command's own words, and whether asking again may do", async () => {
  expect(await image(7, 9)).toEqual({ message: "message 7 has no image 9: it has 1", unanswered: false });
  expect(await image(8, 1)).toEqual({ message: "the mail service does not answer at http://127.0.0.1:1", unanswered: true });
});

it("asks nothing with no key named, so a trial or a worktree never reads the owner's mail", async () => {
  vi.stubEnv(MAIL_KEY, "");
  expect(await image(7, 1)).toEqual({ message: "no key to the mail is named here: MAIL_AXI_KEY_FILE in .env.local names the file it is in", unanswered: false });
});

// The guard the commit that moved mail out of the archive promised: a key in the checkout's .env.local must not reach real
// mail from a trial on testing data, whose folder would then hold it unchecked by the demo's check.
it("asks nothing from a server on testing data, though a key is named", async () => {
  const data = join(folder, "data");
  await mkdir(data);
  await writeFile(join(data, TESTING_MARK), "{}\n");
  vi.stubEnv("LIFE_ARCHIVE_DATA", data);
  expect(await image(7, 1)).toEqual({ message: "this server is on testing data, so it asks nothing of the owner's mail", unanswered: false });
});
