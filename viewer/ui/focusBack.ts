// Where the focus goes back to when a dialog, sheet or confirmation closes and the element that had the focus before
// it opened (or was last focused beside it) has been redrawn or removed while the layer was open (docs/skins.md).
//
// Each collection primitive in the seam (GridRows, Stops, Sortable, Links) registers a capture function on its root
// element: when useFocusBack remembers an element inside that container, the container captures its logical identity
// (a row's item key and place, a stop's key and neighbours) and reuses its own recovery to find the redrawn element
// under the same key or a sensible neighbour inside the container. When no container claims the element (or the
// container has no focusable control left), useFocusBack falls back through the caller's own fallback (Confirm's
// focusAfter) and then to a tabbable control in the closest still-connected ancestor, so focus is never left on nothing.

/** How a seam container recovers focus for an element remembered before a redraw or removal. */
export interface FocusBackTarget {
  /** The redrawn element for the same logical item, if it is still drawn. */
  same?: () => HTMLElement | null;
  /** A sensible neighbour (or control) inside the container when the item itself is no longer drawn. */
  neighbour: () => HTMLElement | null;
}

type Capture = (el: HTMLElement) => FocusBackTarget | null;

/** A step in the remembered element's ancestor chain at capture time, for fallback when no container claims it. */
interface Step {
  node: Element;
  next: Element | null;
  previous: Element | null;
}

/** A remembered focus target: the element itself, its owning container's recovery (if any), and its ancestor chain. */
export interface RememberedFocus {
  el: HTMLElement;
  owner: FocusBackTarget | null;
  ancestors: Step[];
}

const owners = new WeakMap<Element, Capture>();

/** Registers `capture` on a container's root element; returns its cleanup. */
export function registerFocusBack(root: Element, capture: Capture): () => void {
  owners.set(root, capture);
  return () => {
    if (owners.get(root) === capture) owners.delete(root);
  };
}

/** Finds the nearest surviving neighbour of `key` in `order` (after first, then before), else the item in its place. */
export function nearestByKey(items: readonly { key: string; el: HTMLElement }[], key: string, order: readonly string[]): HTMLElement | null {
  const byKey = new Map(items.map((item) => [item.key, item.el]));
  const at = order.indexOf(key);
  for (let away = 1; at !== -1 && away < order.length; away++) {
    const near = [order[at + away], order[at - away]].find((k) => k !== undefined && byKey.has(k));
    if (near !== undefined) return byKey.get(near) ?? null;
  }
  return (items[Math.max(0, at)] ?? items.at(-1))?.el ?? null;
}

/** Registers focus-back recovery for a keyed roving container (Stops, Sortable, Links) whose items are returned by `drawn`. */
export function registerRovingFocusBack(root: Element, drawn: () => readonly { key: string; el: HTMLElement }[]): () => void {
  return registerFocusBack(root, (target) => {
    const items = drawn();
    const matched = items.find((item) => item.el.contains(target));
    if (!matched) return null;
    const order = items.map((item) => item.key);
    return {
      same: () => (root.isConnected ? drawn().find((item) => item.key === matched.key)?.el ?? null : null),
      neighbour: () => (root.isConnected ? nearestByKey(drawn(), matched.key, order) : null),
    };
  });
}

const TABBABLE = [
  "a[href]",
  "button:not(:disabled)",
  'input:not(:disabled):not([type="hidden"])',
  "select:not(:disabled)",
  "textarea:not(:disabled)",
  "summary",
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable]:not([contenteditable="false"])',
].join(",");

/** Whether `el` is on the page, not inside `exclude`, not disabled, hidden or inert. */
function canFocusBack(el: HTMLElement | null | undefined, exclude: HTMLElement | null): el is HTMLElement {
  if (!el || !el.isConnected || exclude?.contains(el)) return false;
  if (el.matches(":disabled") || el.closest('[hidden],[aria-hidden="true"]')) return false;
  for (let at: Element | null = el; at; at = at.parentElement) {
    if ((at as HTMLElement).inert === true || at.hasAttribute("inert")) return false;
  }
  return typeof el.checkVisibility !== "function" || el.checkVisibility();
}

