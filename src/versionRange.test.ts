// A range of versions as npm writes one (versionRange.ts), held to the cases npm's "semver" document gives: each form
// means what npm says it means (written as the comparators npm says it stands for, npm's "-0" tags left out, as no
// version here carries one), which versions are in it, where one outside it stands, and what is refused unread.

import { describe, expect, it } from "vitest";
import { compareVersions, inRange, parseRange, parseVersion, placeIn, type VersionRange } from "./versionRange.ts";

const range = (text: string): VersionRange => {
  const read = parseRange(text);
  if (!read) throw new Error(`${text} could not be read`);
  return read;
};
/** That `text` stands for the comparators `meaning` writes out, as npm's document says it does. */
const means = (text: string, meaning: string) => expect(range(text).sets, text).toEqual(range(meaning).sets);
/** Which of `versions` are in `text`. */
const inOf = (text: string, versions: readonly string[]) => versions.filter((version) => inRange(version, range(text)));

describe("a version", () => {
  it("is three numbers, written exactly", () => {
    expect(parseVersion("1.2.3")).toEqual([1, 2, 3]);
    expect(parseVersion("0.0.0")).toEqual([0, 0, 0]);
    for (const text of ["1.2", "1", "v1.2.3", "1.2.3-beta.1", "1.2.3+build", "01.2.3", "1.2.x", " 1.2.3", "1.2.3.400", "9007199254740993.0.0"]) expect(parseVersion(text), text).toBeNull();
  });

  it("is ordered by its major, then its minor, then its patch, each as a number", () => {
    expect(compareVersions([1, 2, 3], [1, 2, 3])).toBe(0);
    expect(compareVersions([1, 2, 3], [1, 10, 0])).toBe(-1);
    expect(compareVersions([2, 0, 0], [1, 99, 99])).toBe(1);
    expect(compareVersions([0, 0, 9], [0, 0, 10])).toBe(-1);
  });
});

describe("a range's forms, as npm reads them", () => {
  it("reads comparators, each set of them all to be met, and sets joined by || any one of which", () => {
    expect(inOf(">=1.2.7", ["1.2.7", "1.2.8", "2.5.3", "1.3.9", "1.2.6", "1.1.0"])).toEqual(["1.2.7", "1.2.8", "2.5.3", "1.3.9"]);
    expect(inOf(">=1.2.7 <1.3.0", ["1.2.7", "1.2.8", "1.2.99", "1.2.6", "1.3.0", "1.1.0"])).toEqual(["1.2.7", "1.2.8", "1.2.99"]);
    expect(inOf("1.2.7 || >=1.2.9 <2.0.0", ["1.2.7", "1.2.9", "1.4.6", "1.2.8", "2.0.0"])).toEqual(["1.2.7", "1.2.9", "1.4.6"]);
    expect(inOf("<=1.2.3", ["1.2.3", "1.2.4", "0.9.0"])).toEqual(["1.2.3", "0.9.0"]);
    expect(inOf(">1.2.3", ["1.2.3", "1.2.4"])).toEqual(["1.2.4"]);
    expect(inOf("=1.2.3", ["1.2.3", "1.2.4"])).toEqual(["1.2.3"]);
    expect(inOf("1.2.3", ["1.2.3", "1.2.4", "1.2.2"])).toEqual(["1.2.3"]);
  });

  it("reads a hyphen range, both ends included, a partial end filled in", () => {
    means("1.2.3 - 2.3.4", ">=1.2.3 <=2.3.4");
    means("1.2 - 2.3.4", ">=1.2.0 <=2.3.4");
    means("1.2.3 - 2.3", ">=1.2.3 <2.4.0");
    means("1.2.3 - 2", ">=1.2.3 <3.0.0");
    means("* - 2", "<3.0.0");
    means("1.2.3 - *", ">=1.2.3");
    expect(inOf("1.2.3 - 2.3.4", ["1.2.2", "1.2.3", "2.3.4", "2.3.5"])).toEqual(["1.2.3", "2.3.4"]);
  });

  it("reads an x-range: an x, an * or a part left out stands for any number there", () => {
    expect(range("*").sets).toEqual([[]]);
    means("x", "*");
    means("X", "*");
    means("1.x", ">=1.0.0 <2.0.0");
    means("1.X", ">=1.0.0 <2.0.0");
    means("1.x.x", ">=1.0.0 <2.0.0");
    means("1.2.x", ">=1.2.0 <1.3.0");
    means("1.2.*", ">=1.2.0 <1.3.0");
    means("1", "1.x.x");
    means("1.2", "1.2.x");
    means("=1.x", "1.x");
    expect(inOf("*", ["0.0.0", "1.0.0", "99.1.2"])).toEqual(["0.0.0", "1.0.0", "99.1.2"]);
  });

  it("reads a tilde range: the patch may change if the minor is given, else the minor", () => {
    means("~1.2.3", ">=1.2.3 <1.3.0");
    means("~1.2", ">=1.2.0 <1.3.0");
    means("~1", ">=1.0.0 <2.0.0");
    means("~1.x", ">=1.0.0 <2.0.0");
    means("~0.2.3", ">=0.2.3 <0.3.0");
    means("~0.2", ">=0.2.0 <0.3.0");
    means("~0", ">=0.0.0 <1.0.0");
    means("~*", "*");
  });

  it("reads a caret range: nothing changes the first number that is not 0, below 1.0.0 among them", () => {
    means("^1.2.3", ">=1.2.3 <2.0.0");
    means("^0.2.3", ">=0.2.3 <0.3.0");
    means("^0.0.3", ">=0.0.3 <0.0.4");
    means("^1.2.x", ">=1.2.0 <2.0.0");
    means("^1.2", ">=1.2.0 <2.0.0");
    means("^0.0.x", ">=0.0.0 <0.1.0");
    means("^0.0", ">=0.0.0 <0.1.0");
    means("^1.x", ">=1.0.0 <2.0.0");
    means("^1", ">=1.0.0 <2.0.0");
    means("^0.x", ">=0.0.0 <1.0.0");
    means("^0.1.x", ">=0.1.0 <0.2.0");
    means("^*", "*");
    expect(inOf("^1.2.0", ["1.1.9", "1.2.0", "1.9.9", "2.0.0"])).toEqual(["1.2.0", "1.9.9"]);
    expect(inOf("^0.2.3", ["0.2.2", "0.2.3", "0.2.9", "0.3.0", "1.0.0"])).toEqual(["0.2.3", "0.2.9"]);
    expect(inOf("^0.0.3", ["0.0.3", "0.0.4"])).toEqual(["0.0.3"]);
  });

  it("fills in a partial version after an operator as npm does", () => {
    means(">1", ">=2.0.0");
    means(">1.2", ">=1.3.0");
    means(">=1", ">=1.0.0");
    means(">=1.2", ">=1.2.0");
    means("<1", "<1.0.0");
    means("<1.2", "<1.2.0");
    means("<=1", "<2.0.0");
    means("<=1.2", "<1.3.0");
    means(">=*", "*");
    means("<=*", "*");
    // Nothing is above or below every version.
    expect(inOf(">*", ["0.0.0", "99.0.0"])).toEqual([]);
    expect(inOf("<*", ["0.0.0", "99.0.0"])).toEqual([]);
  });

  it("takes spaces where npm does: around the whole, around ||, and between an operator and its version", () => {
    means("  ^1.2.0  ", "^1.2.0");
    means(">= 1.2.0   <  2.0.0", ">=1.2.0 <2.0.0");
    means("^ 1.2.0", "^1.2.0");
    means("1.x||2.x", "1.x || 2.x");
    expect(range("^1.0.0 || ^2.0.0").text).toBe("^1.0.0 || ^2.0.0");
  });

  it("refuses what it does not read, rather than take it for a range that matches", () => {
    for (const text of [
      // Saying nothing, which npm takes for any version.
      "", "   ", "^1.0.0 ||", "|| ^1.0.0", "1.x || || 2.x",
      // A pre-release or build tag, a leading v, a number after an x, a leading 0, npm's loose ~>.
      "1.2.3-beta.1", "^1.2.3-0", ">=1.2.3+build", "v1.2.3", "^v1.2.3", "1.x.3", "*.2", "01.2.3", "^1.02", "~>1.2",
      // Not a range at all.
      "latest", "next", "1.2.3.400", "^", ">=", "> = 1.2.3", "1.2.3 -", "1.2.3 - ", "- 1.2.3", "1.2.3 -2", ">=1.2.3 - 2", "1.2.3 | 2", "^^1", "1.2.3,2.0.0", "9007199254740993.0.0",
    ]) {
      expect(parseRange(text), JSON.stringify(text)).toBeNull();
    }
  });
});

