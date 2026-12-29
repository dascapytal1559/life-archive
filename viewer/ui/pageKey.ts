// The rule for a page's own page-wide keys (docs/skins.md): a page that listens for keys wherever the focus is (the
// calendar's ←→ and letters, the playback's Space, Photos' digits and Escape) hears a key only when no control and no
// layer has it. Every page's listener asks it first:
//
//   useEffect(() => {
//     const listen = (event: KeyboardEvent) => {
//       const key = pageKey(event);
//       if (key === "t") toToday();
//       else if (key === "Escape") closeCard();
//       else return;
//       event.preventDefault();
//     };
//     window.addEventListener("keydown", listen);
//     return () => window.removeEventListener("keydown", listen);
//   }, []);
//
// A key is not the page's when a control has used it (marked so: the arrows of a radio group, a toolbar or a set of
// stops, a letter a menu found an item by), when it is held with Command, Control or Alt, or when it is pressed in a
// field, the rail, a menu, a list or a tree, or in a layer over the page (a dialog, an alert dialog, a sheet, a popup),
// which takes its own keys, Escape first. A page whose keys belong to a dialog of its own (the playback's, inside its
// dialog) names an element of that dialog as `within`: keys pressed in that dialog are then the page's, and those in a
// layer opened over it are still not.
//
// It is the calendar's rule of before (CalendarView.tsx's calendarKey), made the seam's so every page holds to the same.

/** The fields and the rail: they take their own keys. */
const OWN_KEYS = "input, textarea, select, [contenteditable], nav";
/**
 * A list that finds an item by a letter typed (a menu, a list to pick from, a tree): UI SDK marks a letter used only
 * when it found an item by it, and leaves ←→ in a menu unmarked, so no key pressed in one is the page's.
 */
const TYPED_INTO = "[role=menu], [role=menubar], [role=listbox], [role=tree]";
/** A layer over the page: the seam draws each in the browser's top layer as a popover (a dialog too); a native dialog. */
const LAYERS = "[popover], [role=dialog], [role=alertdialog], dialog";

/**
 * The page's own name for a key pressed (a letter in lower case, else the key's name: "ArrowLeft", "Escape", " "), or
 * null when the key is not the page's. `within`: an element of the dialog the page's keys belong to, if they belong to
 * one. See the file's top.
 */
export function pageKey(event: KeyboardEvent, within?: Element | null): string | null {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return null;
  const target = event.target as Element | null;
  if (typeof target?.closest !== "function") return keyName(event);
  if (target.closest(`${OWN_KEYS}, ${TYPED_INTO}`)) return null;
  const layer = target.closest(LAYERS);
  if (layer && !(within && layer.contains(within))) return null;
  return keyName(event);
}

const keyName = (event: KeyboardEvent): string => (event.key.length === 1 ? event.key.toLowerCase() : event.key);
