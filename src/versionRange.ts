// A range of versions, written as npm writes one in a package.json, and where a version stands to it: a module's
// manifest says the range of the SDK's versions it runs on (its package.json's `lifeArchive.sdk`, which
// server/modules/installed.ts reads), and the loader refuses a module this life archive's SDK (sdk/server.ts's
// SDK_VERSION) is outside (server/modules/loader.ts). Written here rather than taken from a package, as it is small.
//
// It reads npm's grammar for ranges (npm's "semver" document), each form with the meaning npm gives it:
//
//   1.2.3              exactly 1.2.3 (and =1.2.3)
//   1.2.x, 1.2         any 1.2: >=1.2.0 <1.3.0
//   1.x, 1             any 1: >=1.0.0 <2.0.0
//   *, x, X            any version
//   ^1.2.3, ^1.2, ^1   nothing that changes the first number that is not 0: >=1.2.3 <2.0.0, and below 1.0.0
//                      ^0.2.3 is >=0.2.3 <0.3.0, ^0.0.3 is >=0.0.3 <0.0.4, ^0.0 is <0.1.0 and ^0 is <1.0.0
//   ~1.2.3, ~1.2, ~1   the patch may change, or with no minor the minor: >=1.2.3 <1.3.0, ~1 is >=1.0.0 <2.0.0
//   >=1.2.0, >1.2, <2, <=1.2   one bound; a partial version fills in as npm does (>1.2 is >=1.3.0, <=1.2 is <1.3.0)
//   >=1.2.0 <2.0.0     every one of them, separated by spaces
//   1.2.3 - 2.3.4      both ends included (>=1.2.3 <=2.3.4); a partial end fills in (1.2.3 - 2 is <3.0.0)
//   ^1.0.0 || ^2.0.0   any of them
//
// Some of what npm reads it refuses: a pre-release or build tag (1.2.3-beta.1, 1.2.3+build), which the SDK's versions
// never carry; a range that says nothing ("", or nothing beside a ||), which npm takes for any version; a leading v
// (v1.2.3); a number after an x (1.x.3); and the loose forms npm's own parser lets by (~>1.2, a leading 0 in a number).
// Each is a range that cannot be read, never taken for one that matches.

/** A version, its major, minor and patch. */
export type Version = readonly [major: number, minor: number, patch: number];

type Operator = "<" | "<=" | ">" | ">=" | "=";

/** One bound a version is held to: `op` against `version`. */
export interface Comparator {
  readonly op: Operator;
  readonly version: Version;
}

/** A range read: as it was written, and its sets, any of which a version in it meets every comparator of (an empty set: any version). */
export interface VersionRange {
  readonly text: string;
  readonly sets: ReadonlyArray<readonly Comparator[]>;
}

/**
 * Where a version stands to a range: in it; below it (every set it misses asks for a later version), above it (every
 * set it misses asks for an earlier one); or outside it otherwise (between two of its sets, or a range no version
 * meets). A set no version meets (>2.0.0 <1.0.0, <*) asks for no version, and has no say.
 */
export type Placement = "in" | "below" | "above" | "outside";

const NUMBER = "0|[1-9]\\d*";
const PART = `${NUMBER}|[xX*]`;
const PARTIAL = new RegExp(`^(${PART})(?:\\.(${PART})(?:\\.(${PART}))?)?$`);
const VERSION = new RegExp(`^(${NUMBER})\\.(${NUMBER})\\.(${NUMBER})$`);
/** An operator before a version, and the version; <= and >= before < and >, so neither is read as one of those and a version starting with =. */
const OPERATOR = /^(<=|>=|<|>|=|~|\^)?(.*)$/;

/** A version written with each number in place, part by part; null for an x (or a part left out), and every part after one null. */
type Partial = readonly [major: number | null, minor: number | null, patch: number | null];

const isNumber = (part: string | undefined): part is string => part !== undefined && /^\d+$/.test(part);

/** A partial version ("1", "1.2", "1.x.x", "*"), or null for one that cannot be read: a number after an x, or one too large to hold exactly. */
function partialOf(text: string): Partial | null {
  const parts = PARTIAL.exec(text);
  if (!parts) return null;
  const [major, minor, patch] = [parts[1], parts[2], parts[3]].map((part) => (isNumber(part) ? Number(part) : null));
  if ([major, minor, patch].some((n) => n !== null && !Number.isSafeInteger(n))) return null;
  // A number after an x (1.x.3) is refused rather than dropped, as npm drops it.
  const xAt = [parts[1], parts[2], parts[3]].findIndex((part) => part !== undefined && !isNumber(part));
  if (xAt >= 0 && [parts[1], parts[2], parts[3]].slice(xAt).some(isNumber)) return null;
  return [major ?? null, minor ?? null, patch ?? null];
}

/** A version written exactly ("1.2.3": no x, no tag), or null. */
export function parseVersion(text: string): Version | null {
  const parts = VERSION.exec(text);
  if (!parts) return null;
  const version = [Number(parts[1]), Number(parts[2]), Number(parts[3])] as const;
  return version.every(Number.isSafeInteger) ? version : null;
}

/** -1, 0 or 1 as `a` is before, the same as, or after `b`. */
export function compareVersions(a: Version, b: Version): number {
  for (let at = 0; at < 3; at++) if (a[at] !== b[at]) return a[at]! < b[at]! ? -1 : 1;
  return 0;
}

const at = (op: Operator, major: number, minor = 0, patch = 0): Comparator => ({ op, version: [major, minor, patch] });
/** A comparator no version meets (npm's <0.0.0-0). */
const NONE = at("<", 0);

