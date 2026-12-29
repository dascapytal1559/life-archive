// What the page is told of its archive as it opens, GET /life-archive/api/settings (viewer/wire.ts's PageSettings, read by
// viewer/main.tsx before anything of the console loads): the time zone and locale the page writes in, where its days part, where the
// pages the console embeds answer, and whether the server was started without modules. And what the Modules page and the
// console's mark on it read, GET /life-archive/api/modules (viewer/modulesWire.ts's ModulesAnswer): every installed
// module as the server left it, joined with what is on disk now (server/modules/listAnswer.ts). Each its own route, not
// the viewer's read API, so both answer while the archive cannot be opened, and in a start without modules.

import { Effect } from "effect";
import { ForbiddenError } from "../errors.ts";
import { answering, fromOwnPage, sendJson, type Route } from "../jsonApi.ts";
import type { ModulesAnswer } from "../../viewer/modulesWire.ts";
import type { PageSettings } from "../../viewer/wire.ts";

/** Answers `settings`, which do not change while the server runs, with what `now` says at each request of what does (where the days part). */
export const pageSettingsRoute = (settings: PageSettings, now: () => Partial<PageSettings> = () => ({})): Route<ForbiddenError, never> => (req, res) =>
  Effect.gen(function* () {
    if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { error: "the settings are only read here" });
    yield* fromOwnPage(req);
    sendJson(res, 200, { ...settings, ...now() });
  }).pipe(answering(ForbiddenError));

/** Answers what `answer` makes at each request: what is on disk is read afresh each time, beside what the server did as it started. */
export const moduleListRoute = (answer: () => ModulesAnswer): Route<ForbiddenError, never> => (req, res) =>
  Effect.gen(function* () {
    if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { error: "the modules are only read here: npm run modules changes them" });
    yield* fromOwnPage(req);
    sendJson(res, 200, answer());
  }).pipe(answering(ForbiddenError));
