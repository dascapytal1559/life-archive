// The sign-in loop's rules (signIn.ts), each for a failure met, over a made-up page kept in memory: what the page is
// said to hold, and every act the loop makes on it, in order. No browser and no waiting (the clock is the test's): the
// same loop on real pages is signInBrowser.test.ts's.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { box, seen } from "../../fixtures/madeUpBoxes.ts";
import type { Seen } from "./asks.ts";
import { Refused } from "./cdp.ts";
import type { SavedLogin } from "./seal.ts";
import { look, SIGN_IN_TIMES, signIn, type SignInPage } from "./signIn.ts";

const SITE = "https://example.com";
const PAGE = `${SITE}/login`;
const USERNAME = "ada_sample";
const PASSWORD = "made-up Passw0rd!";
const PIN = "491570";
const FORM = 10;
const DIALOG = 20;

const password: SavedLogin = { kind: "password", origins: [SITE], paths: [], dialog: null, username: USERNAME, secret: PASSWORD };
const pin: SavedLogin = { kind: "pin", origins: [SITE], paths: [], dialog: /^Enter your PIN$/, username: null, secret: PIN };

const usernameBox = () => box({ autocomplete: ["username"], label: "Email or username", form: FORM });
const passwordBox = (more = {}) => box({ type: "password", autocomplete: ["current-password"], label: "Password", form: FORM, ...more });
const codeBox = () => box({ autocomplete: ["one-time-code"], label: "Verification code", form: FORM });
const NOTHING = seen([box({ type: "search", label: "Search" })]);

/** A made-up page: what it holds now, and what the loop did to it. */
interface MadeUp {
  address: string;
  /** The name its host is registered under, as a browser says it. */
  domain: string;
  /** The names the login's own hosts are registered under, as the browser said them. */
  registered: string[];
  seen: Seen;
  alert: string | null;
  /** Every act, in order: "type <box>", "enter <box>", "press <box>", "clear <box>". */
  readonly did: string[];
  /** What each box was last given. */
  readonly values: Map<number, string>;
  /** How many times it was read. */
  looks: number;
  /** The page's own doing, as each thing happens to it. */
  onLook?: (looks: number) => void;
  onType?: (box: number) => void;
  onEnter?: (box: number) => void;
  onPress?: (box: number) => void;
  /** The focus is not where Enter is meant for. */
  focusLost?: boolean;
  /** The page cannot be read. */
  unreadable?: boolean;
  /** The browser will not put the focus on a box. */
  unfocusable?: boolean;
  /** The browser will not put the focus back on a box to clear it. */
  unclearable?: boolean;
  /** What the page asks of its owner alone, beyond its boxes. */
  owners?: Awaited<ReturnType<SignInPage["owners"]>>;
  /** The page's words cannot be read, though its boxes can. */
  wordless?: boolean;
  /** Where the alerts were last read from. */
  alertsWithin?: number | null;
}

function madeUp(first: Seen, address = PAGE): { page: MadeUp; driver: SignInPage } {
  const page: MadeUp = { address, domain: "example.com", registered: ["example.com"], seen: first, alert: null, did: [], values: new Map(), looks: 0 };
  const driver: SignInPage = {
    address: async () => page.address,
    where: async () => ({ address: page.address, domain: page.domain }),
    registered: () => page.registered,
    seen: async () => {
      page.onLook?.(++page.looks);
      if (page.unreadable) throw new Error("the document is gone");
      return page.seen;
    },
    alerts: async (within) => ((page.alertsWithin = within), page.alert),
    type: async (id, value) => {
      if (page.unfocusable) throw new Refused("nothing was typed: the focus is not on the box it was meant for");
      page.did.push(`type ${id}`);
      page.values.set(id, value);
      page.onType?.(id);
    },
    enter: async (id) => {
      if (page.focusLost) return false;
      page.did.push(`enter ${id}`);
      page.onEnter?.(id);
      return true;
    },
    pressSend: async (id) => {
      page.did.push(`press ${id}`);
      page.onPress?.(id);
    },
    clear: async (id) => {
      if (page.unclearable) return false;
      page.did.push(`clear ${id}`);
      page.values.set(id, "");
      return true;
    },
    owners: async () => {
      if (page.wordless) throw new Refused("the page's words could not be read");
      return page.owners ?? null;
    },
  };
  return { page, driver };
}

