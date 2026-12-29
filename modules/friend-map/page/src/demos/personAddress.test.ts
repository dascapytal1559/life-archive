// A person named in friend-map's address (?person=, how the Events calendar opens someone in Friend Map): read once as
// the page opens, their panel opened, and the address then left without it.

import { describe, expect, it } from "vitest";
import { personAsked, withoutPerson } from "./personAddress.ts";

describe("a person named in friend-map's address", () => {
  it("is the person ?person= names, by their id", () => {
    expect(personAsked("?person=7")).toBe(7);
    expect(personAsked("?theme=dark&person=12")).toBe(12);
  });

  it("is nobody for an address that names none, or names them by anything but an id", () => {
    expect(personAsked("")).toBeNull();
    expect(personAsked("?person=")).toBeNull();
    expect(personAsked("?person=Ada%20Sample")).toBeNull();
    expect(personAsked("?person=-3")).toBeNull();
    expect(personAsked("?person=99999999999999999999")).toBeNull();
  });

  it("leaves the address without it once read, everything else kept", () => {
    expect(withoutPerson({ pathname: "/life-archive/pages/friend-map/spider", search: "?person=7&theme=dark", hash: "#top" })).toBe("/life-archive/pages/friend-map/spider?theme=dark#top");
    expect(withoutPerson({ pathname: "/life-archive/pages/friend-map/", search: "?person=7", hash: "" })).toBe("/life-archive/pages/friend-map/");
  });
});
