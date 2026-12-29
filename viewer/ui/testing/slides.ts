// The slides of an order's items (useSlide, sortable.tsx) as a test needs them: standing still while it looks, and
// ended when it says. A real browser plays them, so a slow run would find one over; jsdom plays none.

import { act } from "@testing-library/react";
import { SIMULATED_PAGE } from "./setup.ts";

const hold = (event: TransitionEvent) => {
  for (const slide of (event.target as Element).getAnimations()) slide.pause();
};

/** Holds each slide where it begins, from now on. Gives back what lets the later ones run. */
export function holdSlides(): () => void {
  document.addEventListener("transitionrun", hold);
  return () => document.removeEventListener("transitionrun", hold);
}

/** Ends the slide of `el`: its own `transitionend`, or the event a browser would send where none is played. */
export async function endSlide(el: HTMLElement): Promise<void> {
  if (SIMULATED_PAGE) return void el.dispatchEvent(Object.assign(new Event("transitionend"), { propertyName: "translate" }));
  const ended = new Promise((done) => el.addEventListener("transitionend", done, { once: true }));
  for (const slide of el.getAnimations()) slide.finish();
  await act(() => ended.then(() => undefined));
}

/** A skin with no motion for the order's slides and the links' mark, as jsdom has none. Gives back what takes it off. */
export function noMotion(): () => void {
  const { style } = document.documentElement;
  const tokens = ["--c-dur-settle", "--c-dur-mark", "--c-mark-lag"];
  for (const token of tokens) style.setProperty(token, "0s");
  return () => {
    for (const token of tokens) style.removeProperty(token);
  };
}