/** `work`, with the test's clock run out under it. */
async function ended<A>(work: Promise<A>): Promise<A> {
  await vi.runAllTimersAsync();
  return work;
}

const times = (page: MadeUp, act: string) => page.did.filter((one) => one.startsWith(act)).length;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("reading before answering", () => {
  it("a form half drawn is not answered: a reading is acted on only when two looks running agree", async () => {
    const username = usernameBox();
    const secret = passwordBox();
    const { page, driver } = madeUp(seen([username]));
    // The password box is drawn a moment after the username's.
    page.onLook = (looks) => looks === 2 && (page.seen = seen([username, secret]));
    page.onEnter = () => (page.seen = NOTHING);
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "accepted", typed: ["username", "password"] });
    expect(page.did).toEqual([`type ${username.backend}`, `type ${secret.backend}`, `enter ${secret.backend}`]);
  });

  it("a page whose reading changes at every look is a stop at its deadline, with nothing typed", async () => {
    const { page, driver } = madeUp(seen([usernameBox()]));
    // The username box is drawn anew at every look: never the same box twice running.
    page.onLook = () => (page.seen = seen([usernameBox()]));
    const started = Date.now();
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "stopped", typed: [], why: "what the page asks kept changing: one usable username box, and no usable password box" });
    expect(Date.now() - started).toBeGreaterThan(SIGN_IN_TIMES.firstMs);
    expect(page.did).toEqual([]);
  });

  it("a page that cannot be read between two documents is read again; one that never can be is a stop", async () => {
    const secret = passwordBox();
    const { page, driver } = madeUp(seen([secret]));
    page.unreadable = true;
    page.onLook = (looks) => looks === 5 && (page.unreadable = false);
    page.onEnter = () => (page.seen = NOTHING);
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "accepted" });

    const never = madeUp(seen([secret]));
    never.page.unreadable = true;
    expect(await ended(signIn(never.driver, password))).toMatchObject({ status: "stopped", typed: [], why: "the page could not be read: the document is gone", shows: "the page was not read" });
  });

  it("a page that cannot be read for a moment after a send is waited for from the send, however late the send came", async () => {
    const username = usernameBox();
    const secret = passwordBox();
    const { page, driver } = madeUp(NOTHING);
    setTimeout(() => (page.seen = seen([username])), SIGN_IN_TIMES.stepMs + 1000);
    page.onEnter = (id) => {
      if (id !== username.backend) return void (page.seen = NOTHING);
      page.unreadable = true;
      setTimeout(() => ((page.unreadable = false), (page.address = `${SITE}/challenge`), (page.seen = seen([secret]))), 2000);
    };
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "accepted", typed: ["username", "password"] });
  });

  it("a page that stays busy, or asks nothing, is a stop at its deadline, with what it showed", async () => {
    const busy = madeUp(seen([passwordBox({ disabled: true, focusable: false })]));
    const started = Date.now();
    expect(await ended(signIn(busy.driver, password))).toEqual({ status: "stopped", page: PAGE, typed: [], typedOn: [], why: "the page stayed busy: its sign-in boxes are there but switched off", shows: 'unusable password box "Password" (takes no focus, switched off)' });
    expect(Date.now() - started).toBeGreaterThan(SIGN_IN_TIMES.firstMs);
    expect(busy.page.did).toEqual([]);
    expect(await ended(signIn(madeUp(NOTHING).driver, password))).toMatchObject({ status: "stopped", typed: [], why: "the page shows no sign-in box: no sign-in box a person could use", shows: "1 other box" });
  });
});

