// What answers at the archive's address while it is locked (docs/locked-volume.md): one small page under /life-archive/
// that says so and takes the passphrase, and for everything else, a job's call or an agent's, 503 with one sentence.
// when-open.ts serves it on the server's own port, on this Mac's loopback, behind the server's Host guard
// (allowedHosts.ts) narrowed to the archive's tailnet name: any other name the server admits may be a proxy's that
// anyone reaches, and this page takes the passphrase.
//
// Its form is a plain one, so a password manager on a phone knows it: a user name it files the passphrase under, one
// password field said to be new when it sets the passphrase and current when it unlocks, and the browser's own submit.

import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Effect, Semaphore } from "effect";
import { guardHosts } from "../allowedHosts.ts";
import { archivePage, REPO, tailnetOrigin } from "../dataHome.ts";
import { fromOwnPage, readBody, sendJson } from "../jsonApi.ts";
import { ArchiveLocked, type ArchiveVolume, isOpen } from "./volume.ts";
import { waitingLine } from "./words.ts";
import { LEAST_CHARACTERS, type NotUnlocked, type PageState, setPassphrase, stateForPage, unlock } from "./work.ts";

/** Where the page is, as the viewer's base (viewer/wire.ts), and where its two forms post. */
const BASE = "/life-archive/";
const UNLOCK = `${BASE}unlock`;
const SET = `${BASE}set-passphrase`;

/** On every answer from here, so the page knows the archive has taken over when it is gone. */
const LOCKED_HEADER = "x-archive-locked";

/** The longest form taken. */
const MOST_BYTES = 8 * 1024;

const text = (value: string): string => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** What the page is drawn from: the volume's state, or that it was just opened. */
export interface Shown {
  readonly state: PageState | { readonly is: "opened" };
  /** Why the last try failed, said at its field. */
  readonly wrong?: string;
  /** The passphrase was set a moment ago, by this page. */
  readonly justSet?: boolean;
}

function form({ action, label, button, autocomplete, wrong }: { action: string; label: string; button: string; autocomplete: string; wrong?: string }): string {
  const least = autocomplete === "new-password" ? ` minlength="${LEAST_CHARACTERS}" passwordrules="minlength: ${LEAST_CHARACTERS};"` : "";
  return `<form method="post" action="${action}">
<input class="name" type="text" name="username" autocomplete="username" value="Life archive" readonly tabindex="-1" aria-hidden="true">
<label for="passphrase">${label}</label>
<input id="passphrase" type="password" name="password" autocomplete="${autocomplete}"${least} required autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go"${wrong ? ' aria-invalid="true" aria-describedby="wrong"' : ""}>
${wrong ? `<p class="wrong" id="wrong" role="alert">${text(wrong)}</p>\n` : ""}<button type="submit">${button}</button>
</form>`;
}

/** The page's title and what is under it. */
function content({ state, wrong, justSet }: Shown): { title: string; body: string } {
  switch (state.is) {
    case "opened":
    case "open":
      return { title: "The archive is unlocked", body: `<p>It opens here in a moment.</p>\n<span class="ring" role="status" aria-label="Opening"></span>` };
    case "no-passphrase":
      return {
        title: "The archive has no passphrase yet",
        body: `<p>Save it in a password manager the archive's Mac cannot open. Without it, nobody can open the archive.</p>\n${form({ action: SET, label: "New passphrase", button: "Set passphrase", autocomplete: "new-password", wrong })}`,
      };
    case "no-archive":
      return { title: "The archive's disk is ready", body: `<p>Nothing is left to do here. The archive opens at this address once its data is moved in.</p>` };
    case "locked":
    case "unmounted":
    case "unproven": {
      const first = justSet || state.is === "unproven";
      return {
        // Unmounted, its key is still held: it takes the passphrase all the same, and is not said to be locked.
        title: first ? "The passphrase is set" : state.is === "unmounted" ? "The archive is not open" : "The archive is locked",
        body: `<p>${first ? "Unlock the archive with it now." : text(waitingLine())}</p>\n${form({ action: UNLOCK, label: "Passphrase", button: "Unlock", autocomplete: "current-password", wrong })}`,
      };
    }
    case "elsewhere":
      // Mounted under another name, the archive's own does not come back by itself once the other is gone.
      return { title: "Another disk is in the archive's place", body: wrong ? `<p class="wrong" role="alert">${text(wrong)}</p>` : `<p>Eject the other disk named like the archive's, then restart the Mac. Nothing is lost.</p>` };
    case "missing":
      return { title: "The archive's disk is not here", body: `<p>Connect it, or restart the Mac, then reload this page. Nothing was written elsewhere.</p>` };
  }
}

