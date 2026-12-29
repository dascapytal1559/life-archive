// The answer page's words read for a balance, an expiry or a refusal, and shown with card numbers taken out. The
// pages' words are made up in the shape the site was seen to answer in (the first live check reads the real one).

import { expect, it } from "vitest";
import { centsOf, dayIn, freshLines, readAnswer, withoutDigits } from "./answer.ts";

it("reads the balance in whole cents and the expiry day from what the press made new", () => {
  expect(readAnswer("Card balance\nAvailable balance: $1,250.50\nExpiry date: 20/01/2029")).toEqual({ kind: "balance", cents: 125050, expires: "2029-01-20" });
  expect(readAnswer("Your balance is $25")).toEqual({ kind: "balance", cents: 2500, expires: null });
  expect(readAnswer("Balance $0.05\nExpires 3 March 2031")).toEqual({ kind: "balance", cents: 5, expires: "2031-03-03" });
});

it("tells a refusal, a block and a page it cannot read apart", () => {
  expect(readAnswer("The card number or PIN is invalid.")).toEqual({ kind: "refused" });
  expect(readAnswer("Invalid card details")).toEqual({ kind: "refused" });
  expect(readAnswer("access denied: you don't have permission to access this page")).toEqual({ kind: "blocked" });
  expect(readAnswer("Processing your request")).toEqual({ kind: "unread" });
  expect(readAnswer("")).toEqual({ kind: "unread" });
});

it("leaves out the form's own words, which say nothing of the answer", () => {
  const form = "Enter your Card Number and PIN\nI'm not a robot\nCheck card balance";
  expect(freshLines(form, `${form}\nThe PIN is incorrect.`)).toBe("The PIN is incorrect.");
});

it("reads days and money only when they are real", () => {
  expect([dayIn("31/02/2029"), dayIn("2029-13-01"), dayIn("5 Sept 2029"), dayIn("no day")]).toEqual([null, null, "2029-09-05", null]);
  expect([centsOf("$12.5"), centsOf("1,000"), centsOf("12.345"), centsOf("abc")]).toEqual([1250, 100000, null, null]);
});

it("takes every run of four or more digits out of the words shown, and the card's own digits wherever they stand", () => {
  const shown = withoutDigits("Card 6280000123459104 PIN 5501, balance $25.00 on 2026-12-18, ref 12 34 56", ["62800", "5501"]);
  expect(shown).not.toMatch(/\d{4}/);
  expect(shown).toContain("$25.00");
});
