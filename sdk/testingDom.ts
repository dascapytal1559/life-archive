// Where a module's component test starts (a `.test.tsx` naming `// @vitest-environment jsdom`, importing this first),
// as the core's own do: what jsdom lacks for the seam's controls, UI SDK's development warnings failing the test that
// raised them, and each test's page cleared after it (viewer/ui/testing/setup.ts); and every page drawn under React's
// StrictMode, as the page itself is (strict.ts). A module reaches the core through the SDK alone, and this file of it
// in its tests alone (sdk.test.ts holds both).
//
// And the skin's token files for a view that paints in code (docs/skins.md's "Drawn views"): installTokens puts the
// Console skin's and the module's own into the test's page, so the reader resolves a view's palette from them as a
// browser would; readTokens reads them by look, so a test says a view's palette is what it drew before. A test that
// needs only readTokens still names jsdom, since this file sets up a page as it is imported. A view drawn on the
// archive's basemap (sdk/viewer.ts's basemapStyle) names its token file, BASEMAP_TOKENS, beside its own.

import "../viewer/ui/testing/setup.ts";
import "../viewer/ui/testing/strict.ts";

export { BASEMAP_TOKENS, CONSOLE_TOKENS, installTokens, readTokens, type Tokens } from "../viewer/skin/testing/tokens.ts";
/**
 * What the console's page is told as it opens, set by a test of a module's page half (what its `viewerSettings` told it,
 * read through sdk/viewer.ts's moduleSettings). Handed on here because a page's test cannot load sdk/testing.ts: that
 * file reaches the server's own code, which does not load in a page.
 */
export { pageSettings, setPageSettings } from "../viewer/pageSettings.ts";
