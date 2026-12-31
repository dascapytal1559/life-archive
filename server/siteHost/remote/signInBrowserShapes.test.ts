// The sign-in loop (signIn.ts) as it runs live, on the other shapes sites give a password's sign-in (signInBrowser.test.ts
// has the username-first one, and says how these run): a username and password together, a password alone, and a
// dialog that asks for the password again over a page with boxes of its own (Meta's, its box in no form). A real
// browser and made-up pages (server/fixtures/madeUpSignIn.ts).

import { afterAll, beforeAll, describe, expect, vi } from "vitest";
import type { NoHeadlessBrowser } from "../../fixtures/headlessBrowser.ts";
import { inLab, PASSWORD, type SignInLab, signInLab, SOON, TIMES, USERNAME } from "../../fixtures/signInLab.ts";

let lab: SignInLab | NoHeadlessBrowser | undefined;
const page = inLab(() => lab);

beforeAll(async () => {
  lab = await signInLab();
}, 60_000);
afterAll(() => (lab && "close" in lab ? lab.close() : undefined));

describe("a username and password together", () => {
  page("both are typed, into the form's own boxes and no other form's, and sent once", async ({ open, tab, password, received, site }) => {
    await open("shape=together");
    expect(await tab.login(password(), TIMES)).toEqual({ status: "accepted", page: `${site.origin}/i/flow/login`, after: `${site.origin}/home`, typed: ["username", "password"], typedOn: [`${site.origin}/i/flow/login`], why: "the page took the password and moved on" });
    expect(received()).toEqual([{ what: "username", value: USERNAME }, { what: "password", value: PASSWORD }]);
  });

  page("refused by the site, they are not typed again, and the password is taken out of its box", async ({ open, tab, password, received, values }) => {
    await open("shape=together&wrong=1");
    const answer = await tab.login(password(), { ...TIMES, alerts: "page" });
    expect(answer).toMatchObject({ status: "stopped", typed: ["username", "password"], why: "the page asks for the username and password again after the password was sent (not accepted?): it is never typed twice" });
    expect(answer.shows).toContain('it says "The email or password is incorrect."');
    expect(received().filter((one) => one.what === "password")).toHaveLength(1);
    expect(await values()).toMatchObject({ password: "", backup_email: "" });
  });
});

describe("a box laid out off the page", () => {
  page("is no box of the sign-in: the username goes into the form's own box", async ({ open, tab, password, received }) => {
    await open("shape=together&decoy=offscreen");
    expect(await tab.login(password(), TIMES)).toMatchObject({ status: "accepted", typed: ["username", "password"] });
    expect(received()).toEqual([{ what: "username", value: USERNAME }, { what: "password", value: PASSWORD }]);
  });
});

describe("a code its owner gives", () => {
  const DIGITS = "482913";
  /** The page opened and its boxes drawn, which it does a moment after. */
  const drawn = async ({ open, values }: SignInLab, query: string) => {
    await open(query);
    await vi.waitFor(async () => expect(await values()).not.toEqual({}), { timeout: 10_000 });
  };
  /** Asked before each thing done, letting `most` through. */
  const upTo = (most: number) => async () => {
    if (most-- <= 0) throw new Error("the stop is over");
  };

  page("goes no further once it may not: a stop that ends part-way leaves the rest untyped and nothing sent", async (here) => {
    await drawn(here, "shape=pin-row");
    await expect(here.tab.giveCode(DIGITS, upTo(2), null)).rejects.toThrow("the stop is over");
    expect(Object.values(await here.values()).join("")).toBe("48");
    await drawn(here, "shape=stop&stop=code");
    await expect(here.tab.giveCode(DIGITS, upTo(1), null)).rejects.toThrow("the stop is over");
    expect(await here.values()).toEqual({ "Verification code": DIGITS });
    expect(here.received()).toEqual([]);
  });

  page("is typed nowhere on a page with no box for it, whatever else of the page has the focus", async (here) => {
    await drawn(here, "shape=password-only");
    const { cdp, sessionId } = here.tab.devtools();
    await cdp.send("Runtime.evaluate", { expression: `document.getElementById("pw").focus()` }, sessionId);
    expect(await here.tab.giveCode(DIGITS, async () => {}, null)).toBe(false);
    expect((await here.values()).pw).toBe("");
    expect(here.received()).toEqual([]);
  });

  page("goes into the frame its owner chose alone: neither it nor its Enter follows the focus that moved while it was asked about", async (here) => {
    const { cdp, sessionId } = here.tab.devtools();
    const evaluate = async (expression: string) => ((await cdp.send("Runtime.evaluate", { expression, returnByValue: true }, sessionId)) as { result: { value?: unknown } }).result.value;
    for (const [moves, sent] of [[1, false], [2, true]] as const) {
      await here.open("shape=stop&stop=framed-code");
      await vi.waitFor(async () => expect(await evaluate("Boolean(document.querySelector('iframe'))")).toBe(true), { timeout: 10_000 });
      await evaluate(`document.body.insertAdjacentHTML("beforeend", '<input id="other" onkeydown="this.dataset.key = event.key">'); document.querySelector("iframe").focus()`);
      let asked = 0;
      const guard = async () => void (++asked === moves && (await evaluate(`document.getElementById("other").focus()`)));
      expect(await here.tab.giveCode(DIGITS, guard, await here.tab.focusedFrame())).toBe(sent);
      expect(await evaluate(`[document.getElementById("other").value, document.getElementById("other").dataset.key ?? null]`)).toEqual(["", null]);
    }
  });
});

