// What a page asks for, read from facts about its boxes (asks.ts), on the shapes real sign-in pages were recorded to
// have (December 2026: X's two screens, and the screens of the sites surveyed), written here as those facts with
// made-up words. No browser: signInBrowser.test.ts runs the same reading on real pages.

import { describe, expect, it } from "vitest";
import { box, seen } from "../../fixtures/madeUpBoxes.ts";
import { asks, type Box, codeRow, type Dialog, kindOf, readingKey, shows, usable, type Want } from "./asks.ts";

const PASSWORD: Want = { kind: "password" };
const FORM = 10;
const DIALOG = 20;

/** X's boxes: the username's, and the see-through password box laid over it on the first screen. */
const xUsername = (more: Partial<Box> = {}) => box({ name: "username_or_email", autocomplete: ["username", "webauthn"], label: "Email or username", form: FORM, dialogs: [DIALOG], ...more });
const xDecoy = (more: Partial<Box> = {}) => box({ type: "password", name: "password", shown: false, focusable: false, inert: true, form: FORM, dialogs: [DIALOG], ...more });
const xPassword = () => box({ type: "password", name: "password", autocomplete: ["current-password"], label: "Password", form: FORM, dialogs: [DIALOG] });

describe("what a box is for", () => {
  it.each<[string, Partial<Box>, ReturnType<typeof kindOf>]>([
    ["a password box", { type: "password", label: "Password" }, "password"],
    ["a text box marked as the current password's", { autocomplete: ["current-password"] }, "password"],
    ["a sign-up's password box", { type: "password", autocomplete: ["new-password"], label: "Choose a password" }, "new password"],
    ["a PIN masked as it is typed", { type: "password", label: "PIN" }, "code"],
    ["a box marked for a one-time code", { autocomplete: ["one-time-code"], label: "Email or username" }, "code"],
    ["a box whose label says a code, though it names an email", { label: "Enter the code we sent to your email" }, "code"],
    ["a box named for a captcha", { name: "captchaCode", label: "Enter code" }, "code"],
    ["a box named for a token whose label says a username", { name: "login_token", label: "Username or email address" }, "username"],
    ["one character a box, saying nothing of what for", { maxlength: 1 }, "code"],
    ["a box marked for a username", { autocomplete: ["username", "webauthn"], label: "Phone, email, or username" }, "username"],
    ["a box marked only for a passkey, named email", { name: "email", autocomplete: ["webauthn"], label: "Enter mobile number or email" }, "username"],
    ["a box with no marks, named username", { name: "username", label: "Username or email address" }, "username"],
    ["an email box", { type: "email" }, "username"],
    ["a telephone box", { type: "tel", label: "Phone" }, "username"],
    ["a search box named after its handler", { name: "vendor-search-handler", label: "Cookie list search" }, "other"],
    ["a box for searching accounts", { label: "Search accounts" }, "other"],
    ["a newsletter's email box", { type: "email", name: "newsletter", label: "Your email" }, "other"],
    ["a box that says nothing", {}, "other"],
    ["a date", { type: "date", label: "Phone or email" }, "other"],
  ])("%s", (_, facts, kind) => expect(kindOf(box(facts))).toBe(kind));

  it("a box is usable only when it is shown, takes the focus, and is not switched off, read-only, inert or a frame's", () => {
    expect(usable(box())).toBe(true);
    for (const off of [{ shown: false }, { focusable: false }, { disabled: true }, { readonly: true }, { inert: true }, { inFrame: true }]) expect(usable(box(off))).toBe(false);
  });
});

// A code its owner gives is typed once, where it is asked for: never spread over boxes that ask for other things.
describe("the boxes a code goes into", () => {
  const digit = (more: Partial<Box> = {}) => box({ maxlength: 1, form: FORM, ...more });

  it("are the page's one code box, or a row of one-character boxes, one for each character of it", () => {
    const one = box({ autocomplete: ["one-time-code"], maxlength: 6 });
    expect(codeRow([one], "482913")).toEqual([one]);
    const row = Array.from({ length: 6 }, () => digit());
    expect(codeRow(row, "482913")).toEqual(row);
  });

  it.each<[string, Box[]]>([
    ["two code boxes, a texted code's and a backup code's", [box({ autocomplete: ["one-time-code"], form: FORM }), box({ label: "Backup code", form: FORM })]],
    ["a row of fewer boxes than the code has characters", Array.from({ length: 4 }, () => digit())],
    ["one-character boxes in two forms", Array.from({ length: 6 }, (_, n) => digit({ form: n < 3 ? FORM : FORM + 1 }))],
    ["a single box that takes one character", [digit()]],
  ])("are none when they are %s", (_, boxes) => expect(codeRow(boxes, "482913")).toBeNull());
});