const here = dirname(fileURLToPath(import.meta.url));
const SHEETS = [join(REPO, "viewer", "skin", "console.tokens.css"), join(here, "lockPage.css")];

/** The device's look, on the attribute the skin's tokens are chosen by, before anything is drawn. */
const LOOK = `const dark = matchMedia("(prefers-color-scheme: dark)");
const look = () => (document.documentElement.dataset.theme = dark.matches ? "dark" : "light");
look();
dark.addEventListener("change", look);`;

/** A press that takes longer than an instant shows its button at work, and a page that opened the archive goes to it once it answers. */
const WORK = `addEventListener("submit", (event) => {
  const button = event.target.querySelector("button");
  if (button.ariaBusy === "true") return event.preventDefault();
  setTimeout(() => (button.ariaBusy = "true"), 100);
});
addEventListener("pageshow", (event) => event.persisted && location.reload());
if (document.querySelector(".ring")) {
  history.replaceState(null, "", "${BASE}");
  const look = async () => {
    const answer = await fetch("${BASE}", { cache: "no-store" }).catch(() => null);
    if (answer?.ok && !answer.headers.has("${LOCKED_HEADER}")) location.replace("${BASE}");
    else setTimeout(look, 1000);
  };
  setTimeout(look, 1000);
}`;

/** The page, whole: it loads nothing, as nothing else is served. `nonce` is what lets its own style and scripts run. */
export function lockPage(shown: Shown, nonce: string): string {
  const { title, body } = content(shown);
  return `<!doctype html>
<html lang="en" data-skin="console" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)">
<title>${title}</title>
<script nonce="${nonce}">${LOOK}</script>
<style nonce="${nonce}">${SHEETS.map((sheet) => readFileSync(sheet, "utf8")).join("\n")}</style>
</head>
<body>
<main>
<svg class="mark" width="32" height="32" viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M6 0h8a6 6 0 0 1 6 6v8a6 6 0 0 1-6 6h-8a6 6 0 0 1-6-6v-8a6 6 0 0 1 6-6zM8 6a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2z"/></svg>
<h1>${title}</h1>
${body}
</main>
<script nonce="${nonce}">${WORK}</script>
</body>
</html>
`;
}

function sendPage(res: ServerResponse, status: number, shown: Shown): void {
  const nonce = randomBytes(16).toString("base64");
  res
    .writeHead(status, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
      // Not no-referrer: a form's Origin is then "null", and fromOwnPage refuses it.
      "referrer-policy": "same-origin",
      "x-content-type-options": "nosniff",
    })
    .end(lockPage(shown, nonce));
}

/** What the page does to the volume: work.ts's, or a test's. */
export interface VolumeWork {
  readonly state: Effect.Effect<PageState>;
  /** Whether it is open, with no archive on it yet, when this is still served. */
  readonly isOpen: () => boolean;
  readonly setPassphrase: (passphrase: string) => Effect.Effect<void, NotUnlocked>;
  readonly unlock: (passphrase: string) => Effect.Effect<void, NotUnlocked>;
}

/** The work on `volume`, `folder` the archive's on it. */
export const liveWork = (volume: ArchiveVolume, folder: string): VolumeWork => ({
  state: stateForPage(volume, folder),
  isOpen: () => isOpen(volume),
  setPassphrase: (passphrase) => setPassphrase(volume, passphrase),
  unlock: (passphrase) => unlock(volume, passphrase),
});

/** The passphrase a form posted, in one form of each letter whatever keyboard typed it; null when there is none, or it holds what no line of diskutil's input can. */
function posted(body: Buffer): string | null {
  const passphrase = new URLSearchParams(body.toString("utf8")).get("password")?.normalize("NFC");
  return passphrase && !/\p{Cc}/u.test(passphrase) ? passphrase : null;
}

