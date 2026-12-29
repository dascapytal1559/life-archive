// The terminal's side of the connectors' setups (polar's login, garmin's setup): a question asked, its answer seen or
// unseen (a secret), and a page opened in the captain's browser with macOS's `open`.

import { execFile } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { Effect } from "effect";

/** Asks a question at the terminal; `secret` keeps the answer unseen. */
export const askAtTerminal = (question: string, { secret = false }: { secret?: boolean } = {}): Effect.Effect<string> =>
  Effect.promise(() => (secret ? askUnseen(question) : ask(question)));

/** Opens a page in the browser. */
export const openInBrowser = (url: string): Effect.Effect<void> => Effect.sync(() => void execFile("/usr/bin/open", [url], () => {}));

async function ask(question: string): Promise<string> {
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await lines.question(question);
  } finally {
    lines.close();
  }
}

/** Asks with the answer unseen: the terminal in raw mode, nothing echoed. */
function askUnseen(question: string): Promise<string> {
  const input = process.stdin;
  if (!input.isTTY) return ask(question);
  process.stdout.write(question);
  return new Promise((resolve, reject) => {
    let typed = "";
    input.setRawMode(true);
    input.resume();
    input.setEncoding("utf8");
    const done = (error?: Error) => {
      input.setRawMode(false);
      input.pause();
      input.off("data", take);
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(typed);
    };
    const take = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") return done();
        if (char === "\u0003") return done(new Error("stopped"));
        if (char === "\u007f" || char === "\b") typed = typed.slice(0, -1);
        else typed += char;
      }
    };
    input.on("data", take);
  });
}