describe("where it is typed", () => {
  it("another site is a stop at once; another page of the site is waited for, to its deadline", async () => {
    const other = madeUp(seen([passwordBox()]), "https://example.org/login");
    let started = Date.now();
    expect(await ended(signIn(other.driver, password))).toMatchObject({ status: "stopped", typed: [], page: "https://example.org/login", why: "the tab is at https://example.org, not an address its login is for" });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(other.page.did).toEqual([]);

    const elsewhere = madeUp(seen([passwordBox()]), `${SITE}/settings`);
    started = Date.now();
    expect(await ended(signIn(elsewhere.driver, { ...password, paths: [/^\/login$/] }))).toMatchObject({ status: "stopped", typed: [], why: `the tab is at a page of ${SITE} its login is not for` });
    expect(Date.now() - started).toBeGreaterThan(SIGN_IN_TIMES.firstMs);
    expect(elsewhere.page.did).toEqual([]);
  });

  it("a page that moves while the login is typed gets nothing sent, and what was typed is cleared", async () => {
    const username = usernameBox();
    const secret = passwordBox();
    const { page, driver } = madeUp(seen([username, secret]));
    page.onType = (id) => id === secret.backend && (page.address = `${SITE}/elsewhere`);
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "stopped", typed: ["username", "password"], page: PAGE, after: `${SITE}/elsewhere`, why: "the page moved while the login was typed, and what was typed was cleared" });
    expect(times(page, "enter")).toBe(0);
    expect(page.values.get(username.backend)).toBe("");
    expect(page.values.get(secret.backend)).toBe("");
  });

  it("a guard is asked before each value and each send, and one that refuses stops it there: nothing more typed or sent", async () => {
    const username = usernameBox();
    const secret = passwordBox();
    const { page, driver } = madeUp(seen([username, secret]));
    page.onEnter = () => (page.seen = NOTHING);
    const asked: string[] = [];
    const guard = async () => void asked.push(page.did.join(" | ") || "nothing yet");
    expect(await ended(signIn(driver, password, { guard }))).toMatchObject({ status: "accepted" });
    expect(asked).toEqual(["nothing yet", `type ${username.backend}`, `type ${username.backend} | type ${secret.backend}`]);

    // The export browser's fence finds another program connected once the username is typed: the password never is.
    const refusing = madeUp(seen([username, secret]));
    let calls = 0;
    const refuses = async () => {
      if (++calls > 1) throw new Refused("another program is connected to the browser's DevTools");
    };
    expect(await ended(signIn(refusing.driver, password, { guard: refuses }))).toMatchObject({ status: "stopped", typed: ["username"], why: "another program is connected to the browser's DevTools" });
    expect(refusing.page.did).toEqual([`type ${username.backend}`, `clear ${secret.backend}`]);
    expect([...refusing.page.values.values()]).not.toContain(PASSWORD);
  });

  it("a box the focus will not go on is a stop that says nothing was typed", async () => {
    const { page, driver } = madeUp(seen([passwordBox()]));
    page.unfocusable = true;
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "stopped", typed: [], why: "nothing was typed: the focus is not on the box it was meant for" });
  });

  it("Enter goes only into the box the focus is on: when it has left, nothing is sent and what was typed is cleared", async () => {
    const secret = passwordBox();
    const { page, driver } = madeUp(seen([secret]));
    page.focusLost = true;
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "stopped", typed: ["password"], why: "the focus left its box before it was sent, and what was typed was cleared" });
    expect(page.values.get(secret.backend)).toBe("");
  });
});

describe("what was typed, cleared", () => {
  it("is said to be cleared only when it was: a box the focus will not go back on is said to keep it", async () => {
    const secret = passwordBox();
    const { page, driver } = madeUp(seen([secret]));
    page.focusLost = true;
    page.unclearable = true;
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "stopped", typed: ["password"], why: "the focus left its box before it was sent, and what was typed could not be cleared (the browser could not be asked, the focus would not go on it, or it did not read back empty), so it may still be there" });
    expect(page.values.get(secret.backend)).toBe(PASSWORD);
  });

  it("a stop whose password box will not take the focus back says so", async () => {
    const secret = passwordBox();
    const { page, driver } = madeUp(seen([secret]));
    page.onEnter = () => (page.unclearable = true);
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "stopped", why: "the page did not change after the password was sent; the password could not be cleared from its box (the browser could not be asked, the focus would not go on it, or it did not read back empty), so it may still be there" });
  });
});