describe("a password's login", () => {
  it("X's first screen asks for a username: the see-through password box over it is not one to type into", () => {
    const username = xUsername();
    expect(asks(seen([username, xDecoy()]), PASSWORD)).toEqual({ asks: "username", username, why: "one usable username box, and no usable password box" });
  });

  it("X's first screen, while the site checks the username, is busy", () => {
    expect(asks(seen([xUsername({ disabled: true, focusable: false }), xDecoy({ disabled: true })]), PASSWORD)).toMatchObject({ asks: "busy" });
  });

  it("X's second screen asks for the password alone: the username shown greyed out beside it is not asked for again", () => {
    const password = xPassword();
    const reading = asks(seen([box({ name: "username", autocomplete: ["username"], label: "Username", disabled: true, focusable: false, form: FORM, dialogs: [DIALOG] }), password]), PASSWORD);
    expect(reading).toEqual({ asks: "password", password, why: "one usable password box, and no usable username box with it" });
  });

  it("a username and a password in one form are asked for together, and another form's email box is not the username", () => {
    const username = box({ name: "email", autocomplete: ["username"], label: "Email", form: FORM });
    const password = box({ type: "password", autocomplete: ["current-password"], label: "Password", form: FORM });
    const reading = asks(seen([box({ type: "email", name: "backup_email", label: "Add a backup email", form: 11 }), username, password]), PASSWORD);
    expect(reading).toMatchObject({ asks: "username and password", username, password });
  });

  it("a form whose username box says nothing of what it is for: the one text box before its password box", () => {
    const username = box({ name: "f1", form: FORM });
    const password = box({ type: "password", name: "f2", form: FORM });
    expect(asks(seen([username, password, box({ name: "f3", form: FORM })]), PASSWORD)).toMatchObject({ asks: "username and password", username, password, why: "one usable password box, and the one text box before it in its form" });
  });

  it("a box before the password box that says it is for something else is not taken as the username's", () => {
    const password = box({ type: "password", name: "f2", form: FORM });
    for (const other of [box({ name: "promo", label: "Promo code", form: FORM }), box({ name: "voucher", label: "Coupon", form: FORM }), box({ name: "ref", label: "Referral (optional)", form: FORM })]) {
      expect(asks(seen([other, password]), PASSWORD)).toEqual({ asks: "password", password, why: "one usable password box, and no usable username box with it" });
    }
  });

  it("a password box that would show the password as it is typed is never typed into: the page is unclear", () => {
    const shown = box({ type: "text", autocomplete: ["current-password"], label: "Password", form: FORM });
    expect(asks(seen([box({ autocomplete: ["username"], label: "Email", form: FORM }), shown]), PASSWORD)).toEqual({ asks: "unclear", why: 'the page\'s password box ("Password") would show the password as it is typed' });
  });

  it("two username boxes beside a password are told apart only by the one marked as the username's", () => {
    const marked = box({ autocomplete: ["username"], label: "Email", form: FORM });
    const password = box({ type: "password", form: FORM });
    expect(asks(seen([marked, box({ type: "tel", label: "Phone", form: FORM }), password]), PASSWORD)).toMatchObject({ asks: "username and password", username: marked });
    expect(asks(seen([box({ type: "email", form: FORM }), box({ type: "tel", label: "Phone", form: FORM }), password]), PASSWORD)).toMatchObject({ asks: "unclear", why: "the page shows 2 usable username boxes beside its password box" });
  });

  it("a password box in a dialog, in no form, is asked for alone though the page behind has an email box", () => {
    const password = box({ type: "password", autocomplete: ["current-password"], label: "Password", dialogs: [DIALOG] });
    expect(asks(seen([box({ type: "email", label: "Add an email address", form: FORM }), password]), PASSWORD)).toMatchObject({ asks: "password", password });
  });

  it("a code box is a code, alone or beside the password", () => {
    const code = box({ autocomplete: ["one-time-code"], label: "Verification code", form: FORM });
    expect(asks(seen([code]), PASSWORD)).toEqual({ asks: "code", code: [code], why: 'a code box ("Verification code")' });
    expect(asks(seen([box({ type: "password", form: FORM }), code]), PASSWORD)).toMatchObject({ asks: "code", code: [code] });
  });

  it("a sign-up's or a reset's page, and a page with two password boxes, are unclear", () => {
    expect(asks(seen([box({ type: "email" }), box({ type: "password", autocomplete: ["new-password"] })]), PASSWORD)).toMatchObject({ asks: "unclear", why: "the page asks for a new password: a sign-up or a reset, not a sign-in" });
    expect(asks(seen([box({ type: "password" }), box({ type: "password" })]), PASSWORD)).toMatchObject({ asks: "unclear", why: "the page shows 2 usable password boxes" });
  });

  it("a page with only a search box asks nothing, and one whose form is in a frame says so", () => {
    expect(asks(seen([box({ type: "search", label: "Search" }), box({ label: "Search accounts" })]), PASSWORD)).toEqual({ asks: "nothing", why: "no sign-in box a person could use" });
    expect(asks(seen([box({ type: "email", inFrame: true, shown: false }), box({ type: "password", inFrame: true, shown: false })], [], 1), PASSWORD)).toEqual({ asks: "nothing", why: "no sign-in box a person could use in the page's own document (it holds a frame, where the bridge never reads or types)" });
  });

  it("a reading is the same for as long as the page asks the same with the same boxes", () => {
    const username = xUsername();
    const decoy = xDecoy();
    expect(readingKey(asks(seen([username, decoy]), PASSWORD))).toBe(readingKey(asks(seen([username, decoy, box()]), PASSWORD)));
    expect(readingKey(asks(seen([username, decoy]), PASSWORD))).not.toBe(readingKey(asks(seen([xUsername(), decoy]), PASSWORD)));
  });
});

