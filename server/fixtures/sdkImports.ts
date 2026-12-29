// How a module's code names the SDK: by the root package's name (`life-archive/sdk/server.ts`), or by the path to it
// from where the file sits (`../../sdk/server.ts`).

import { readFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { namedFile } from "../../src/sdkVersion.ts";
import { codeFilesUnder, importedSources } from "../../tools/checks/packages.ts";

/** The code files under `folder`, its installed packages left out, that import a file of the SDK in `sdk`: by its name (`named`) and by its path (`placed`). */
export function sdkImports(folder: string, sdk: string): { named: string[]; placed: string[] } {
  const named: string[] = [];
  const placed: string[] = [];
  for (const path of codeFilesUnder(folder, "")) {
    const file = join(folder, path);
    const sources = importedSources(readFileSync(file, "utf8"), path);
    if (sources.some((source) => namedFile(source)?.startsWith("sdk/"))) named.push(file);
    if (sources.some((source) => source.startsWith(".") && resolve(dirname(file), source).startsWith(sdk + sep))) placed.push(file);
  }
  return { named, placed };
}