describe("the password is typed at most once", () => {
  it("a page that asks for it again, in a box drawn anew, is a stop: it is not typed again, and no box keeps it", async () => {
    const first = passwordBox();
    const again = passwordBox();
    const { page, driver } = madeUp(seen([first]));
    page.onEnter = () => (page.seen = seen([again]));
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "stopped", typed: ["password"], why: "the page asks for the password again after the password was sent (not accepted?): it is never typed twice" });
    expect(times(page, "type")).toBe(1);
    expect(page.did.at(-1)).toBe(`clear ${first.backend}`);
  });

  it("a page that keeps its box and does not change is a stop at its deadline, the box cleared", async () => {
    const secret = passwordBox();
    const { page, driver } = madeUp(seen([secret]));
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "stopped", typed: ["password"], why: "the page did not change after the password was sent" });
    expect(times(page, "type")).toBe(1);
    expect(times(page, "enter")).toBe(1);
    // A box a form holds is never sent a second way.
    expect(times(page, "press")).toBe(1);
    expect(page.values.get(secret.backend)).toBe("");
  });

  it("typed is not signed in: a page that asks nothing for a moment and then asks again is a stop, not accepted", async () => {
    const secret = passwordBox();
    const { page, driver } = madeUp(seen([secret]));
    let sentAt = 0;
    page.onEnter = () => ((page.seen = NOTHING), (sentAt = page.looks));
    // The site refuses it a little later, within the quiet the loop waits for.
    page.onLook = (looks) => sentAt > 0 && looks === sentAt + 4 && (page.seen = seen([passwordBox()]));
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "stopped", typed: ["password"] });
  });

  it("accepted once the page asks nothing more for a while, or has left where the login is typed", async () => {
    const stays = madeUp(seen([passwordBox()]));
    stays.page.onEnter = () => (stays.page.seen = NOTHING);
    expect(await ended(signIn(stays.driver, password))).toEqual({ status: "accepted", page: PAGE, typed: ["password"], typedOn: [PAGE], why: "the page took the password and asks nothing more" });
    expect(times(stays.page, "clear")).toBe(0);

    const leaves = madeUp(seen([passwordBox()]));
    leaves.page.onEnter = () => ((leaves.page.address = `${SITE}/home?welcome=1`), (leaves.page.seen = seen([box({ type: "email", label: "Your contact email" })])));
    expect(await ended(signIn(leaves.driver, { ...password, paths: [/^\/login$/] }))).toEqual({ status: "accepted", page: PAGE, after: `${SITE}/home`, typed: ["password"], typedOn: [PAGE], why: "the page took the password and moved on" });
  });

  it("a tab sent back to the page the username was typed on, with a username box drawn anew, is a stop, not accepted", async () => {
    const { page, driver } = madeUp(seen([usernameBox()]), `${SITE}/identifier`);
    page.onEnter = (id) => {
      if (page.address.endsWith("/identifier")) {
        page.address = `${SITE}/challenge`;
        page.seen = seen([passwordBox({ form: FORM + 1 })]);
      } else {
        // The site turns the password away and starts the sign-in again.
        page.address = `${SITE}/identifier`;
        page.seen = seen([usernameBox()]);
      }
      void id;
    };
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "stopped", typed: ["username", "password"], typedOn: [`${SITE}/identifier`, `${SITE}/challenge`], why: "the page asks for the username again after the password was sent (not accepted?): it is never typed twice" });
  });

  it("a page that stays where it was typed is given longer to draw its next question than one that moved on", async () => {
    // Four seconds after the password, the same page asks for a code: past the quiet a page that moved on is given.
    const stays = madeUp(seen([passwordBox()]));
    stays.page.onEnter = () => ((stays.page.seen = NOTHING), void setTimeout(() => (stays.page.seen = seen([codeBox()])), SIGN_IN_TIMES.quietMs + 1000));
    expect(await ended(signIn(stays.driver, password))).toMatchObject({ status: "stopped", owners: "code", typed: ["password"], why: expect.stringMatching(/^the page took the password and now asks for a code/) });

    const moved = madeUp(seen([passwordBox()]));
    moved.page.onEnter = () => ((moved.page.address = `${SITE}/home`), (moved.page.seen = NOTHING), void setTimeout(() => (moved.page.seen = seen([codeBox()])), SIGN_IN_TIMES.quietMs + 1000));
    expect(await ended(signIn(moved.driver, password))).toMatchObject({ status: "accepted", typed: ["password"] });
  });

  it("after it is sent, the page is read only by what is new in it: a page behind a dialog keeps boxes of its own", async () => {
    const behind = box({ type: "email", label: "Add an email address" });
    const secret = passwordBox({ form: null, dialogs: [DIALOG] });
    const { page, driver } = madeUp(seen([behind, secret]));
    page.onEnter = () => (page.seen = seen([behind]));
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "accepted", typed: ["password"] });
    expect(page.values.has(behind.backend)).toBe(false);
  });
});

