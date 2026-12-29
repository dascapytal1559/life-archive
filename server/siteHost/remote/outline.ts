// A page as the site host's browser shows it, written from Chrome's accessibility tree (CDP's
// Accessibility.getFullAXTree) as a semantic outline: one node a line, two spaces deeper for each level, its role and
// its name, `- link "View profile" [focusable=true]`. It is the shape Cua's driver writes its `semantic_v2` outline in,
// so a module reads a page the same way from either host (modules/inspirations/server/visits/page.ts). The tree shows a
// password box's value masked and never the page's source: a reading of what is on screen, nothing more. A box the
// bridge typed a login into is written without what is under it, its value's text.
//
// Pure, and in plain TypeScript with no import, as it runs inside the site host's container (session.ts) and in the
// tests on this Mac alike.

/** One node of CDP's Accessibility.getFullAXTree, as much of it as the outline reads. */
export interface AxNode {
  readonly nodeId: string;
  readonly parentId?: string;
  readonly ignored?: boolean;
  readonly role?: { readonly value?: unknown };
  readonly name?: { readonly value?: unknown };
  readonly properties?: ReadonlyArray<{ readonly name: string; readonly value?: { readonly value?: unknown } }>;
  readonly childIds?: readonly string[];
  readonly backendDOMNodeId?: number;
}

/** A node the outline wrote, with the ref a click names it by and the DOM node it stands for. */
export interface OutlineRef {
  readonly ref: string;
  readonly role: string;
  readonly name: string | null;
  readonly depth: number;
  readonly backendNodeId: number | null;
  /** A link's address, as the tree gives it. */
  readonly url?: string;
  /** A checkbox's or switch's state. */
  readonly checked?: boolean;
  /** Set when the control is disabled: shown, but not to be pressed. */
  readonly disabled?: true;
}

/** An outline: its text, and every node in it, in order. */
export interface Outline {
  readonly text: string;
  readonly nodes: readonly OutlineRef[];
  /** Whether it stopped at MAX_NODES before the page's end. */
  readonly cut: boolean;
}

/**
 * Roles never written: the tree's own root, nodes that are only there for layout (`none`), and the boxes a text is laid
 * out in (InlineTextBox, the text's own node, StaticText, says it). Their children are written in their place.
 */
const PASSED_OVER: ReadonlySet<string> = new Set(["rootwebarea", "none", "inlinetextbox", "ignored"]);

/** The most nodes an outline holds: a long page is cut there (and says so), as a module reads only its top. */
export const MAX_NODES = 5000;

/** A role as the outline writes it: Chrome's, lower case ("StaticText" is "statictext"). */
const roleOf = (node: AxNode): string => (typeof node.role?.value === "string" ? node.role.value.toLowerCase() : "unknown");

/** A node's name, its spaces run together; null when it has none. */
function nameOf(node: AxNode): string | null {
  const value = node.name?.value;
  if (typeof value !== "string") return null;
  const name = value.replace(/\s+/g, " ").trim();
  return name || null;
}

const property = (node: AxNode, name: string): unknown => node.properties?.find((p) => p.name === name)?.value?.value;
const focusable = (node: AxNode): boolean => property(node, "focusable") === true;
/** What the outline tells of a node beyond its role and name, when the tree gives it. */
type Extras = Pick<OutlineRef, "url" | "checked" | "disabled">;

/** A link's address, a box's state, and whether a control is disabled, when the tree gives them. */
function extras(node: AxNode): Extras {
  const url = property(node, "url");
  const checked = property(node, "checked");
  return {
    ...(typeof url === "string" && url ? { url } : {}),
    ...(checked === "true" || checked === true ? { checked: true } : checked === "false" || checked === false ? { checked: false } : {}),
    ...(property(node, "disabled") === true ? { disabled: true as const } : {}),
  };
}

