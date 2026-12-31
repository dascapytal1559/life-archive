// What a page asks that only its owner can give (ownerAsks.ts), read from its words and frames. Intent: a page that waits
// for its owner with no box a sign-in answers (a tap, a puzzle, "was this you?", a code asked for in a frame) is a stop
// asked of them, never read as signed in; a tap needs no page, so a page that takes a code as well is not one; and a
// signed-in page's own words ask nothing. The words are made up, in the shapes such pages use.

import { expect, it } from "vitest";
import { ownersAsk } from "./ownerAsks.ts";

const asks = (text: string, frames: string[] = []) => ownersAsk({ text, frames });

it("tells a tap in the app, a code, a puzzle and an identity question apart", () => {
  expect(asks("Approve this sign-in\nOpen the Made-up app on your phone and tap Approve.")).toBe("app");
  expect(asks("Check your phone\nWe sent a notification to your device. Tap Yes to sign in.")).toBe("app");
  expect(asks("Enter the code we sent to your phone")).toBe("code");
  expect(asks("Approve the sign-in on your phone, or enter the 6-digit code from your app")).toBe("code");
  expect(asks("Was this you?\nSomeone signed in from a new device.\nNo\nYes, it was me")).toBe("check");
  expect(asks("Drag the slider to complete the puzzle")).toBe("puzzle");
  expect(asks("Sign in", ["https://www.google.com/recaptcha/api2/bframe?hl=en&k=made-up"])).toBe("puzzle");
});

it("asks nothing of the owner on a signed-in page, on a page with reCAPTCHA's badge alone, and on a long page that has such words in it", () => {
  expect(asks("Home\nSearch\nRiley Sample posted a photo")).toBeNull();
  expect(asks("Home", ["https://www.google.com/recaptcha/api2/anchor?ar=1&k=made-up&size=invisible"])).toBeNull();
  expect(asks(`Was this you? ${"A long page of other words. ".repeat(80)}`)).toBeNull();
});
