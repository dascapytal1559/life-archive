// The archive's one Vite, in middleware mode in the server's process (serverLayer.ts): the console's (vite.config.ts,
// its base /life-archive/), which serves every module's own page too (modulePages.ts: each page's html, its files and
// its tags), so the console and the pages share one dependency cache (node_modules/.vite), one module graph and one
// hot-reload socket, on the server's own port. Loaded here, not imported, so a Vite that will not start (not installed,
// say) costs the console's page and the modules' pages and nothing else: the archive's routes go on answering.
//
// Hot reload, with one module graph: an edit that can be hot-updated (a component) updates every open document that has
// the file, the console and a page alike; one that cannot (a file no component boundary accepts, an html) reloads every
// open document, the console with a page in its frame, as Vite's full reload in middleware mode does.

import type { Server } from "node:http";
import { fileURLToPath } from "node:url";
import type { InlineConfig, ViteDevServer } from "vite";
import { modulePagesPlugins, type PageSpec } from "./modulePages.ts";

/** What the one Vite serves, beside the console: the modules' pages, their head tags read from the archive's folder. */
export interface ViteOptions {
  /** The server whose port its hot reload is on, or false for none (a test). */
  readonly server: Server | false;
  /** The Host names it admits beside localhost (allowedHosts.ts), as the server does. */
  readonly hosts: readonly string[];
  readonly pages: readonly PageSpec[];
  readonly folder: string;
}

/**
 * The console's Vite serving `pages` too, or why it could not start. `tuning` is laid over the config last (a test's
 * own dependency cache and no watcher).
 */
export async function startVite({ server, hosts, pages, folder }: ViteOptions, tuning: InlineConfig = {}): Promise<ViteDevServer | Error> {
  try {
    const { createServer, mergeConfig } = await import("vite");
    return await createServer(mergeConfig<InlineConfig, InlineConfig>({
      configFile: fileURLToPath(new URL("../vite.config.ts", import.meta.url)),
      plugins: [modulePagesPlugins(pages, folder)],
      server: { middlewareMode: true, ws: server ? { server } : false, allowedHosts: [...hosts] },
    }, tuning));
  } catch (error) {
    const failed = error instanceof Error ? error : new Error(String(error));
    console.error("The viewer's page is not available:", failed.message);
    return failed;
  }
}
