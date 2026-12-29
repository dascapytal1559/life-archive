// The rule a tool's name says its kind by (tool.ts's toolKindProblem; docs/agents.md's "Telling tools apart"), on made-up
// names: what a guard that sees only the name an agent calls can tell. Every real tool is held to it by
// shipped/server/mcp/toolKinds.test.ts.

import { describe, expect, it } from "vitest";
import { CONTENT_TOOL, ERASING_TOOL, isDestructive, toolKindProblem } from "./tool.ts";

describe("a tool's name says its kind", () => {
  it("takes a content tool ending in _content, an erasing write ending in _remove, and any other name of any access", () => {
    expect(toolKindProblem({ name: "garden_notes_content", access: "content" })).toBeNull();
    expect(toolKindProblem({ name: "garden_bed_remove", access: "write" })).toBeNull();
    expect(toolKindProblem({ name: "garden_water", access: "write" })).toBeNull();
    expect(toolKindProblem({ name: "garden_read", access: "facts" })).toBeNull();
    // A word ending in one of the endings is not the ending.
    expect(toolKindProblem({ name: "garden_discontent", access: "facts" })).toBeNull();
    expect(toolKindProblem({ name: "garden_bedremove", access: "write" })).toBeNull();
  });

  it("refuses a content tool named otherwise, and _content on any other", () => {
    expect(toolKindProblem({ name: "garden_notes_read", access: "content" })).toBe("garden_notes_read reads content, so its name ends in _content");
    expect(toolKindProblem({ name: "garden_notes_content", access: "facts" })).toMatch(/only a content tool's name does: it needs facts/);
    expect(toolKindProblem({ name: "garden_notes_content", access: "write" })).toMatch(/only a content tool's name does: it needs write/);
  });

  it("refuses _remove on a tool that is not a write, and every other word for erasing", () => {
    expect(toolKindProblem({ name: "garden_bed_remove", access: "facts" })).toMatch(/only a write that takes something out does/);
    for (const word of ["delete", "erase", "forget", "drop", "purge", "clear", "wipe", "destroy", "discard", "withdraw", "revoke", "retract", "detach", "reset"]) {
      expect(toolKindProblem({ name: `garden_bed_${word}`, access: "write" })).toBe(`garden_bed_${word} ends in _${word}: a tool that takes something out of the archive ends in _remove, and none other does`);
    }
  });

  it("is read from the name alone, as a guard reads it, with the MCP client's prefix before it", () => {
    expect(CONTENT_TOOL.test("mcp__life-archive__garden_notes_content")).toBe(true);
    expect(ERASING_TOOL.test("mcp__life-archive__garden_bed_remove")).toBe(true);
    expect(ERASING_TOOL.test("mcp__life-archive__garden_water")).toBe(false);
  });
});

describe("a destructive write", () => {
  it("is a write alone: one of any other access saying it is destructive is refused", () => {
    expect(toolKindProblem({ name: "garden_order_cancel", access: "write", destructive: true })).toBeNull();
    expect(toolKindProblem({ name: "garden_order_cancel", access: "facts", destructive: true })).toBe("garden_order_cancel says it is destructive, which only a write may say, as true: it needs facts");
    expect(toolKindProblem({ name: "garden_order_cancel", access: "write", destructive: false as never })).toMatch(/only a write may say, as true/);
  });

  it("is hinted destructive, as every _remove tool is, and no other", () => {
    expect([isDestructive({ name: "garden_order_cancel", destructive: true }), isDestructive({ name: "garden_bed_remove" }), isDestructive({ name: "garden_water" })]).toEqual([true, true, false]);
  });
});
