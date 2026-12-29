import { describe, expect, it } from "vitest";
import { habitDoing, heldText } from "./habitWords.ts";

describe("a habit done, in words", () => {
  it("says a habit by its id in words, keeping no words of anyone's habits", () => {
    expect(["water", "cold_shower", "wall_sit"].map(habitDoing)).toEqual(["Water", "Cold shower", "Wall sit"]);
  });

  it("says a required check by its id", () => {
    expect(habitDoing("morning-priority-review")).toBe("Morning priority review");
  });

  it("says how long a habit measured in seconds was held", () => {
    expect(heldText(1)).toBe("0:01");
    expect(heldText(75)).toBe("1:15");
    expect(heldText(120)).toBe("2:00");
  });
});
