// friend-map's page in the life archive's static demo (npm run build:demo; the core's docs/demo.md), as the console's
// Friend Map frames it: the page as the archive's server serves it (../src/main.tsx and everything it loads), over the
// demo's backend instead of the server (sdk/demo.ts), and told it is in a demo (../src/demoMode.ts: two views alone,
// the Query bar's examples and the rest). A person's messages and a chat's pages are answered in the page with the
// server's own reads (../../demo.ts's contentRoutes) over the made-up archive; everything else from the server's
// answers recorded as the demo was built. Its handshake is the server's, less what
// the demo does not do (../../demo.ts's DEMO_CAPABILITIES): no change of any kind (so the page is read-only,
// readOnly.ts), no live reload, no drafts or sends, no model, and the Query bar's queries run in the page (over the
// people and the map the server listed) rather than by the server.

import initSqlJs, { type SqlJsStatic } from "sql.js";
import wasm from "sql.js/dist/sql-wasm-browser.wasm?url";
import { installDemoBackend, IN_DEMO } from "life-archive/sdk/demo.ts";
import type { Contract } from "../../contract.ts";
import { contentRoutes, DEMO_CAPABILITIES } from "../../demo.ts";
import { enterDemo } from "../src/demoMode.ts";
import { address } from "../src/mount.ts";

const CONTRACT = address("/api/archive/contract");

let sqlite: Promise<SqlJsStatic> | null = null;
installDemoBackend(
  (context) => [
    {
      matches: (url) => url.pathname === CONTRACT,
      answer: async () => {
        const contract = (await context.recorded(CONTRACT))?.body as Contract | undefined;
        return contract && { ...contract, capabilities: contract.capabilities.filter((c) => (DEMO_CAPABILITIES as readonly string[]).includes(c)) };
      },
    },
    contentRoutes(address("/api/archive/content/")),
  ],
  () => (sqlite ??= initSqlJs({ locateFile: () => wasm })),
);
// Before the app loads, so every module of it reads the mode as it is.
enterDemo(IN_DEMO);
await import("../src/main.tsx");