describe("what only the owner can give", () => {
  it("a code asked for at an address the login is not for is still theirs to give, not a site that moved on", async () => {
    const { page, driver } = madeUp(seen([passwordBox()]));
    page.onEnter = () => ((page.address = "https://verify.example.com/check"), (page.seen = seen([codeBox()])));
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "stopped", owners: "code", typed: ["password"] });
  });

  // The page on their phone names the login's site, so another site's question is never put to them as its.
  it.each<[string, Partial<MadeUp>]>([
    ["a code", { seen: seen([codeBox()]) }],
    ["a tap", { seen: NOTHING, owners: "app" }],
  ])("%s asked for by another site altogether is asked of nobody, and is no sign-in's end", async (_, asking) => {
    const { page, driver } = madeUp(seen([passwordBox()]));
    page.onEnter = () => void Object.assign(page, asking, { address: "https://elsewhere.example/check", domain: "elsewhere.example" });
    const answer = await ended(signIn(driver, password, { alerts: "page" }));
    expect(answer).toMatchObject({ status: "stopped", typed: ["password"], why: expect.stringMatching(/^the tab is at https:\/\/elsewhere\.example, .* another site's, so nobody is asked for it$/) });
    expect(answer).not.toHaveProperty("owners");
    expect(await ended(look(driver, password, { kind: "password" }, { alerts: "page" }))).toMatchObject({ ready: false, anothers: true });
  });

  it("a page whose words cannot be read is not read as signed in", async () => {
    const { page, driver } = madeUp(seen([passwordBox()]));
    page.onEnter = () => ((page.address = `${SITE}/check`), (page.seen = NOTHING), (page.wordless = true));
    expect(await ended(signIn(driver, password, { alerts: "page" }))).toMatchObject({ status: "stopped", typed: ["password"], why: expect.stringMatching(/^the page could not be read/) });
    expect(await ended(look(driver, password, { kind: "password" }, { alerts: "page" }))).toMatchObject({ ready: false, unread: true });
  });
});

describe("the username", () => {
  it("sent before a stop is in what was typed, never nothing: a code asked for next is the owner's to give", async () => {
    const username = usernameBox();
    const code = codeBox();
    const { page, driver } = madeUp(seen([username]));
    page.onEnter = () => (page.seen = seen([code]));
    expect(await ended(signIn(driver, password))).toEqual({
      status: "stopped",
      page: PAGE,
      typed: ["username"],
      typedOn: [PAGE],
      why: 'the page asks for a code, which this login does not hold (a code box ("Verification code")): the owner\'s to give',
      shows: 'usable code box "Verification code"',
      owners: "code",
    });
    expect(page.values.has(code.backend)).toBe(false);
  });

  it("is typed once a box, and into two boxes at most", async () => {
    const boxes = [usernameBox(), usernameBox(), usernameBox()];
    const { page, driver } = madeUp(seen([boxes[0]!]));
    let screen = 0;
    page.onEnter = () => (page.seen = seen([boxes[++screen]!]));
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "stopped", typed: ["username", "username"], why: "the page asks for a username a third time" });

    // The site checks the username (its box switched off the while) and asks for it again in the same box.
    const same = usernameBox();
    const refused = madeUp(seen([same]));
    let sentAt = 0;
    refused.page.onEnter = () => ((refused.page.seen = seen([{ ...same, disabled: true, focusable: false }])), (sentAt = refused.page.looks));
    refused.page.onLook = (looks) => sentAt > 0 && looks === sentAt + 3 && (refused.page.seen = seen([same]));
    expect(await ended(signIn(refused.driver, password))).toMatchObject({ status: "stopped", typed: ["username"], why: "the page asks again for the username it was given (not accepted?)" });
    expect(times(refused.page, "type")).toBe(1);

    // One that never changes at all is a stop at its deadline.
    const still = madeUp(seen([usernameBox()]));
    expect(await ended(signIn(still.driver, password))).toMatchObject({ status: "stopped", typed: ["username"], why: "the page did not change after the username was sent" });
    expect(times(still.page, "type")).toBe(1);
  });

  it("a form that shows its password box under the username box it was given has only the password typed", async () => {
    const username = usernameBox();
    const secret = passwordBox();
    const { page, driver } = madeUp(seen([username]));
    page.onEnter = (id) => (page.seen = id === username.backend ? seen([username, secret]) : NOTHING);
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "accepted", typed: ["username", "password"] });
    expect(page.did).toEqual([`type ${username.backend}`, `enter ${username.backend}`, `type ${secret.backend}`, `enter ${secret.backend}`]);
    expect(page.values.get(username.backend)).toBe(USERNAME);
  });

  it("is not typed into a box that takes another kind of thing, or when the login holds none", async () => {
    const phone = madeUp(seen([box({ type: "tel", label: "Phone number", form: FORM })]));
    expect(await ended(signIn(phone.driver, password))).toMatchObject({ status: "stopped", typed: [], why: "the page asks for a phone number, and the saved username is not one" });
    const email = madeUp(seen([box({ type: "email", label: "Email", form: FORM })]));
    expect(await ended(signIn(email.driver, password))).toMatchObject({ status: "stopped", typed: [], why: "the page asks for an email address, and the saved username is not one" });
    const none = madeUp(seen([usernameBox()]));
    expect(await ended(signIn(none.driver, { ...password, username: null }))).toMatchObject({ status: "stopped", typed: [], why: "the page asks for a username, and this login holds none" });
    expect([...phone.page.did, ...email.page.did, ...none.page.did]).toEqual([]);
  });

  it("with the secret only (a round's re-entry), a page that asks only for a username is a stop with nothing typed", async () => {
    // An account's own form, on the sealed origin, with a box for an email: no username is typed into it and sent.
    const form = madeUp(seen([box({ type: "email", label: "Email", form: FORM })]), `${SITE}/settings/contact`);
    expect(await ended(signIn(form.driver, { ...password, username: "ada@example.com" }, { withSecret: true }))).toMatchObject({ status: "stopped", typed: [], why: "the page asks only for a username, not the password: this sign-in types only where the password is asked" });
    expect(form.page.did).toEqual([]);

    // A page asking for the username with the password is answered, both.
    const both = madeUp(seen([usernameBox(), passwordBox()]));
    both.page.onEnter = () => (both.page.seen = NOTHING);
    expect(await ended(signIn(both.driver, password, { withSecret: true }))).toMatchObject({ status: "accepted", typed: ["username", "password"] });
  });
});

