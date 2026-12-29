// How a link is labelled on the page (AttachedLinks.tsx's linkWords): his words, else the page's title, else the site;
// beside the label, what it left out.

import { expect, it } from "vitest";
import { linkWords } from "./AttachedLinks.tsx";

it("labels a link by his words, else the page's title, else the site, and says the rest beside it", () => {
  expect(linkWords({ caption: "The moons one", title: "A made-up talk", site: "example.com" })).toEqual({ label: "The moons one", beside: "A made-up talk · example.com" });
  expect(linkWords({ caption: "The moons one", title: null, site: "example.com" })).toEqual({ label: "The moons one", beside: "example.com" });
  expect(linkWords({ caption: null, title: "A made-up talk", site: "example.com" })).toEqual({ label: "A made-up talk", beside: "example.com" });
  expect(linkWords({ caption: null, title: null, site: "example.com" })).toEqual({ label: "example.com", beside: "" });
});
