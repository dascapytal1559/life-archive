import react from "@vitejs/plugin-react";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, parseAst, type Plugin, type UserConfig } from "vite";
import { packagesOnce } from "./server/corePackages.ts";
import { isModuleViewer, moduleList, moduleOfFile, pageModules, type PageModule, type PageModulesOptions } from "./server/moduleList.ts";
import { archiveTitle } from "./server/tabTitle.ts";
import { VIEWER_BASE } from "./viewer/wire.ts";

const NO_VIEWER = "\0life-archive:no-module-viewer";

/**
 * A module's viewer.tsx that Vite cannot resolve declares nothing. Its resolver reads the package.json of the folder a
 * file is in, and throws on one that does not parse: that would fail the page's list of modules (server/moduleList.ts),
 * which names every module's viewer.tsx (viewer/modules.ts loading only those that are on), and every page with it. The
 * server has told the page such a module is broken and off, and logged why (server/modules/loader.ts), so the page
 * loses nothing by the empty definition. A module's viewer.tsx is known by the list (`modules`), wherever its folder is.
 */
function moduleViewerFallback(modules: readonly PageModule[]): Plugin {
  return {
    name: "life-archive:module-viewer-fallback",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!isModuleViewer(modules, source)) return null;
      try {
        return await this.resolve(source, importer, { ...options, skipSelf: true });
      } catch {
        return NO_VIEWER;
      }
    },
    load: (id) => (id === NO_VIEWER ? "export default { aspects: [], views: [] };" : null),
  };
}

/**
 * Vite's scan for the packages to bundle ahead (when they change, or on a fresh install) reads every file the page can
 * reach, every module's viewer.tsx among them, loaded or not, and fails whole on one that does not parse: the page then
 * gets no packages bundled, and fails. So the scan reads a module's file that does not parse as empty: the server has
 * said that module is broken or it is off, and its page half is not loaded or shows its own failure (viewer/modules.ts).
 * A module's file is one in the folder of a module of the list (`modules`), wherever that folder is.
 */
function moduleScanFallback(modules: readonly PageModule[]): Plugin {
  return {
    name: "life-archive:module-scan-fallback",
    load(id) {
      const lang = moduleOfFile(modules, id) ? /\.([cm]?[jt]sx?)$/.exec(id.split("?")[0]!)?.[1] : undefined;
      if (!lang || !existsSync(id)) return null;
      const code = readFileSync(id, "utf8");
      try {
        parseAst(code, { lang: lang.endsWith("x") ? (lang.startsWith("t") ? "tsx" : "jsx") : lang.includes("t") ? "ts" : "js" }, id);
        return null;
      } catch {
        return "";
      }
    },
  };
}

/**
 * The archive's viewer (viewer/) as Vite serves it, for the checkout `options` names (this one, unless given) and the
 * modules of the page's list there (server/moduleList.ts's pageModules, which `options` are given to): a test gives a
 * made-up checkout.
 */
export function viewerConfig(options: PageModulesOptions = {}): UserConfig {
  const root = options.root ?? fileURLToPath(new URL("./", import.meta.url));
  const modules = pageModules(options);
  return {
    root: join(root, "viewer"),
    // No address but a file's and an index.html's: the server sends the console's addresses to its html itself
    // (server/archive/server.ts's consoleAnswers), so an address that is none of them is a 404, never the console.
    appType: "mpa",
    // Its modules and hot reload are always under /life-archive/, which Tailscale Serve passes on whole.
    base: `${VIEWER_BASE}/`,
    // Every html it serves, the console's and each module's page's, says the archive's one title (server/tabTitle.ts).
    plugins: [moduleList(modules), moduleViewerFallback(modules), archiveTitle(), react()],
    // One copy of each of the core's packages, the root's, whatever a module's folder holds (server/corePackages.ts).
    resolve: { dedupe: packagesOnce() },
    optimizeDeps: { rolldownOptions: { plugins: [moduleScanFallback(modules)] } },
    server: {
      // The archive's folder is never the page's; nothing in it reloads anything.
      watch: { ignored: ["**/data/**"] },
      // Vite serves any file it is allowed by path (/life-archive/@fs/<path>), and /life-archive is on the tailnet: so
      // it is allowed the page's own code, the SDK and the modules (whose page halves it serves, viewer/modules.ts, and
      // their own pages, server/modulePages.ts) and its packages alone, never the repository's root, where .env.local
      // (and until it moved, the archive's folder) is; the folder of a module kept beside the checkout is added by the
      // list's plugin (server/moduleList.ts); and the archive's folder, any data/, any SQLite database (rituals' is
      // a .sqlite3), any *.local.md and node_modules/life-archive (the SDK's link to the repository's root) are denied
      // however reached.
      fs: {
        strict: true,
        allow: ["viewer", "src", "sdk", "modules", "node_modules"].map((path) => join(root, path)),
        deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/data/**", "**/life-archive-data/**", "**/*.sqlite", "**/*.sqlite-*", "**/*.sqlite3*", "**/*.local.md", "**/node_modules/life-archive/**"],
      },
    },
  };
}

// The archive's viewer (viewer/), served in middleware mode in the server's process (server/vite.ts, which serves the
// modules' own pages with it too, server/modulePages.ts), whose server owns the port, the Host check (it gives Vite the
// same names) and the viewer's API under /life-archive/api/.
export default defineConfig(viewerConfig());