describe("a box no form holds", () => {
  it("is sent by its dialog's own button when Enter changed nothing, once, and only while the tab is where it was", async () => {
    const secret = passwordBox({ form: null, dialogs: [DIALOG] });
    const { page, driver } = madeUp(seen([secret]));
    page.onPress = () => (page.seen = NOTHING);
    const started = Date.now();
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "accepted", typed: ["password"] });
    expect(page.did).toEqual([`type ${secret.backend}`, `enter ${secret.backend}`, `press ${secret.backend}`]);
    expect(Date.now() - started).toBeGreaterThanOrEqual(SIGN_IN_TIMES.buttonMs);
  });
});

describe("a PIN", () => {
  const dialog = { backend: DIALOG, label: "Enter your PIN", shown: true };
  const pinBox = () => box({ autocomplete: ["one-time-code"], label: "PIN", maxlength: 6, dialogs: [DIALOG] });

  it("a box that sends itself at its last digit is sent no Enter", async () => {
    const code = pinBox();
    const { page, driver } = madeUp(seen([code], [dialog]));
    page.onType = () => (page.seen = NOTHING);
    expect(await ended(signIn(driver, pin))).toEqual({ status: "accepted", page: PAGE, typed: ["pin"], typedOn: [PAGE], why: "the page took the PIN and asks nothing more" });
    expect(page.did).toEqual([`type ${code.backend}`]);
  });

  it("a box that does not is sent Enter once, and a wrong PIN is not typed again: its box is cleared", async () => {
    const code = pinBox();
    const { page, driver } = madeUp(seen([code], [dialog]));
    page.alert = `That PIN, ${PIN}, is not right.`;
    const answer = await ended(signIn(driver, pin));
    expect(answer).toMatchObject({ status: "stopped", typed: ["pin"], why: "the page did not change after the PIN was sent" });
    expect(page.did).toEqual([`type ${code.backend}`, `enter ${code.backend}`, `clear ${code.backend}`]);
    // The dialog's own words, with the PIN taken out of them.
    expect(answer.shows).toBe('usable code box "PIN" in the dialog "Enter your PIN"; it says "That PIN, (the secret), is not right."');
    expect(page.alertsWithin).toBe(DIALOG);
  });

  it("a row of one-digit boxes takes a digit each", async () => {
    const row = Array.from({ length: 6 }, () => box({ maxlength: 1, dialogs: [DIALOG] }));
    const { page, driver } = madeUp(seen(row, [dialog]));
    page.onType = (id) => id === row[5]!.backend && (page.seen = NOTHING);
    expect(await ended(signIn(driver, pin))).toMatchObject({ status: "accepted", typed: ["pin"] });
    expect(row.map((one) => page.values.get(one.backend)).join("")).toBe(PIN);
  });

  it("is typed into no box of a page without its dialog, a password box least of all", async () => {
    const { page, driver } = madeUp(seen([passwordBox(), box({ autocomplete: ["one-time-code"], label: "Code" })]));
    expect(await ended(signIn(driver, pin))).toMatchObject({ status: "stopped", typed: [], why: "the page shows no sign-in box: no shown dialog is named or headed like the one its PIN is for" });
    expect(page.did).toEqual([]);
  });
});

