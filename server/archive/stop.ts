// A stop of the export browser's, at the archive's own address (docs/data.md's "A stop on your phone"): everything
// below STOP_PATH, /life-archive/stop/<token> and its state, begin and act, handed on to the process that holds the
// browser, at the socket it answers on while its stop waits (server/exportBrowser/ownerStop.ts). This server never
// learns a token, keeps nothing of what passes, and logs none of it: the holder alone says whether a link is its own.
//
// Every one of them answers the owner's phones alone (exportBrowser/ownersPhone.ts): the link is in a note, and whatever
// relays the notes reads it. Any other device is told so, whatever link it asks for. With no stop waiting, a link whose
// stop is over, or one that never was, a phone's answer is the same 404, a few plain words for whoever taps an old note.
// What acts on the tab is taken from the page itself alone (fromOwnPage).

import { request as ask, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import { Effect } from "effect";
import { STOP_PATH } from "../../viewer/stopWire.ts";
import { VIEWER_BASE } from "../../viewer/wire.ts";
import { ForbiddenError, InvalidInputError } from "../errors.ts";
import { fromPhone, ownersPhones, type OwnersPhones } from "../exportBrowser/ownersPhone.ts";
import { HOLD_MS, MOST_BODY, STOP_SOCKET } from "../exportBrowser/ownerStop.ts";
import { answering, fromOwnPage, readBody, type Route } from "../jsonApi.ts";
import { ARCHIVE_TITLE } from "../tabTitle.ts";

/** A token as a link carries one: 32 bytes in base64url. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
/** How long the holder is given to answer: past its longest wait for a change. */
const ANSWER_MS = HOLD_MS + 40_000;
/** The page's html, in viewer/. */
const PAGE = `${VIEWER_BASE}/stop.html`;

const words = (title: string, said: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>${ARCHIVE_TITLE}</title>
<style>body{font:15px/1.4 -apple-system,system-ui,sans-serif;max-width:26rem;margin:0 auto;padding:28vh 24px 0;background:light-dark(#fff,#000);color:light-dark(#0f0f0f,#f5f5f5)}h1{font-size:20px;font-weight:600;margin:0 0 8px}p{margin:0;color:light-dark(#525252,#a8a8a8)}</style>
<h1>${title}</h1><p>${said}</p></html>`;
const OVER = words("This link is over", "A link works only while its sign-in waits for you. If you are still needed, a new one is sent.");
const NOT_A_PHONE = words("This opens on your phone", "A sign-in's page opens only on a phone or tablet signed in to Tailscale as the archive's own computer is.");

/** Never kept by the browser, its address never handed to another site, and never shown inside another page. */
const guardHeaders = (res: ServerResponse) => {
  res.setHeader("cache-control", "no-store");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader("x-frame-options", "DENY");
  res.setHeader("content-security-policy", "frame-ancestors 'none'");
};

/** One request asked of the holder at `socketPath`: its status and body, or null when none answers there. Ended when `res` closes first. */
const askHolder = (socketPath: string, method: string, path: string, body: Buffer | null, res: ServerResponse) =>
  Effect.callback<{ readonly status: number; readonly body: Buffer } | null>((resume) => {
    const asked = ask({ socketPath, method, path, agent: false, timeout: ANSWER_MS, headers: body ? { "content-type": "application/json", "content-length": body.length } : {} }, (answer) => {
      const chunks: Buffer[] = [];
      answer.on("data", (chunk: Buffer) => chunks.push(chunk));
      answer.on("end", () => resume(Effect.succeed({ status: answer.statusCode ?? 502, body: Buffer.concat(chunks) })));
      answer.on("error", () => resume(Effect.succeed(null)));
    });
    const stop = () => void asked.destroy();
    asked.on("timeout", stop);
    asked.on("error", () => resume(Effect.succeed(null)));
    res.once("close", stop);
    asked.end(body ?? undefined);
    return Effect.sync(stop);
  });

/** The route: `folder` the export browser's, `page` the viewer's Vite, `phones` the owner's (Tailscale's answer, unless a test's). */
export const stopRoute = (folder: string, page: (req: IncomingMessage, res: ServerResponse) => void, phones: () => Promise<OwnersPhones | null> = ownersPhones): Route<ForbiddenError | InvalidInputError, never> => (req, res) =>
  Effect.gen(function* () {
    guardHeaders(res);
    const url = new URL(req.url ?? "/", "http://localhost");
    const [token = "", step = "", more] = url.pathname.slice(STOP_PATH.length + 1).split("/");
    const none = (said: string) => void res.writeHead(404, { "content-type": "text/html; charset=utf-8" }).end(said);
    const over = () => none(OVER);
    const known = more === undefined && TOKEN.test(token) && (req.method === "GET" ? step === "" || step === "state" : req.method === "POST" && (step === "begin" || step === "act"));
    if (!known) return over();
    if (!fromPhone(req, yield* Effect.promise(phones))) return none(NOT_A_PHONE);
    let body: Buffer | null = null;
    if (req.method === "POST") {
      yield* fromOwnPage(req);
      body = yield* readBody(req, MOST_BODY);
    }
    const after = Number(url.searchParams.get("after")) || 0;
    const answer = yield* askHolder(join(folder, STOP_SOCKET), req.method!, `/${token}${step ? `/${step}` : ""}${step === "state" ? `?after=${after}` : ""}`, body, res);
    if (answer === null || answer.status === 404) return over();
    if (step === "") {
      req.url = PAGE;
      return page(req, res);
    }
    res.writeHead(answer.status, { "content-type": "application/json; charset=utf-8" }).end(answer.body);
  }).pipe(answering(ForbiddenError, InvalidInputError));