/**
 * Serves the page on `port` for the scope; `opened` runs once an unlock's answer has been sent. One try at a time, a
 * first passphrase or an unlock: a second waits for the first, so neither meets the other halfway, and a guess costs its
 * sender diskutil's whole time.
 */
export const serveLockPage = ({ port, work, opened, log }: { port: number; work: VolumeWork; opened: Effect.Effect<void>; log: (line: string) => void }) =>
  Effect.gen(function* () {
    const oneTry = yield* Semaphore.make(1);
    const locked = new ArchiveLocked(archivePage()).message;
    const empty = "The archive's disk is unlocked and its data is not there yet, so nothing was read or written.";
    let justSet = false;

    const attempt = (req: IncomingMessage, res: ServerResponse, set: boolean) =>
      Effect.gen(function* () {
        yield* fromOwnPage(req);
        const passphrase = posted(yield* readBody(req, MOST_BYTES));
        const done = yield* oneTry.withPermit((set ? work.setPassphrase : work.unlock)(passphrase ?? "")).pipe(Effect.as(null), Effect.catchTag("NotUnlocked", (refused) => Effect.succeed(refused)));
        if (done) {
          log(`${set ? "the passphrase was not set" : "not unlocked"}: ${done.message}${done.detail ? ` (${done.detail})` : ""}`);
          return sendPage(res, 422, { state: yield* work.state, wrong: done.message });
        }
        log(set ? "the passphrase was set" : "unlocked from the page");
        if (set) {
          justSet = true;
          return void res.writeHead(303, { location: BASE }).end();
        }
        // With no archive there yet, this goes on being what answers.
        if ((yield* work.state).is === "no-archive") {
          res.writeHead(303, { location: BASE }).end();
          return yield* opened;
        }
        yield* Effect.callback<void>((resume) => {
          res.once("close", () => resume(Effect.void));
          sendPage(res, 200, { state: { is: "opened" } });
        });
        yield* opened;
      });

    const answer = (req: IncomingMessage, res: ServerResponse) =>
      Effect.gen(function* () {
        res.setHeader(LOCKED_HEADER, "1");
        res.setHeader("connection", "close");
        const path = new URL(req.url ?? "/", "http://archive").pathname;
        if (req.method === "POST" && (path === UNLOCK || path === SET)) return yield* attempt(req, res, path === SET);
        // A page of the archive's opened at any address of its own, one kept on a phone's home screen among them.
        if (req.method === "GET" && (path === BASE.slice(0, -1) || path.startsWith(BASE)) && req.headers.accept?.includes("text/html")) {
          const state = yield* work.state;
          return sendPage(res, 200, { state, justSet });
        }
        // Both shapes of an answer: a route's {error}, and the agents' door's, whose clients read JSON-RPC's.
        res.setHeader("retry-after", "60");
        const message = work.isOpen() ? empty : locked;
        sendJson(res, 503, path === `${BASE}mcp` ? { jsonrpc: "2.0", id: null, error: { code: -32000, message } } : { error: message });
      }).pipe(
        Effect.catchTags({
          ForbiddenError: (error) => Effect.sync(() => sendJson(res, 403, { error: error.message })),
          InvalidInputError: (error) => Effect.sync(() => sendJson(res, 400, { error: error.message })),
        }),
      );

    const run = Effect.runForkWith(yield* Effect.context<never>());
    const server = createServer((req, res) => void run(answer(req, res)));
    const tailnet = tailnetOrigin();
    guardHosts(server, tailnet === null ? [] : [new URL(tailnet).hostname]);
    yield* Effect.acquireRelease(
      Effect.callback<void>((resume) => {
        server.once("error", (error) => resume(Effect.die(error)));
        server.listen(port, "127.0.0.1", () => resume(Effect.void));
      }),
      // The answer that says it is unlocked has gone before the scope ends; any other is let finish, then cut.
      () =>
        Effect.callback<void>((resume) => {
          server.close(() => resume(Effect.void));
          server.closeIdleConnections();
        }).pipe(Effect.timeoutOrElse({ duration: 5000, orElse: () => Effect.sync(() => server.closeAllConnections()) })),
    );
  });
