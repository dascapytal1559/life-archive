// Where a component's test starts (a `.test.tsx` naming `// @vitest-environment jsdom`, importing this first): what
// jsdom lacks for the controls of the seam (docs/skins.md), as UI SDK's own guide lists it
// (node_modules/@ui-sdk/core/skills/ui-sdk/references/testing.md), and each test's page cleared after it.

import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
// The library's development warnings fail the test that raised them.
globalThis.__UI_SDK_STRICT__ = true;

/**
 * Whether the page is jsdom's, which lays nothing out and plays no motion, and not a real browser's: the same tests run
 * in both (docs/browsers.md, "The seam's tests in real browsers"). For a test that must stand in for what jsdom lacks.
 */
export const SIMULATED_PAGE = navigator.userAgent.includes("jsdom");

if (SIMULATED_PAGE) {
  // Assigned, not filled in where missing: jsdom has some of these without the part that matters.
  HTMLElement.prototype.showPopover = function () {};
  HTMLElement.prototype.hidePopover = function () {};
  Element.prototype.getAnimations = () => [];
  Element.prototype.scrollIntoView = function () {};
  Element.prototype.scrollTo = function () {};
  Element.prototype.checkVisibility = () => true;
  Element.prototype.getClientRects = () => [] as unknown as DOMRectList;
  document.elementFromPoint = () => null;
  document.elementsFromPoint = () => [];
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia;
  // A popup in the browser's top layer is on the page for a test to find.
  document.head.append(Object.assign(document.createElement("style"), { textContent: "[popover] { display: block !important }" }));
}

afterEach(cleanup);
