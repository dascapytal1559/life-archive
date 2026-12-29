// The sign-in loop (signIn.ts) as it runs live, on the other shapes sites give a password's sign-in (signInBrowser.test.ts
// has the username-first one, and says how these run): a username and password together, a password alone, and a
// dialog that asks for the password again over a page with boxes of its own (Meta's, its box in no form). A real
// browser and made-up pages (server/fixtures/madeUpSignIn.ts).

import { afterAll, beforeAll, describe, expect } from "vitest";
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
    expect(await tab.login(password(), TIMES)).toMatchObject({ status: "stopped", owners: true, typed: ["password"] });
  });
});

describe("a page that keeps its password box after Enter", () => {
  /** The words of the buttons a sign-in pressed on a page of `html`, which keeps its box whatever is sent. */
  const pressed = async ({ open, tab, password, received }: SignInLab, html: string): Promise<string[]> => {
    await open(`shape=html&html=${encodeURIComponent(html)}`);
    expect(await tab.login(password({ username: null }), { ...TIMES, ...SOON })).toMatchObject({ status: "stopped", typed: ["password"], why: "the page did not change after the password was sent" });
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
