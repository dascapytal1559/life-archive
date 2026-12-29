// A life archive a test opened with the AI usage module loaded (sdk/testing.ts's testingLifeArchive), served through
// the archive's server's door as the server serves it: the viewer's routes over the module's four tables, and the
// module's own route at its mounts (the usage, a session's pages), each with what the module is given. A test asks it
// as the Events pages do, from the page itself (sec-fetch-site), on a port of its own. Never the real archive.

import { once } from "node:events";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { sendJson } from "life-archive/sdk/server.ts";
import { archiveServer, Context, moduleTabs, serve, type TestingLifeArchive, viewerHandler } from "life-archive/sdk/testing.ts";
import aiUsage from "../module.ts";

/** The server over a life archive, and a way to ask it. */
export interface Served {
  /** A GET of `path` from the page, its status and its answer as JSON. */
  get<T>(path: string): Promise<{ status: number; body: T }>;
  close(): Promise<void>;
}

/** Serves `life` (its module the AI usage module) on a free port of this machine's loopback. */
export async function served(life: TestingLifeArchive): Promise<Served> {
  const tabs = moduleTabs({ on: [life.module], off: [], broken: [] });
  const route = serve(Context.empty(), aiUsage.routes!(life.module.context as Parameters<NonNullable<typeof aiUsage.routes>>[0]));
  const server: Server = archiveServer({
    hosts: [],
    viewer: {
      api: viewerHandler(() => life.reads(), tabs),
      page: (_req, res) => sendJson(res, 404, {}),
      mounts: (aiUsage.mounts ?? []).map((path) => ({ path, handler: route })),
    },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return {
    get: <T>(path: string) =>
      new Promise<{ status: number; body: T }>((resolve, reject) => {
        request({ host: "127.0.0.1", port, path, headers: { "sec-fetch-site": "same-origin" } }, (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () => resolve({ status: res.statusCode!, body: JSON.parse(Buffer.concat(chunks).toString()) as T }));
        }).on("error", reject).end();
      }),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