describe("a password alone", () => {
  page("is typed and sent, with a username saved or none", async ({ open, tab, password, received }) => {
    await open("shape=password-only");
    expect(await tab.login(password(), TIMES)).toMatchObject({ status: "accepted", typed: ["password"] });
    expect(received()).toEqual([{ what: "password", value: PASSWORD }]);
    await open("shape=password-only");
    expect(await tab.login(password({ username: null }), TIMES)).toMatchObject({ status: "accepted", typed: ["password"] });
  });
});

describe("a dialog that asks for the password again, over a page with boxes of its own", () => {
  page("its box in no form is sent by the dialog's own button when Enter sends nothing, and the page's own boxes are left alone", async ({ open, tab, password, received, values, site }) => {
    await open("shape=dialog");
    expect(await tab.login(password(), TIMES)).toEqual({ status: "accepted", page: `${site.origin}/i/flow/login`, typed: ["password"], typedOn: [`${site.origin}/i/flow/login`], why: "the page took the password and asks nothing more" });
    expect(received()).toEqual([{ what: "password", value: PASSWORD }]);
    expect(await values()).toMatchObject({ contact_email: "" });
  });

  page("a wrong password: a stop with the dialog's own words, and it is not typed again", async ({ open, tab, password, received, values }) => {
    await open("shape=dialog&wrong=1");
    const answer = await tab.login(password(), TIMES);
    expect(answer).toMatchObject({ status: "stopped", typed: ["password"], why: "the page asks for the password again after the password was sent (not accepted?): it is never typed twice" });
    expect(answer.shows).toContain('usable password box "Password" in the dialog "Please re-enter your password"');
    expect(answer.shows).toContain('it says "The password you entered is incorrect."');
    expect(received()).toEqual([{ what: "password", value: PASSWORD }]);
    expect((await values()).pw).toBe("");
  });

  page("a code asked for after it is the owner's to give", async ({ open, tab, password }) => {
    await open("shape=dialog&code=after-password");
    expect(await tab.login(password(), TIMES)).toMatchObject({ status: "stopped", owners: "code", typed: ["password"] });
  });
});

describe("a page that keeps its password box after Enter", () => {
  /** The words of the buttons a sign-in pressed on a page of `html`, which keeps its box whatever is sent. */
  const pressed = async ({ open, tab, password, received }: SignInLab, html: string): Promise<string[]> => {
    await open(`shape=html&html=${encodeURIComponent(html)}`);
    expect(await tab.login(password({ username: null }), { ...TIMES, stepMs: SOON.stepMs })).toMatchObject({ status: "stopped", typed: ["password"], why: "the page did not change after the password was sent" });
    return received().filter((one) => one.what === "pressed").map((one) => one.value);
  };

  page("the dialog's own button is pressed, once, for a dialog's box that no form holds", async (lab) => {
    expect(await pressed(lab, '<button>Next</button><div role="dialog" aria-label="Again"><button>Close</button><input type="password" aria-label="Password"><div role="button" tabindex="0">Continue</div><button>Done</button></div>')).toEqual(["Continue"]);
  });

  page("nothing is pressed for a form's box, in a dialog or not, nor for one in neither: a form that keeps its box is never sent the password a second way", async (lab) => {
    expect(await pressed(lab, '<form><input type="password" aria-label="Password"><button>Log in</button></form>')).toEqual([]);
    expect(await pressed(lab, '<div role="dialog" aria-label="Again"><form><input type="password" aria-label="Password"><button>Log in</button></form></div>')).toEqual([]);
    expect(await pressed(lab, '<form id="login"></form><div role="dialog" aria-label="Again"><input type="password" form="login" aria-label="Password"><button>Log in</button></div>')).toEqual([]);
    expect(await pressed(lab, '<input type="password" aria-label="Password"><button>Next</button>')).toEqual([]);
  });
});
