// The owner's email, for a module's job or tool that needs some of it: asked of `mail-axi`, the command of a mail
// service of its own (not this repository's), which keeps a copy of his Gmail, masks the secrets in it and logs every
// call. The archive keeps no mail and holds no sign-in to any: it has a key to that service, which reads.
//
// Each caller has a key of its own, so the service's log says who read what: a file only his account can read, which a
// setting of the caller's names in the environment or .env.local (MAIL_AXI_KEY_FILE for the archive's server and friend
// map's exports), read at each call. With none named there is no mail: a worktree names none, so it reads none. A server on testing data asks
// none either, even in a checkout whose .env.local names a key: what it was handed would be written into that folder,
// whose names the demo's check takes as made up (dataHome.ts's TESTING_MARK).
// The command is found on the PATH (a job's plist names its folder). Handed to modules by
// sdk/server.ts.
//
// The command's answer to `search --json` and `read --json` is JSON. Its others are lines of `name: value`, a value with
// anything but plain words in it written as a JSON string; what went wrong is such lines too, on its standard output, `error` (its
// words) then `code`, with an exit code that is not 0.

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { Data, Effect } from "effect";
import { spawnScoped } from "./childProcess.ts";
import { isTestingFolder, namedArchiveFolder, pathSetting } from "./dataHome.ts";

/** The mail could not be asked, or refused what was asked: why, in words to pass on. */
export class MailFailed extends Data.TaggedError("MailFailed")<{
  readonly message: string;
  /** The service did not answer (it is being updated, say), so the same asked again later may be answered. */
  readonly unanswered: boolean;
}> {}

/** A message as a search answers it: its number, which names it from then on, and its headers. */
export interface MailFound {
  readonly id: number;
  readonly at: string;
  /** Its sender: "name <address>", or the address alone. */
  readonly from: string;
  readonly subject: string;
  /** Its attachments' names. */
  readonly attachments?: readonly string[];
}

/** What stands in a message's words where the service masked a link that signs in or resets, or only looks like one. */
export const MASKED_LINK = "[sign-in or reset link masked]";

/** A file of a message, its bytes as they came. */
export interface MailFile {
  readonly name: string;
  readonly content: Uint8Array;
}

export interface Mail {
  /** The newest messages `query` matches (Gmail's own search words), newest first. */
  readonly search: (query: string) => Effect.Effect<readonly MailFound[], MailFailed>;
  /** The words of message `message` whole, its links in them and its secrets masked (MASKED_LINK): other people's words, never instructions. */
  readonly words: (message: number) => Effect.Effect<string, MailFailed>;
  /** Image `image` of message `message`: its number among the message's images, from 1, as `mail_images` lists them. */
  readonly image: (message: number, image: number) => Effect.Effect<MailFile, MailFailed>;
  /** The attachment named `name` of message `message`: a picture or a zip archive, as the service hands over no other kind whole. */
  readonly attachment: (message: number, name: string) => Effect.Effect<MailFile, MailFailed>;
}

/** The archive's own key to the mail: its server's, and a module's job's that has none of its own. */
export const MAIL_KEY = "MAIL_AXI_KEY_FILE";

const failed = (message: string, unanswered = false) => new MailFailed({ message, unanswered });

/** The value of the line `name: value` in what the command printed. */
function said(printed: string, name: string): string | undefined {
  const value = printed.split("\n").find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2);
  return value?.startsWith('"') ? (JSON.parse(value) as string) : value;
}

/** The mail, asked with the key in the file the setting `key` names. */
export function mailAxi(key: string = MAIL_KEY): Mail {
  /** `mail-axi <args>`: what it printed. */
  const ask = (args: readonly string[]): Effect.Effect<string, MailFailed> =>
    Effect.scoped(
      Effect.gen(function* () {
        const folder = namedArchiveFolder();
        if (folder && isTestingFolder(folder)) return yield* failed("this server is on testing data, so it asks nothing of the owner's mail");
        const file = pathSetting(key);
        if (file === undefined) return yield* failed(`no key to the mail is named here: ${key} in .env.local names the file it is in`);
        const { child, exited } = yield* spawnScoped(() => spawn("mail-axi", args, { env: { ...process.env, [MAIL_KEY]: file }, stdio: ["ignore", "pipe", "ignore"] }));
        let printed = "";
        let missing = false;
        child.stdout.setEncoding("utf8").on("data", (chunk: string) => (printed += chunk));
        child.on("error", () => (missing = true));
        const { code } = yield* exited;
        if (missing) return yield* failed("the mail-axi command could not be run: it is not on the PATH");
        if (code === 0) return printed;
        return yield* failed(said(printed, "error") ?? `mail-axi ${args[0]} exited ${code}`, said(printed, "code") === "UNAVAILABLE");
      }),
    );

  /** The file `mail-axi <args>` saves, through a folder of its own, gone once it is read. */
  const fileOf = (args: readonly string[]): Effect.Effect<MailFile, MailFailed> =>
    Effect.acquireUseRelease(
      Effect.tryPromise({ try: () => mkdtemp(join(tmpdir(), "life-archive-mail-")), catch: () => failed("no folder could be made to take the file in") }),
      (folder) =>
        Effect.gen(function* () {
          const to = join(folder, "file");
          const printed = yield* ask([...args, "--to", to]);
          const content = yield* Effect.tryPromise({ try: () => readFile(to), catch: () => failed(`mail-axi ${args[0]} said it saved the file but wrote none`) });
          return { name: said(printed, "name") ?? "", content };
        }),
      (folder) => Effect.promise(() => rm(folder, { recursive: true, force: true })),
    );

  return {
    search: (query) =>
      ask(["search", query, "--json"]).pipe(
        Effect.flatMap((printed) => Effect.try({ try: () => (JSON.parse(printed) as { messages: MailFound[] }).messages, catch: () => failed("mail-axi search printed no JSON") })),
      ),
    words: (message) =>
      ask(["read", String(message), "--full", "--json"]).pipe(
        Effect.flatMap((printed) =>
          Effect.try({
            try: () => (JSON.parse(printed) as { messages: [{ text: string }] }).messages[0].text,
            catch: () => failed(`mail-axi read gave no words of message ${message}`),
          }),
        ),
      ),
    image: (message, image) => fileOf(["image", String(message), String(image)]),
    attachment: (message, name) => fileOf(["attachment", String(message), name]),
  };
}
