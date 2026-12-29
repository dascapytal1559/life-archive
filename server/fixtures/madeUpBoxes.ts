// Made-up boxes of a made-up page, as the sign-in reader takes them (server/siteHost/remote/asks.ts's Seen): for the
// tests of the reader and of the sign-in loop that need no browser.

import type { Box, Dialog, Seen } from "../siteHost/remote/asks.ts";

let next = 100;

/** A box a person could type into, with an id of its own, unless `more` says otherwise. */
export const box = (more: Partial<Box> = {}): Box => ({ backend: next++, type: "text", name: "", id: "", autocomplete: [], label: "", maxlength: null, shown: true, focusable: true, disabled: false, readonly: false, inert: false, inFrame: false, form: null, dialogs: [], ...more });

/** A page of `boxes`, with its `dialogs` and how many frames. */
export const seen = (boxes: readonly Box[], dialogs: readonly Dialog[] = [], frames = 0): Seen => ({ boxes, dialogs, frames });
