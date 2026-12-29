// The SDK a module's page half imports, and nothing else of the core's (sdk.test.ts holds every module to it): how a
// module declares its aspects and views (defineViewer), the registry's own shapes (viewer/console/registry.ts), and the
// console's addresses, blocks, icons and look, the skin's tokens for a view that paints in code, the seam's controls (viewer/ui/: the sheet and the edge it comes from, the
// dialog, the confirmation, the segmented control, the toolbar, the stops, the tips, the rule for a page's own keys and
// the focus handed on). The page finds every module's viewer.tsx from the server's one list of modules
// (viewer/modules.ts, over server/modules/installed.ts: the checkout's modules/, and each module kept beside it), and a
// module names this file by the SDK's name, life-archive/sdk/viewer.ts (the path to it from a module under modules/,
// ../../sdk/viewer.ts, is still good).
//
// A module's view may sit under any aspect, its own or another's, the core's included: a view listing "events" among
// its aspects is a tab on the Events page, in the registry's order after the core's own. An aspect may add links, tabs
// that open a page elsewhere, and may bring a drawing of its own for its icon. What the module's server half tells its
// page (sdk/server.ts's `viewerSettings`: an address its settings hold, say) is moduleSettings(id) here.
//
// A module's tables are not drawn by its page: it declares them in its server half (sdk/server.ts's `tabs`, and `edits`
// for what of them can be changed), and the Events page's Tables lists, opens and edits every one. So nothing here draws
// a table; a module that keeps something in the browser beside its tables hears of each edit saved there (`saved`), and says how its tables are drawn in the list (`tableIcons`) and
// where a person of its own leads, wherever the core's pages show one by name (`person`).

import type { Aspect, View } from "../viewer/console/registry.ts";
import type { IconDrawing, IconName } from "../viewer/console/icons.tsx";
import { pageSettings } from "../viewer/pageSettings.ts";
import type { SavedEdit } from "../viewer/savedEdits.ts";
import type { CalendarKindView } from "../viewer/console/calendar/kindView.ts";
import type { RowContent } from "../viewer/rowContent.ts";
import type { PersonLink } from "../viewer/VirtualTable.tsx";
import type { Alongside } from "../viewer/alongside.tsx";

