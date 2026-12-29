// The site host's outline of a page (outline.ts), from a made-up accessibility tree shaped as Chrome's
// Accessibility.getFullAXTree gives one. That a module reads it as it reads Cua's is the module's own test
// (modules/inspirations/server/visits/siteHost.test.ts).

import { describe, expect, it } from "vitest";
import { actionable, type AxNode, dialogLabel, matching, outline } from "./outline.ts";

let next = 0;
/** A made-up tree: [role, name?, children?], ids given in order. */
type Shape = [role: string, name?: string | null, children?: Shape[], extra?: Partial<AxNode>];
function tree(shape: Shape, parentId?: string): AxNode[] {
  const [role, name, children = [], extra = {}] = shape;
  const nodeId = String(++next);
  const below = children.map((child) => tree(child, nodeId));
  const node: AxNode = {
    nodeId,
    ...(parentId ? { parentId } : {}),
    role: { value: role },
    ...(name === undefined || name === null ? {} : { name: { value: name } }),
    childIds: below.map((nodes) => nodes[0]!.nodeId),
    backendDOMNodeId: 100 + Number(nodeId),
    ...extra,
  };
  return [node, ...below.flat()];
}

const focusable = { properties: [{ name: "focusable", value: { value: true } }] };

describe("a page's outline", () => {
  it("writes each node a line, two spaces a level, its role in lower case and its name quoted", () => {
    const read = outline(tree(["RootWebArea", "Made-up page", [["heading", "A \"quiet\" lake"], ["link", "Riley", [["StaticText", "Riley"]], focusable], ["LineBreak", "\n"]]]));
    expect(read.text).toBe(['- heading "A \\"quiet\\" lake"', '- link "Riley" [focusable=true]', "- linebreak"].join("\n"));
    expect(read.cut).toBe(false);
  });

  it("passes over the root, ignored nodes, layout-only nodes and text boxes, writing their children in their place", () => {
    const nodes = tree(["RootWebArea", null, [["none", null, [["StaticText", "kept", [["InlineTextBox", "kept"]]]]], ["generic", null, [["button", "Next"]], { ignored: true }]]]);
    expect(outline(nodes).text).toBe('- statictext "kept"\n- button "Next"');
  });

  it("drops a nameless generic with nothing under it, and one holding only such, keeping one that holds something", () => {
    const read = outline(tree(["RootWebArea", null, [["generic", null, [["generic"], ["generic", null, [["generic"]]]]], ["generic", null, [["image", "Photo by quinn.made.up"]]], ["generic", "named"]]]));
    expect(read.text).toBe('- generic\n  - image "Photo by quinn.made.up"\n- generic "named"');
  });

  it("leaves out a text that only repeats its parent's name, and keeps one deeper or saying more", () => {
    const read = outline(tree(["RootWebArea", null, [["link", "@riley.made.up", [["StaticText", "@riley.made.up"]]], ["link", "Save", [["generic", null, [["StaticText", "Save"]]]]], ["button", "Next", [["StaticText", "Next picture"]]]]]));
    expect(read.text).toBe(['- link "@riley.made.up"', '- link "Save"', "  - generic", '    - statictext "Save"', '- button "Next"', '  - statictext "Next picture"'].join("\n"));
  });

  it("gives a link's address and a box's state with its ref, and lists what a click or a form is made of", () => {
    const read = outline(tree(["RootWebArea", null, [
      ["link", "Week 3 slides", [], { properties: [{ name: "url", value: { value: "https://classes.example.org/posts/3" } }] }],
      ["checkbox", "Done", [], { properties: [{ name: "checked", value: { value: "true" } }] }],
      ["StaticText", "words"],
    ]]));
    expect(actionable(read).map(({ role, name, url, checked }) => ({ role, name, url, checked }))).toEqual([
      { role: "link", name: "Week 3 slides", url: "https://classes.example.org/posts/3", checked: undefined },
      { role: "checkbox", name: "Done", url: undefined, checked: true },
    ]);
  });

  it("says a control is disabled when the tree says so, and nothing when it is not", () => {
    const read = outline(tree(["RootWebArea", null, [
      ["button", "Submit", [], { properties: [{ name: "disabled", value: { value: true } }] }],
      ["button", "Close", [], { properties: [{ name: "focusable", value: { value: true } }] }],
    ]]));
    expect(read.nodes.map(({ name, disabled }) => ({ name, disabled }))).toEqual([{ name: "Submit", disabled: true }, { name: "Close", disabled: undefined }]);
  });

  it("names each node by a ref a click finds it by, with the DOM node it stands for", () => {
    const read = outline(tree(["RootWebArea", null, [["button", "Previous"], ["button", "Next"]]]));
    const next_ = matching(read, "next");
    expect(next_).toHaveLength(1);
    expect(next_[0]).toMatchObject({ role: "button", name: "Next" });
    expect(read.nodes.find((node) => node.ref === next_[0]!.ref)?.backendNodeId).toBeTypeOf("number");
  });
  it("calls a dialog by its name, or by its nearest heading when it has none, never a heading of a dialog inside it", () => {
    const named = tree(["dialog", "Enter your PIN", [["heading", "Something else"]]]);
    expect(dialogLabel(named, named[0]!)).toBe("Enter your PIN");
    const unnamed = tree(["dialog", "", [["button", "Close"], ["generic", null, [["generic", null, [["heading", "Deeper heading"]]], ["heading", "Enter your PIN to restore your chats"]]], ["textbox", "PIN"]]]);
    expect(dialogLabel(unnamed, unnamed[0]!)).toBe("Enter your PIN to restore your chats");
    const nested = tree(["dialog", null, [["dialog", null, [["heading", "Inner dialog's heading"]]], ["button", "Close"]]]);
    expect(dialogLabel(nested, nested[0]!)).toBeNull();
    const ignoredHeading = tree(["dialog", null, [["heading", "Not shown", [], { ignored: true }]]]);
    expect(dialogLabel(ignoredHeading, ignoredHeading[0]!)).toBeNull();
  });

  it("writes a box a login was typed into without the text under it, the box itself still there", () => {
    const nodes = tree(["RootWebArea", null, [["dialog", "Enter your PIN", [["textbox", "PIN", [["generic", null, [["StaticText", "4821"]]]]], ["textbox", "Note", [["StaticText", "made-up note"]]], ["button", "Continue"]]]]]);
    const pin = nodes.find((node) => node.name?.value === "PIN")!.backendDOMNodeId!;
    const read = outline(nodes, new Set([pin]));
    expect(read.text).not.toContain("4821");
    expect(read.nodes.map((node) => node.name)).not.toContain("4821");
    expect(read.text).toContain('textbox "PIN"');
    expect(read.text).toContain("made-up note");
    expect(outline(nodes).text).toContain("4821");
  });
});