describe("where a version stands to a range", () => {
  it("is in it, below it (it asks for a later version), above it (an earlier one), or outside it otherwise", () => {
    expect(placeIn("1.4.0", range("^1.2.0"))).toBe("in");
    expect(placeIn("1.0.0", range("^2.0.0"))).toBe("below");
    expect(placeIn("1.0.0", range("^1.2.0"))).toBe("below");
    expect(placeIn("1.0.0", range(">1.0.0"))).toBe("below");
    expect(placeIn("0.5.0", range("1.0.0"))).toBe("below");
    expect(placeIn("2.0.0", range("^1.0.0"))).toBe("above");
    expect(placeIn("1.0.0", range("<1.0.0"))).toBe("above");
    expect(placeIn("1.0.1", range("1.0.0"))).toBe("above");
    expect(placeIn("1.0.0", range("^0.2.0 || ~0.5.1"))).toBe("above");
    expect(placeIn("1.0.0", range("^2.0.0 || ^3.0.0"))).toBe("below");
    expect(placeIn("2.5.0", range("^1.0.0 || ^2.0.0"))).toBe("in");
    // Between two of its sets, and a set no version meets.
    expect(placeIn("1.0.0", range("^0.1.0 || ^2.0.0"))).toBe("outside");
    expect(placeIn("1.5.0", range(">2.0.0 <1.0.0"))).toBe("outside");
  });

  it("is outside a range no version meets, whichever version, so no newer or older one is asked for", () => {
    // Bounds that cross, ones that leave no whole version between them, and <* and >*, which npm meets with nothing.
    for (const text of [">2.0.0 <1.0.0", ">=2.0.0 <=1.9.9", ">1.2.3 <1.2.4", "<*", ">*", "<* || >*"]) {
      for (const version of ["0.0.0", "1.2.3", "1.5.0", "3.0.0"]) expect(placeIn(version, range(text)), `${version} in ${text}`).toBe("outside");
    }
    // A set no version meets has no say beside one that a version can meet.
    expect(placeIn("3.0.0", range("1.x || >2.0.0 <1.0.0"))).toBe("above");
    expect(placeIn("0.1.0", range("1.x || <*"))).toBe("below");
    expect(placeIn("1.2.4", range(">1.2.3 <=1.2.4"))).toBe("in");
  });

  it("is asked of a version written exactly, and nothing else", () => {
    expect(() => placeIn("1.0", range("*"))).toThrow('"1.0" is not a version written as 1.2.3');
    expect(() => placeIn("v1.0.0", range("*"))).toThrow(/is not a version/);
  });
});
