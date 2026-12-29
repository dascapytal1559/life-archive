// A person's tag is written and checked as the core writes every tag, and refuses friend map's own word on top:
// "system-archive", the old name for the rules' archive. The core's check (sdk/server.ts's normalizeTag, which the
// inspirations use too) does not refuse it.

import { describe, expect, it } from "vitest";
import { normalizeTag as normalizeAnyTag } from "life-archive/sdk/server.ts";
import { normalizeTag, normalizeTags } from "./personFields.ts";

describe("a person's tag", () => {
  it("is written as every tag is: lower case, a run of spaces a dash, a short word or hyphenated phrase", () => {
    expect(normalizeTag("  Tokyo  Era ")).toBe("tokyo-era");
    expect(normalizeTags(["Uni", "uni", "Dota games"])).toEqual(["uni", "dota-games"]);
    expect(() => normalizeTag("not/ok")).toThrow(/"not\/ok" is not a tag \(letters, digits and dashes, up to 40\)/);
    expect(() => normalizeTag(7)).toThrow(/a tag is not text/);
  });

  it("is never system-archive, which only friend map refuses", () => {
    expect(() => normalizeTag(" system  archive ")).toThrow('"system-archive" is not a tag: everyone archived, by you or the archive rules, is "archive"');
    expect(() => normalizeTags(["uni", "system-archive"])).toThrow(/"system-archive" is not a tag/);
    expect(normalizeAnyTag("system-archive")).toBe("system-archive");
  });
});
