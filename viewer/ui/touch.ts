// The seam's touch tiers (touch.css, docs/skins.md's "Touch"): how big the unseen area is that takes a finger's press
// for a control. Importing this brings the sheet, so each control that holds an area imports it and nothing else.

import "./touch.css";

/**
 * A rare action: its area is the skin's `--c-touch-small` each way (28 px) and never more, where a common action's is
 * `--c-touch` (44 px). Common is the default and is not said. Rare, by the first test that fits: nothing else is, if a
 * wrong tap costs more than one tap to undo, if it moves him through what he came for (a page, a tab, a view, back,
 * close, next and previous, a row or a card that opens), or if it is the page's main action or pressed again and again.
 * What is left is rare: an option or a filter set and left, a tip, a credit or a source's link, a second way to what a
 * full-size control on the same screen does, and editing or upkeep on a phone. Not sure: common.
 */
export type Touch = "rare";

/** The attribute a control says its tier with (`data-touch`), for a control of the seam's that takes `touch`. */
export const touchOf = (touch: Touch | undefined): { "data-touch"?: Touch } => (touch === undefined ? {} : { "data-touch": touch });