export type { Aspect, AspectLink, View } from "../viewer/console/registry.ts";
export type { SavedEdit } from "../viewer/savedEdits.ts";
export type { CalendarEvent, CalendarKind, DayNames, KindCards, KindOption, KindOptions, KindTotal } from "../viewer/console/calendar/kind.ts";
export type { CalendarKindView, DayPanelAt, DayPanelChip, KindDayPanel, KindWeekRow, PersonLinkOf, WeekCellAt } from "../viewer/console/calendar/kindView.ts";
export type { RowContent } from "../viewer/rowContent.ts";
// What a module draws beside a row of the calendar in its drawer, or beside a day (`alongside`, below); and the day's, for a
// module's own page that shows a day and lets the others draw beside it (the Journal's).
export { DayAlongside, type Alongside, type AlongsideDayAt, type AlongsideEntryAt } from "../viewer/alongside.tsx";
export type { EntryKey } from "../viewer/wire.ts";
// Where a person's name leads, as a module says it of its own people (`person` below): how to open them, and the words
// for it in a name's title.
export type { PersonLink } from "../viewer/VirtualTable.tsx";
// The frame a module's row content is drawn in (viewer/contentFrame.tsx, a file of its own so a module's drawing loads
// it alone, never the core's chat): the dialog over the page with its title, its first page's wait, its error and its
// earlier and later pages, and the pages read one at a time, a read a press; and how many turns or messages the core's
// content routes give a page (CONVERSATION_PAGE), which a drawing that reads its own pages steps by.
export { ContentDialog, useContentPages, type ContentBusy, type ContentDialogProps, type ContentMore, type ContentPages } from "../viewer/contentFrame.tsx";
export { CONVERSATION_PAGE } from "../viewer/wire.ts";
export { consolePath } from "../viewer/console/address.ts";
// Opens a console address in place, a step the browser's Back returns from (a person's own place, `person` below).
export { openAddress } from "../viewer/console/address.ts";
export { IN_DEMO } from "../viewer/workspace.ts";
export { BarChart, Card, Facts, Kpi, Kpis, Table, type Bar, type Column } from "../viewer/console/blocks.tsx";
// How a page writes a value of its own as the blocks write theirs (docs/skins.md's "Numbers and words"): its digits in
// the number face, its words in the text face.
export { Figures } from "../viewer/console/figures.tsx";
export { Icon, type IconDrawing, type IconName } from "../viewer/console/icons.tsx";
export { LookContext, type Theme } from "../viewer/console/theme.ts";
// The skin's tokens for a view that paints in code (a canvas, a map, a scene; docs/skins.md's "Drawn views"): its
// colours resolved to sRGB where its element sits, handed on as a map, a canvas or a shader takes them, and read again
// as the look or the skin changes.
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
export { LOCALE, TIME_ZONE } from "../src/time.ts";
export { ApiError } from "../viewer/api.ts";
// The page's own GET of JSON at an absolute path, aborted by its signal, an answer that is not 200 thrown as an ApiError
// with the server's words, so a module's route's refusal reads as the core's do.
export { getUrl } from "../viewer/api.ts";
export { countText, dateText, lengthText, timeText } from "../viewer/format.ts";
// A calendar day in words as the Events calendar says it ("Tuesday 10 March 2026"), for a kind's words of a day; and a
// stretch of a day as it says one ("2:50 – 3:10 pm"), for a kind's panel's.
export { longDateText, rangeText } from "../viewer/console/calendar/dates.ts";
// A person's face on the Events calendar, in its look (calendar.css's .cal-face): their letters ("AS" for Ada Sample)
// and their tint, from their id, the same every time.
export { hueOf, initials } from "../viewer/console/calendar/calendar.ts";
// Whether the screen is a phone's, at the console's own break, followed as it changes (a kind's panel lays itself out by it).
export { useNarrow } from "../viewer/console/calendar/narrow.ts";
// A kind's day's summary in its row over the week, a stop of the week's that opens the day (rituals' "5/5"), in the
// calendar's look (calendar.css's .cal-wsum) and its kind's colour (cal-card--<kind>).
export { WeekSum } from "../viewer/console/calendar/WeekSum.tsx";
// The seam's controls (docs/skins.md's "The seam"; each file's top comment is its contract): a module's page takes its
// keyboard, focus and ARIA from them, never from the library behind them, and hand-writes no widget's role.
// A page's own button, answering a press with the seam's feel.
export { Button } from "../viewer/ui/button.tsx";
// A few words that open what they name in place under them, and close it again (1.6.0).
export { Disclosure } from "../viewer/ui/disclosure.tsx";
export { Sheet, useSheetSide } from "../viewer/ui/sheet.tsx";
export { Dialog } from "../viewer/ui/dialog.tsx";
export { Confirm } from "../viewer/ui/confirm.tsx";
export { Segmented, type Segment } from "../viewer/ui/segmented.tsx";
export { Toolbar, ToolbarButton, useToolbar, type DataAttributes, type ToolbarHandle } from "../viewer/ui/toolbar.tsx";
export { Stop, Stops, useStops, type StopsHandle } from "../viewer/ui/stops.tsx";
// A row longer than its box, scrolling sideways with its edges faded.
export { Strip } from "../viewer/ui/strip.tsx";
export { PointerTip, Tip, usePointerTip, type PointerTipHandle, type TipPoint } from "../viewer/ui/tip.tsx";
// A page's own page-wide keys give way to a control's and a layer's (pageKey); a press that takes its own control off
// the page hands the focus on (useRefocus).
export { pageKey } from "../viewer/ui/pageKey.ts";
export { useRefocus, type Refocus } from "../viewer/ui/refocus.ts";
// The archive's basemap (viewer/maps/; 2.2.0): MapLibre, loaded the first time a map is drawn, and Protomaps' style for a
// region's map kept on this Mac, at the addresses the page's own route serves its tiles and fonts from, in the skin's
// basemap tokens (viewer/maps/basemap.tokens.css), read where the map sits and again as the look or the skin changes.
export { loadMapLibre } from "../viewer/maps/maplibre.ts";
export {
  basemapStyle,
  MAP_COLOURS,
  MAP_CREDIT,
  MAP_CREDIT_URL,
  MAP_VALUES,
  mapFlavour,
  mapPaletteKey,
  mapPaletteOf,
  readMapPalette,
  useMapPalette,
  type BasemapSource,
  type MapColour,
  type MapPalette,
} from "../viewer/maps/basemap.ts";

