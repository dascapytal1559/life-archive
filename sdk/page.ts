// What a module's own page imports of the core (sdk/server.ts's `page`: friend map's page at /life-archive/pages/friend-map/,
// an app of its own with its own index.html and React, framed by the console): the seam's controls, every one of them
// (viewer/ui/; docs/skins.md's "The seam"; each file's top comment is its contract), with the rule for a page's own keys
// and the focus handed on, and the skin's reader for a view that paints in code (viewer/skin/read.ts; docs/skins.md's
// "Drawn views"). Nothing else: nothing here reaches the console's registry, its API or a module (sdk/viewer.ts does:
// its ApiError brings viewer/api.ts, which finds every module's viewer.tsx), so a page that imports one control here
// draws in the seam and the reader alone. sdk.test.ts holds that, and holds a module's page to this file, sdk/wire.ts
// and sdk/demo.ts.
//
// Every seam stylesheet comes with this file (a stylesheet imported is never shaken out): each styles its own named
// parts alone, so none reaches an element of the page's.

// The skin's tokens for a view that paints in code: its colours resolved to sRGB where its element sits, handed on as a
// map, a canvas or a shader takes them, and read again as the look or the skin changes.
export {
  css,
  mix,
  numberOf,
  paletteKey,
  parseColour,
  readColours,
  readNumbers,
  readValues,
  unit,
  useColours,
  useNumbers,
  useValues,
  watchSkin,
  withAlpha,
  wrongToken,
  type Colour,
  type Numbers,
  type Palette,
  type Values,
} from "../viewer/skin/read.ts";

// A page's own button, answering a press with the seam's feel.
export { Button } from "../viewer/ui/button.tsx";
// A few words that open what they name in place under them, and close it again (1.6.0).
export { Disclosure } from "../viewer/ui/disclosure.tsx";
// Layers over the page: a panel beside a button, a sheet at its side, a dialog over it, a question to answer first.
export { openerOf, Popover } from "../viewer/ui/popover.tsx";
export { Sheet, useSheetSide } from "../viewer/ui/sheet.tsx";
export { Dialog } from "../viewer/ui/dialog.tsx";
export { Confirm } from "../viewer/ui/confirm.tsx";
export { CommandList, type CommandEntry } from "../viewer/ui/command.tsx";
// One tab stop for a set of like things, the arrows inside it.
export { Toolbar, ToolbarButton, ToolbarField, useToolbar, type DataAttributes, type ToolbarHandle } from "../viewer/ui/toolbar.tsx";
export { Segmented, type Segment } from "../viewer/ui/segmented.tsx";
export { Slider } from "../viewer/ui/slider.tsx";
export { Stop, Stops, useStops, type StopsHandle } from "../viewer/ui/stops.tsx";
export { GridRow, GridRows, useGridRows, type GridRowsHandle } from "../viewer/ui/grid.tsx";
export { Links, type LinkEntry } from "../viewer/ui/links.tsx";
export { hintOf, Sortable, SortableItem, useSortable, type SortableHandle, type SortableProps, type SortableItemProps } from "../viewer/ui/sortable.tsx";
// A row longer than its box, scrolling sideways with its edges faded.
export { Strip } from "../viewer/ui/strip.tsx";
// The edge a pane is made wider or narrower by, in pixels.
export { ResizeHandle, type ResizeBounds, type ResizeSteps } from "../viewer/ui/resize.tsx";
// Choosing: from a list, a menu, a set of chips; a number, a text with suggestions.
export { PickList, type PickOption } from "../viewer/ui/pick.tsx";
export { Menu, type MenuChoice, type MenuGroup, type MenuTicks } from "../viewer/ui/menu.tsx";
export { Choice, type ChoiceOption } from "../viewer/ui/choice.tsx";
export { ChipsPicker, type ChipOption } from "../viewer/ui/chips.tsx";
export { NumberField } from "../viewer/ui/number.tsx";
export { SuggestField } from "../viewer/ui/suggest.tsx";
export { Finder, type FinderOption } from "../viewer/ui/find.tsx";
// A short note on a thing, for the pointer, the focus and a tap; and one for the pointer alone.
export { PointerTip, Tip, usePointerTip, type PointerTipHandle, type TipPoint } from "../viewer/ui/tip.tsx";
// A page's own page-wide keys give way to a control's and a layer's (pageKey); a press that takes its own control off
// the page hands the focus on (useRefocus).
export { pageKey } from "../viewer/ui/pageKey.ts";
export { useRefocus, type Refocus } from "../viewer/ui/refocus.ts";
