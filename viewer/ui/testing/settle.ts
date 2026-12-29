// The wait for what the library does after a change, counted in its timers and frames and never in milliseconds: a busy
// browser keeps its timers' time but draws its frames late, so a wait of 40 ms can end before the frame a drag moves on
// or a note is placed in. What the library puts off by a time of its own (a hover's delay, the words read out) is
// waited for with `waitFor`.

import { act } from "@testing-library/react";
import { settle as settled } from "@ui-sdk/core/testing";

/** Waits out a turn of the page's timers and two frames, however late they come; React has then drawn what they changed. */
export const settle = () => act(settled);
