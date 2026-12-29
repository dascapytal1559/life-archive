// The refusal of a module written for another major version of the SDK (judged.ts), on made-up modules. The intent is
// VISION.md's: a module written for another major version is refused with a plain message rather than loaded.

import { describe, expect, it } from "vitest";
import { parseRange } from "../../src/versionRange.ts";
import { sdkRefusal } from "./judged.ts";
import { brokenWords } from "./words.ts";

const pond = (sdk?: string) => ({ folder: "/made-up/modules/pond", ...(sdk ? { sdk: parseRange(sdk)! } : {}) });
const refusal = (sdk: string | undefined, version: string) => sdkRefusal(pond(sdk), { version });

describe("whether a module runs on this SDK", () => {
  it("refuses one written for an earlier major, though its minimum admits this one, and says to update the module", () => {
    const said = refusal(">=1.4.0", "2.1.0");
    expect(said).toBe("/made-up/modules/pond/package.json says it runs on SDK >=1.4.0, so it was written for SDK 1, and this life archive's SDK is 2.1.0, another major version: update the module");
    expect(brokenWords("range", said!)).toMatchObject({ says: "It was written for an older version of life archive.", todo: "Update the module." });
  });

  it("reads the tightest bound of a part, and names every major the range was written for", () => {
    expect(refusal(">=1.0.0 >=2.3.0", "2.5.0")).toBeNull();
    expect(refusal(">=1.0.0 || >=2.0.0", "3.0.0")).toContain("written for SDK 1 or 2,");
  });

  it("refuses one whose only part for this major does not take this version", () => {
    expect(refusal("<3.0.0 || >=4.0.0", "5.54.0")).toContain("written for SDK 4,");
    expect(refusal(">=4.0.0 || >=5.0.0 <5.10.0", "5.54.0")).toContain("written for SDK 4,");
  });

  it("runs one that names this major, one that names no lowest version, and one that says no range", () => {
    expect(refusal(">=2.0.0", "2.1.0")).toBeNull();
    expect(refusal("^1.0.0 || ^2.0.0", "2.1.0")).toBeNull();
    expect(refusal("<3.0.0", "2.1.0")).toBeNull();
    expect(refusal(undefined, "2.1.0")).toBeNull();
  });

  it("says a range this SDK is outside as that, not as another major", () => {
    expect(refusal("^3.0.0", "2.1.0")).toBe("/made-up/modules/pond/package.json says it runs on SDK ^3.0.0, and this life archive's SDK is 2.1.0: update the life archive");
  });
});