/** Whether `el` can be reached by Tab (tabIndex >= 0) and take focus back. */
const isTabbable = (el: HTMLElement, exclude: HTMLElement | null): boolean => el.tabIndex >= 0 && canFocusBack(el, exclude);

/** The first tabbable element inside `root` (or `root` itself), excluding anything inside `exclude`. */
export function firstTabbable(root: Element, exclude: HTMLElement | null = null): HTMLElement | null {
  if (root instanceof HTMLElement && isTabbable(root, exclude)) return root;
  for (const el of root.querySelectorAll<HTMLElement>(TABBABLE)) {
    if (isTabbable(el, exclude)) return el;
  }
  return null;
}

/** The last tabbable element inside `root` (or `root` itself), excluding anything inside `exclude`. */
function lastTabbable(root: Element, exclude: HTMLElement | null): HTMLElement | null {
  const list = [...root.querySelectorAll<HTMLElement>(TABBABLE)];
  for (let i = list.length - 1; i >= 0; i--) {
    if (isTabbable(list[i], exclude)) return list[i];
  }
  return root instanceof HTMLElement && isTabbable(root, exclude) ? root : null;
}

/** Captures `el`, its owning seam container's recovery (if any), and its ancestor chain while `el` is connected. */
export function rememberFocusBack(el: HTMLElement | null): RememberedFocus | null {
  if (!el) return null;
  let owner: FocusBackTarget | null = null;
  for (let at: Element | null = el; at; at = at.parentElement) {
    const capture = owners.get(at);
    if (!capture) continue;
    owner = capture(el);
    if (owner) break;
  }
  const ancestors: Step[] = [];
  for (let at: Element | null = el; at && at !== el.ownerDocument.body && at !== el.ownerDocument.documentElement; at = at.parentElement) {
    ancestors.push({ node: at, next: at.nextElementSibling, previous: at.previousElementSibling });
  }
  return { el, owner, ancestors };
}

/** Walks up the captured ancestor chain to find a sensible tabbable element in the closest still-connected container. */
function fromAncestors(ancestors: readonly Step[], exclude: HTMLElement | null): HTMLElement | null {
  let index = ancestors.findIndex((step, i) => !step.node.isConnected && ancestors[i + 1]?.node.isConnected);
  if (index === -1 && ancestors.length > 1 && ancestors[1].node.isConnected) index = 0;
  if (index === -1) return null;
  const { next, previous } = ancestors[index];
  const parent = ancestors[index + 1].node;
  if (next?.isConnected && next.parentNode === parent) {
    const found = firstTabbable(next, exclude);
    if (found) return found;
  }
  if (previous?.isConnected && previous.parentNode === parent) {
    const found = lastTabbable(previous, exclude);
    if (found) return found;
  }
  for (let i = index + 1; i < ancestors.length; i++) {
    const container = ancestors[i].node;
    if (!container.isConnected) continue;
    const found = firstTabbable(container, exclude);
    if (found) return found;
  }
  return null;
}

/**
 * Resolves where focus returns when a layer closes:
 * 1. The remembered element itself, if still connected and usable.
 * 2. The redrawn element for the same logical item in its seam container (`owner.same`).
 * 3. The caller's explicit fallback (`fallback`, e.g. Confirm's `focusAfter`).
 * 4. A sensible neighbour or control inside its seam container (`owner.neighbour`).
 * 5. A tabbable neighbour or control inside its closest still-connected ancestor.
 */
export function resolveFocusBack(saved: RememberedFocus | null, exclude: HTMLElement | null, fallback?: () => HTMLElement | null): HTMLElement | null {
  if (!saved) {
    const given = fallback?.();
    return canFocusBack(given, exclude) ? given : null;
  }
  if (canFocusBack(saved.el, exclude)) return saved.el;
  const same = saved.owner?.same?.();
  if (canFocusBack(same, exclude)) return same;
  const given = fallback?.();
  if (canFocusBack(given, exclude)) return given;
  const near = saved.owner?.neighbour();
  if (canFocusBack(near, exclude)) return near;
  return fromAncestors(saved.ancestors, exclude);
}
