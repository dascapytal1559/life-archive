// Whether a module runs on this life archive's SDK (docs/modules.md's "The SDK's version"): what the loader and a
// module's own command ask before a line of the module's code is imported, and the module manager wherever it says
// whether a module would run here (its check, list and switch), so all say it alike.
//
// A module's manifest states the range it runs on, most often a minimum (`>=5.7.0`). A range this SDK is outside
// refuses it, in installed.ts's sdkOutside sentence. A minimum admits every later major too, and a major is where the
// SDK breaks what a module was written against, so the majors are compared as well. Each part of a range between `||`s
// was written for the major of the lowest version it names, and one part must both take this SDK's version and be
// written for its major: `<3 || >=4.0.0` on SDK 5 is refused, as only the part written for 4 takes it. A part that
// names no lowest version (`*`, `<6`) says nothing of what it was written for, and refuses nothing it takes.

import { join } from "node:path";
import { SDK_VERSION } from "../../src/sdkVersion.ts";
import { compareVersions, inRange, parseVersion, type Comparator, type VersionRange } from "../../src/versionRange.ts";
import { sdkOutside, type FoundModule } from "./installed.ts";

/** The lowest bound a set of a range names, the tightest where it names more than one; null where it names none. */
const lowestOf = (set: readonly Comparator[]): Comparator | null =>
  set.filter(({ op }) => op === ">=" || op === ">" || op === "=").sort((a, b) => compareVersions(b.version, a.version))[0] ?? null;

/** The majors the parts of `range` that take `version` were written for, when none of them is its own; null when one is, or names no lowest version. */
function otherMajors(range: VersionRange, version: string): number[] | null {
  const [major] = parseVersion(version)!;
  const named = range.sets.filter((set) => inRange(version, { text: range.text, sets: [set] })).map((set) => lowestOf(set)?.version[0] ?? null);
  return named.some((written) => written === null || written === major) ? null : [...new Set(named as number[])];
}

/**
 * Why `module` cannot run on the SDK whose version is `version` (SDK_VERSION, unless given): its range's sentence when
 * that version is outside it (sdkOutside); else, when it was written for another major, a sentence that says so and
 * ends saying to update the module; null when it runs. A module that says no range is taken as written for this SDK.
 */
export function sdkRefusal(module: Pick<FoundModule, "folder" | "sdk">, { version = SDK_VERSION }: { version?: string } = {}): string | null {
  const outside = sdkOutside(module, version);
  if (outside || !module.sdk) return outside;
  const others = otherMajors(module.sdk, version);
  if (!others) return null;
  return `${join(module.folder, "package.json")} says it runs on SDK ${module.sdk.text}, so it was written for SDK ${others.join(" or ")}, and this life archive's SDK is ${version}, another major version: update the module`;
}