describe("what a stop says", () => {
  it("never the username or the secret, though the page's own words hold them", async () => {
    const username = usernameBox();
    const { page, driver } = madeUp(seen([username]));
    page.alert = `We could not find ${USERNAME.toUpperCase()} (${PASSWORD}).`;
    page.onEnter = () => (page.seen = seen([username, box()]));
    const said: string[] = [];
    const answer = await ended(signIn(driver, password, { alerts: "page", say: (line) => said.push(line) }));
    expect(answer.shows).toBe('usable username box "Email or username"; 1 other box; it says "We could not find (the username) ((the secret))."');
    expect(page.alertsWithin).toBeNull();
    expect(said).toEqual(['the page asks for a username: typed into "Email or username" and sent']);
  });

  it("takes the username and the secret out of the page's words before they are cut short or quoted", async () => {
    const long: SavedLogin = { ...password, username: "ada_sample_with_a_longer_name@example.com", secret: 'made-up "Passw0rd"\\!' };
    const secret = passwordBox({ label: `Enter the password for ${long.username}` });
    const { page, driver } = madeUp(seen([secret]));
    page.alert = `The password ${long.secret} is not right for ${long.username}.`;
    const said: string[] = [];
    const answer = await ended(signIn(driver, long, { alerts: "page", say: (line) => said.push(line) }));
    expect(answer.shows).toBe('usable password box "Enter the password for (the username)"; it says "The password (the secret) is not right for (the username)."');
    expect(said).toEqual(['the page asks for a password: typed into "Enter the password for (the username)" and sent']);
    expect(JSON.stringify([answer, said])).not.toMatch(/ada_sample|Passw0rd/);
  });

  it("a refusal given back at once in the same boxes, faster than a look, is the page's answer: nothing more is pressed, and the stop says it asked again", async () => {
    // Each step's site answers within the same moment it is sent, never busy between: only its words are new.
    const username = usernameBox();
    const name = madeUp(seen([username]));
    name.page.onEnter = () => (name.page.alert = "Sorry, we could not find that account.");
    expect(await ended(signIn(name.driver, password))).toMatchObject({ status: "stopped", typed: ["username"], why: "the page asks again for the username it was given (not accepted?)" });
    expect(name.page.did).toEqual([`type ${username.backend}`, `enter ${username.backend}`]);

    const secret = passwordBox();
    const word = madeUp(seen([secret]));
    word.page.onEnter = () => (word.page.alert = "Wrong password.");
    expect(await ended(signIn(word.driver, password))).toMatchObject({ status: "stopped", typed: ["password"], why: "the page asks for the password again after the password was sent (not accepted?): it is never typed twice" });
    expect(word.page.did).toEqual([`type ${secret.backend}`, `enter ${secret.backend}`, `clear ${secret.backend}`]);

    // A PIN's box that sends itself at its last digit: no Enter follows a refusal.
    const code = box({ autocomplete: ["one-time-code"], label: "PIN", maxlength: 6, dialogs: [DIALOG] });
    const digits = madeUp(seen([code], [{ backend: DIALOG, label: "Enter your PIN", shown: true }]));
    digits.page.onType = () => (digits.page.alert = "That PIN is not right.");
    expect(await ended(signIn(digits.driver, pin))).toMatchObject({ status: "stopped", typed: ["pin"], why: "the page asks for the PIN again after the PIN was sent (not accepted?): it is never typed twice" });
    expect(digits.page.did).toEqual([`type ${code.backend}`, `clear ${code.backend}`]);

    // Words that come and go again, as a snackbar that hides itself, were still its answer.
    const hidden = passwordBox();
    const snackbar = madeUp(seen([hidden]));
    let shownAt = 0;
    snackbar.page.onEnter = () => ((snackbar.page.alert = "Wrong password."), (shownAt = snackbar.page.looks));
    snackbar.page.onLook = (looks) => void (shownAt > 0 && looks > shownAt + 2 && (snackbar.page.alert = null));
    expect(await ended(signIn(snackbar.driver, password))).toMatchObject({ status: "stopped", typed: ["password"], why: "the page asks for the password again after the password was sent (not accepted?): it is never typed twice" });
    expect(snackbar.page.did).toEqual([`type ${hidden.backend}`, `enter ${hidden.backend}`, `clear ${hidden.backend}`]);

    // Words already there before it was sent, or gone after, are no answer: the deadline still ends it.
    const before = madeUp(seen([passwordBox()]));
    before.page.alert = "Wrong password.";
    expect(await ended(signIn(before.driver, password))).toMatchObject({ status: "stopped", why: "the page did not change after the password was sent" });
    const gone = madeUp(seen([passwordBox()]));
    gone.page.alert = "Wrong password.";
    gone.page.onEnter = () => (gone.page.alert = null);
    expect(await ended(signIn(gone.driver, password))).toMatchObject({ status: "stopped", why: "the page did not change after the password was sent" });
  });

  it("a page that says it is signing in, its boxes left on, is waited for to its next screen, never taken for a refusal", async () => {
    const username = usernameBox();
    const secret = passwordBox();
    const { page, driver } = madeUp(seen([username]));
    // "Signing in…" for longer than the wait before the send button is pressed, then the next screen, after each send.
    let sentAt = 0;
    page.onEnter = () => ((page.alert = "Signing in…"), (sentAt = page.looks));
    page.onLook = (looks) => {
      if (page.alert === null || looks - sentAt < 20) return;
      page.alert = null;
      page.seen = page.seen.boxes.some((one) => one.backend === secret.backend) ? NOTHING : seen([secret]);
    };
    expect(await ended(signIn(driver, password))).toMatchObject({ status: "accepted", typed: ["username", "password"] });
    expect(page.did).toEqual([`type ${username.backend}`, `enter ${username.backend}`, `type ${secret.backend}`, `enter ${secret.backend}`]);
  });

  it("reads the page's alerts only from the dialog or form its boxes are in, unless told the page is a sign-in's alone", async () => {
    const { page, driver } = madeUp(seen([passwordBox()]));
    page.alert = "Wrong password.";
    await ended(signIn(driver, password));
    expect(page.alertsWithin).toBe(FORM);
  });
});

