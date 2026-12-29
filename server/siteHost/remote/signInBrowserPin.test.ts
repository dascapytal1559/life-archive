// The sign-in loop (signIn.ts) as it runs live (signInBrowser.test.ts says how), on a PIN's dialog (Messenger's: one
// see-through box over six circles, or a box a digit): the PIN typed only into the one shown dialog its seal names, and
// at most once. A real browser and made-up pages (server/fixtures/madeUpSignIn.ts).

import { afterAll, beforeAll, describe, expect } from "vitest";
import type { NoHeadlessBrowser } from "../../fixtures/headlessBrowser.ts";
import { inLab, PIN, type SignInLab, signInLab, SOON, TIMES } from "../../fixtures/signInLab.ts";

let lab: SignInLab | NoHeadlessBrowser | undefined;
const page = inLab(() => lab);

beforeAll(async () => {
  lab = await signInLab();
}, 60_000);
afterAll(() => (lab && "close" in lab ? lab.close() : undefined));

describe("a PIN's dialog", () => {
  page("the PIN goes into the see-through box that a click at its place reaches, which sends itself", async ({ open, tab, pin, received, site }) => {
    await open("shape=pin");
    expect(await tab.login(pin(), TIMES)).toEqual({ status: "accepted", page: `${site.origin}/i/flow/login`, typed: ["pin"], typedOn: [`${site.origin}/i/flow/login`], why: "the page took the PIN and asks nothing more" });
    expect(received()).toEqual([{ what: "pin", value: PIN }]);
  });

  page("a box that does not send itself is sent with Enter, once", async ({ open, tab, pin, received }) => {
    await open("shape=pin&selfsend=0");
    expect(await tab.login(pin(), TIMES)).toMatchObject({ status: "accepted", typed: ["pin"] });
    expect(received()).toEqual([{ what: "pin", value: PIN }]);
  });

  page("a box a digit takes the PIN a digit each", async ({ open, tab, pin, received }) => {
    await open("shape=pin-row");
    expect(await tab.login(pin(), TIMES)).toMatchObject({ status: "accepted", typed: ["pin"] });
    expect(received()).toEqual([{ what: "pin", value: PIN }]);
  });

  page("a wrong PIN is typed once: a stop with the dialog's words, its box left empty", async ({ open, tab, pin, received, values }) => {
    // The refusal gives back the same box at once (check=0), faster than a look: only the dialog's words say it answered,
    // and the dialog changing no more after them is the stop (a short deadline).
    await open("shape=pin&wrong=1&check=0");
    const answer = await tab.login(pin(), { ...TIMES, stepMs: SOON.stepMs });
    expect(answer).toMatchObject({ status: "stopped", typed: ["pin"], why: "the page asks for the PIN again after the PIN was sent (not accepted?): it is never typed twice" });
    expect(answer.shows).toContain('it says "That PIN is not right."');
    expect(JSON.stringify(answer)).not.toContain(PIN);
    expect(received()).toEqual([{ what: "pin", value: PIN }]);
    expect((await values()).PIN).toBe("");
  });

  page("is never typed into a see-through box something else covers", async ({ open, tab, pin, received, values }) => {
    await open("shape=pin&covered=1");
    expect(await tab.login(pin(), { ...TIMES, ...SOON })).toMatchObject({ status: "stopped", typed: [], why: "the page stayed busy: its dialog's boxes are there, but none a person could type into now" });
    expect(received()).toEqual([]);
    expect((await values()).PIN).toBe("");
  });

  page("is typed into no other dialog or box: a page without its dialog is a stop", async ({ open, tab, pin, received }) => {
    await open("shape=dialog");
    expect(await tab.login(pin(), { ...TIMES, ...SOON })).toMatchObject({ status: "stopped", typed: [], why: "the page shows no sign-in box: no shown dialog is named or headed like the one its PIN is for" });
    expect(received()).toEqual([]);
  });
});