describe("a PIN's login reads only the dialog its seal names", () => {
  const PIN: Want = { kind: "pin", dialog: /^Enter your PIN to restore your chats$/, digits: 6 };
  const restore: Dialog = { backend: DIALOG, label: "Enter your PIN to restore your chats", shown: true };

  it("its one box, see-through over the circles it shows", () => {
    const pin = box({ autocomplete: ["one-time-code"], label: "PIN", maxlength: 6, dialogs: [DIALOG] });
    expect(asks(seen([box({ type: "search", label: "Search" }), pin], [restore]), PIN)).toEqual({ asks: "code", code: [pin], why: "its dialog's one box" });
  });

  it("a row of one-digit boxes, as many as its digits", () => {
    const row = Array.from({ length: 6 }, () => box({ maxlength: 1, dialogs: [DIALOG] }));
    expect(asks(seen(row, [restore]), PIN)).toEqual({ asks: "code", code: row, why: "its dialog's row of 6 one-digit boxes" });
    expect(asks(seen(row.slice(0, 4), [restore]), PIN)).toMatchObject({ asks: "unclear", why: "its dialog's boxes are not one box or one a digit (4 boxes)" });
  });

  it("no such dialog, one not shown, or a password box elsewhere: nothing", () => {
    const elsewhere = box({ type: "password", label: "Password", form: FORM });
    expect(asks(seen([elsewhere]), PIN)).toMatchObject({ asks: "nothing" });
    expect(asks(seen([elsewhere, box({ dialogs: [DIALOG] })], [{ ...restore, shown: false }]), PIN)).toMatchObject({ asks: "nothing" });
    expect(asks(seen([elsewhere, box({ dialogs: [21] })], [{ backend: 21, label: "Enter your PIN to restore your chats, or else", shown: true }]), PIN)).toMatchObject({ asks: "nothing" });
  });

  it("a dialog whose box cannot be used yet is busy, and two such dialogs are unclear", () => {
    expect(asks(seen([box({ shown: false, dialogs: [DIALOG] })], [restore]), PIN)).toEqual({ asks: "busy", why: "its dialog's boxes are there, but none a person could type into now" });
    expect(asks(seen([], [restore]), PIN)).toEqual({ asks: "busy", why: "its dialog shows no box yet" });
    expect(asks(seen([], [restore, { ...restore, backend: 21 }]), PIN)).toMatchObject({ asks: "unclear" });
  });
});

describe("what a stop records of the page", () => {
  it("each sign-in box by what it is for, what it is called and why it cannot be used; other boxes and frames only counted", () => {
    const page = seen(
      [xUsername({ disabled: true, focusable: false }), xPassword(), box({ label: "Ada Sample's notes" }), box({ type: "search", label: "Search" }), box({ type: "password", inFrame: true, shown: false, focusable: false })],
      [{ backend: DIALOG, label: "Log in to Made-up", shown: true }],
      1,
    );
    expect(shows(page)).toBe('unusable username box "Email or username" (takes no focus, switched off) in the dialog "Log in to Made-up"; usable password box "Password" in the dialog "Log in to Made-up"; unusable password box "" (not shown, in a frame); 2 other boxes; 1 frame');
    expect(shows(seen([]))).toBe("no boxes");
  });
});
