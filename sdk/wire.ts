// What both halves of a module import (sdk/server.ts is the server half's, sdk/viewer.ts the page half's): the
// addresses the page and the server agree on (viewer/wire.ts), which a module's own wire file builds its routes'
// addresses from (modules/health/wire.ts's HEALTH_API is moduleApi("health")), the console's addresses (Events' own
// among them, which friend-map's page sends its folded Table and Calendar on to), the
// archive's clock (src/time.ts), and the core's shapes and rules a
// module's page shows or writes by (a changeset, a connector's status, a tag as written). Nothing here runs anywhere in
// particular: no React, no Node, so a wire file imported by both halves stays importable by both.

export { API_BASE, CONTENT_API, MODULE_PAGES, moduleApi } from "../viewer/wire.ts";
/** A row's key in the calendar: what a module that keeps something of another's rows by their keys (a photo attached to one) holds it by. */
export type { EntryKey } from "../viewer/wire.ts";
export { consolePath } from "../viewer/console/address.ts";
export { CALENDAR_PATH, EVENTS_PATH } from "../viewer/console/eventsPaths.ts";
export { addDays, dayKey, dayStart, durationText, LOCALE, timeOfDay, wallClock } from "../src/time.ts";
// The shapes a change log answers (src/changeLog.ts) and a connector's status (src/connectorStatus.ts), which a module's
// page shows as its server half sends them, and a tag as it is written (src/tags.ts), which a page writes one as too.
export type { ChangeSurface, ChangesetInfo, FieldChange, PersonChange } from "../src/changeLog.ts";
export type { ConnectorStatus, LiveState } from "../src/connectorStatus.ts";
export { writtenTag } from "../src/tags.ts";
