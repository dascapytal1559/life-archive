// The Events calendar's kinds as the page draws them (kindView.ts): each loaded module's viewer.tsx's `calendar`, in
// their `order` (kinds.ts's calendarKinds; viewer/modules.ts's moduleViewers, read when asked: it throws while the
// viewers still load). The core declares none. A kind is one module's: the registry leaves out whole a module whose
// page half declares a kind an earlier module does (claims.ts), so calendarKinds' "the first is kept" never comes to
// that here. Each kind reads only its own module's day rows (its week row and day panel too). A kind's look is its
// module's own sheet, which loads with its viewer.tsx, before the console's, so its rules hold by their own weight,
// never by coming later.
//
// And whose people a kind's cards and a day row name, so a name leads where its module says (its page half's `person`,
// sdk/viewer.ts): a card's people are its kind's module's, a day row's its `module`'s, and a module that says nothing
// leaves its people's names plain words.

import { moduleViewers } from "../../modules.ts";
import type { PersonLink } from "../../VirtualTable.tsx";
import { calendarKinds } from "./kinds.ts";
import type { CalendarKindView } from "./kindView.ts";

/** The calendar's kinds on the page: each shown module's, in their `order`, each reading its own module's day rows alone (kinds.ts's calendarKinds). */
export function calendarKindViews(): CalendarKindView[] {
  return calendarKinds(moduleViewers().map((module) => ({ module: module.id, kinds: module.viewer?.calendar ?? [] })));
}

/** Where a person of module `module` leads, as its page half says; undefined for a module that says nothing, or is not loaded. */
export function personLinkOf(module: string): PersonLink | undefined {
  return moduleViewers().find((loaded) => loaded.id === module)?.viewer?.person;
}

/**
 * Where a person a card of kind `kind` names leads: its kind's module's word (the module that declared it first, as
 * the calendar keeps a kind declared twice); undefined for a kind no loaded module declares, or a module that says nothing.
 */
export function cardPersonLink(kind: string): PersonLink | undefined {
  const owner = moduleViewers().find((loaded) => loaded.viewer?.calendar?.some((declared) => declared.kind === kind));
  return owner ? personLinkOf(owner.id) : undefined;
}