/** The outline of `nodes` (getFullAXTree's, any order), from its root down; the boxes of `typed` (DOM nodes, by backend id) without their children. */
export function outline(nodes: readonly AxNode[], typed: ReadonlySet<number> = new Set()): Outline {
  const byId = new Map(nodes.map((node) => [node.nodeId, node]));
  const root = nodes.find((node) => node.parentId === undefined || !byId.has(node.parentId));
  const found: Array<{ role: string; name: string | null; depth: number; focusable: boolean; backendNodeId: number | null; extra: Extras }> = [];
  const seen = new Set<string>();
  // Depth first, by a stack, so a deep page cannot run the call stack out.
  // `above` is the name of the node written just above it (its parent in the outline), when it has one.
  const stack: Array<{ id: string; depth: number; above: string | null }> = root ? [{ id: root.nodeId, depth: 0, above: null }] : [];
  while (stack.length > 0) {
    const { id, depth, above } = stack.pop()!;
    const node = byId.get(id);
    if (!node || seen.has(id)) continue;
    seen.add(id);
    const role = roleOf(node);
    const name = nameOf(node);
    // A text that only says its parent's name again (a link's own words, `link "@riley"` holding `statictext "@riley"`)
    // is left out, as Cua's outline leaves it: a reader would take those words twice.
    const repeats = role === "statictext" && name !== null && name === above;
    const shown = !(node.ignored || PASSED_OVER.has(role) || repeats);
    if (shown) found.push({ role, name, depth, focusable: focusable(node), backendNodeId: node.backendDOMNodeId ?? null, extra: extras(node) });
    const children = node.backendDOMNodeId !== undefined && typed.has(node.backendDOMNodeId) ? [] : (node.childIds ?? []);
    for (let i = children.length - 1; i >= 0; i--) stack.push({ id: children[i]!, depth: shown ? depth + 1 : depth, above: shown ? name : above });
  }
  // A `generic` with no name and nothing written under it says nothing: a layout box. From the end back, so a box whose
  // only children were such boxes goes too (a node's first kept follower is its child exactly when it is deeper).
  const kept: typeof found = [];
  let followerDepth = -1;
  for (let i = found.length - 1; i >= 0; i--) {
    const node = found[i]!;
    if (node.role === "generic" && node.name === null && followerDepth <= node.depth) continue;
    kept.push(node);
    followerDepth = node.depth;
  }
  kept.reverse();
  const cut = kept.length > MAX_NODES;
  const written: OutlineRef[] = kept.slice(0, MAX_NODES).map((node, i) => ({ ref: `e${i + 1}`, role: node.role, name: node.name, depth: node.depth, backendNodeId: node.backendNodeId, ...node.extra }));
  const text = kept
    .slice(0, MAX_NODES)
    .map((node) => `${"  ".repeat(node.depth)}- ${node.role}${node.name === null ? "" : ` ${JSON.stringify(node.name)}`}${node.focusable ? " [focusable=true]" : ""}`)
    .join("\n");
  return { text, nodes: written, cut };
}

/** The roles a click or a form is made of: what a look lists as refs when it is asked for all of them. */
const ACTIONABLE: ReadonlySet<string> = new Set(["link", "button", "checkbox", "switch", "radio", "textbox", "searchbox", "combobox", "listbox", "option", "menuitem", "tab"]);

/** Every node of `read` a click or a form is made of, in order. */
export const actionable = (read: Outline): OutlineRef[] => read.nodes.filter((node) => ACTIONABLE.has(node.role));

/** The nodes of `read` whose name holds `query` (any case), or whose role is it: what a click is looked for among. */
export function matching(read: Outline, query: string): OutlineRef[] {
  const wanted = query.toLowerCase();
  return read.nodes.filter((node) => node.role === wanted || (node.name !== null && node.name.toLowerCase().includes(wanted)));
}

/**
 * What the dialog `dialog` of `nodes` is called: its own name, or, when it has none (Facebook's PIN box is a dialog
 * named by nothing), the name of its first heading, the nearest first, never one in a dialog inside it.
 */
export function dialogLabel(nodes: readonly AxNode[], dialog: AxNode): string | null {
  const nameOf = (node: AxNode) => (typeof node.name?.value === "string" ? node.name.value.trim() : "");
  if (nameOf(dialog)) return nameOf(dialog);
  const byId = new Map(nodes.map((node) => [node.nodeId, node]));
  const queue = [...(dialog.childIds ?? [])];
  while (queue.length > 0) {
    const node = byId.get(queue.shift()!);
    if (!node) continue;
    const role = String(node.role?.value);
    if (role === "dialog" || role === "alertdialog") continue;
    if (!node.ignored && role === "heading" && nameOf(node)) return nameOf(node);
    queue.push(...(node.childIds ?? []));
  }
  return null;
}