/** The comparators a version written with `op` (none: an x-range) means, as npm reads it. */
function comparators(op: string | undefined, [major, minor, patch]: Partial): Comparator[] {
  switch (op) {
    case undefined:
    case "=":
      if (major === null) return [];
      if (minor === null) return [at(">=", major), at("<", major + 1)];
      if (patch === null) return [at(">=", major, minor), at("<", major, minor + 1)];
      return [at("=", major, minor, patch)];
    case "^":
      if (major === null) return [];
      if (major > 0) return [at(">=", major, minor ?? 0, patch ?? 0), at("<", major + 1)];
      if (minor === null) return [at(">=", 0), at("<", 1)];
      if (minor > 0) return [at(">=", 0, minor, patch ?? 0), at("<", 0, minor + 1)];
      if (patch === null) return [at(">=", 0), at("<", 0, 1)];
      return [at(">=", 0, 0, patch), at("<", 0, 0, patch + 1)];
    case "~":
      if (major === null) return [];
      if (minor === null) return [at(">=", major), at("<", major + 1)];
      return [at(">=", major, minor, patch ?? 0), at("<", major, minor + 1)];
    case ">":
      if (major === null) return [NONE];
      if (minor === null) return [at(">=", major + 1)];
      if (patch === null) return [at(">=", major, minor + 1)];
      return [at(">", major, minor, patch)];
    case ">=":
      return major === null ? [] : [at(">=", major, minor ?? 0, patch ?? 0)];
    case "<":
      return major === null ? [NONE] : [at("<", major, minor ?? 0, patch ?? 0)];
    case "<=":
      if (major === null) return [];
      if (minor === null) return [at("<", major + 1)];
      if (patch === null) return [at("<", major, minor + 1)];
      return [at("<=", major, minor, patch)];
    default:
      throw new Error(`no operator ${op}`);
  }
}

/** A hyphen range's ends ("1.2.3 - 2.3.4"), both included, or null when either cannot be read. */
function hyphen(from: string, to: string): Comparator[] | null {
  const low = partialOf(from);
  const high = partialOf(to);
  if (!low || !high) return null;
  return [...(low[0] === null ? [] : [at(">=", low[0], low[1] ?? 0, low[2] ?? 0)]), ...comparators("<=", high)];
}

/** One of a range's sets (what stands between its ||s): a hyphen range, or comparators separated by spaces; null when it cannot be read or says nothing. */
function setOf(text: string): Comparator[] | null {
  const ends = /^(\S+)\s+-\s+(\S+)$/.exec(text);
  if (ends) return hyphen(ends[1]!, ends[2]!);
  // An operator may stand apart from its version (">= 1.2.0"), as npm reads it.
  const words = text.replace(/(<=|>=|<|>|=|~|\^)\s+(?=[\dxX*])/g, "$1").split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const set: Comparator[] = [];
  for (const word of words) {
    const [, op, version] = OPERATOR.exec(word)!;
    const partial = partialOf(version!);
    if (!partial) return null;
    set.push(...comparators(op, partial));
  }
  return set;
}

/** A range as npm writes one ("^1.2.0", ">=1.2.0 <2.0.0", "1.x || 2.x"), or null for one this cannot read (see the forms above). */
export function parseRange(text: string): VersionRange | null {
  const sets: Comparator[][] = [];
  for (const part of text.split("||")) {
    const set = setOf(part.trim());
    if (!set) return null;
    sets.push(set);
  }
  return { text, sets };
}

/** Whether `version` meets `comparator`, and when not, whether it is below it (it asks for a later version) or above it. */
function meets(version: Version, { op, version: bound }: Comparator): "yes" | "below" | "above" {
  const order = compareVersions(version, bound);
  switch (op) {
    case "<":
      return order < 0 ? "yes" : "above";
    case "<=":
      return order <= 0 ? "yes" : "above";
    case ">":
      return order > 0 ? "yes" : "below";
    case ">=":
      return order >= 0 ? "yes" : "below";
    case "=":
      return order === 0 ? "yes" : order < 0 ? "below" : "above";
  }
}

/** Whether some version meets every comparator of `set`: the lowest its lower bounds leave does. */
function someMeets(set: readonly Comparator[]): boolean {
  const lowest = set.reduce<Version>((low, { op, version }) => {
    const bound: Version = op === ">" ? [version[0], version[1], version[2] + 1] : version;
    return (op === ">" || op === ">=" || op === "=") && compareVersions(bound, low) > 0 ? bound : low;
  }, [0, 0, 0]);
  return set.every((comparator) => meets(lowest, comparator) === "yes");
}

/** Where `version` (written exactly, "1.2.3") stands to `range`; it throws when `version` is not written so. */
export function placeIn(version: string, range: VersionRange): Placement {
  const read = parseVersion(version);
  if (!read) throw new Error(`${JSON.stringify(version)} is not a version written as 1.2.3`);
  const sets = range.sets.filter(someMeets);
  if (sets.length === 0) return "outside";
  const missed = new Set<Placement>();
  for (const set of sets) {
    const misses = new Set(set.map((comparator) => meets(read, comparator)).filter((verdict) => verdict !== "yes"));
    if (misses.size === 0) return "in";
    missed.add(misses.size === 1 ? (misses.has("below") ? "below" : "above") : "outside");
  }
  return missed.size === 1 ? [...missed][0]! : "outside";
}

/** Whether `version` (written exactly, "1.2.3") is in `range`. */
export const inRange = (version: string, range: VersionRange): boolean => placeIn(version, range) === "in";