/** What a module's viewer.tsx declares, as its default export, through defineViewer. */
export interface ViewerDefinition {
  /** Its aspects: each a place in the rail, with at least one view under it. */
  readonly aspects: readonly Aspect[];
  /** Its views: each under one or more aspects, its own or any other's. */
  readonly views: readonly View[];
  /**
   * Told of each field edit saved on the Events page's Tables, any table's, once it is made, an undo among them (not an
   * add or a delete; viewer/savedEdits.ts): for what the module keeps in the browser that follows its rows.
   */
  readonly saved?: (edit: SavedEdit) => void;
  /**
   * The kinds of event it adds to the Events calendar (viewer/console/calendar/kindView.ts): each its chip, how its
   * table's rows become cards and where they are drawn, what it counts of the calendar's day rows, and its row over the
   * week's lanes. The calendar lists them with the core's own by their `order` (the smaller first; a kind with none
   * after every kind that has one, the core's then the modules' in the modules' order).
   */
  readonly calendar?: readonly CalendarKindView[];
  /**
   * What draws the content behind its tables' rows (viewer/rowContent.ts), opened from a row's drawer when its reader
   * asks: one for each table of its whose rows have more behind them than plain text.
   */
  readonly content?: readonly RowContent[];
  /**
   * Where a person of its own leads, by its own id for them: the people its tables' rows, its calendar kinds' cards and
   * its day rows name, wherever the core's pages show one by name (the Events calendar's card drawers, and what a kind
   * draws of a day row's people: kindView.ts's personLink). Left out, their names are plain words there.
   */
  readonly person?: PersonLink;
  /**
   * Its tables' icons in Events' Tables, by each table's kind, for a table no calendar kind of the same key gives one
   * (friend map's People). Left out, a table is drawn by its calendar kind's icon, else a sheet.
   */
  readonly tableIcons?: Readonly<Record<string, IconName | IconDrawing>>;
  /**
   * What it draws beside what the rest of the archive shows (viewer/alongside.tsx): under a row's fields in its drawer, for
   * a row of the calendar, any module's, by its key there (`entry`); and under a day, on the Events calendar's day and on
   * a page that shows a day and asks for it (DayAlongside: the Journal's), the page naming itself (`day`). Each draws nothing
   * where it has nothing to show; one that throws is left out alone. Photos attached to an entry or a day, say.
   */
  readonly alongside?: Alongside;
}

/** What the module `id`'s server half told its page as the console opened (its `viewerSettings`), as it was sent; undefined when it told nothing. */
export function moduleSettings(id: string): unknown {
  // A server older than the page (one still running while new code is served) tells no module's settings at all.
  return pageSettings().moduleSettings?.[id];
}

/** A module's page declaration: `export default defineViewer({...})` in its viewer.tsx. */
export function defineViewer(definition: ViewerDefinition): ViewerDefinition {
  return definition;
}