describe("a look, with no login in hand", () => {
  it("ends where a sign-in would first type, and types nothing", async () => {
    const { page, driver } = madeUp(seen([usernameBox()]));
    expect(await ended(look(driver, password, { kind: "password" }))).toEqual({ ready: true, asks: "username", why: "one usable username box, and no usable password box", page: PAGE, shows: 'usable username box "Email or username"' });
    expect(page.did).toEqual([]);
  });

  it("a page that asks for a code, nothing, or is on another site is not ready", async () => {
    expect(await ended(look(madeUp(seen([codeBox()])).driver, password, { kind: "password" }))).toMatchObject({ ready: false, asks: "code", owners: "code" });
    expect(await ended(look(madeUp(NOTHING).driver, password, { kind: "password" }))).toMatchObject({ ready: false, asks: "nothing" });
    expect(await ended(look(madeUp(seen([usernameBox()]), "https://example.org/login").driver, password, { kind: "password" }))).toMatchObject({ ready: false, elsewhere: true, why: "the tab is at https://example.org, not an address its login is for" });
  });

  it("takes what reads as an email address or a phone number out of the boxes' words, with no username in hand to take out", async () => {
    const code = box({ autocomplete: ["one-time-code"], label: "Code sent to ada_sample@example.com or +61 491 570 006", form: FORM });
    expect(await ended(look(madeUp(seen([code])).driver, password, { kind: "password" }))).toMatchObject({
      ready: false,
      asks: "code",
      why: 'the page asks for a code, which this login does not hold (a code box ("Code sent to (an address) or (a number)")): the owner\'s to give',
      shows: 'usable code box "Code sent to (an address) or (a number)"',
    });
  });

  it("keeps the page's alert apart from what it showed of its boxes, with what reads as an address or a number taken out", async () => {
    const { page, driver } = madeUp(seen([codeBox()]));
    page.alert = "Code sent to ada_sample@example.com or +61 491 570 110";
    expect(await ended(look(driver, password, { kind: "password" }, { alerts: "page" }))).toMatchObject({ ready: false, asks: "code", shows: 'usable code box "Verification code"', says: '"Code sent to (an address) or (a number)"' });
  });
});
