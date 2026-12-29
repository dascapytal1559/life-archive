import "./friendMap.tokens.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { provideApp } from "./appApi.ts";
import { httpApp } from "./appHttp.ts";
import { archiveApi, provideArchive } from "./archiveApi.ts";
import { httpArchive } from "./archiveHttp.ts";
import { BackendRefused } from "./BackendRefused.tsx";
import { NoBackend } from "./NoBackend.tsx";
import { shakeHands, takesEdits } from "./contract/handshake.ts";
import { demoAt } from "./demos/catalog.ts";
import { openingReads } from "./demos/mapReads.ts";
import { demoMode, forgetOldDemoMode } from "./demoMode.ts";
import { address, appPath } from "./mount.ts";
import { ReadOnly } from "./readOnly.ts";
import { startSaving } from "./savedStore.ts";
import { homeAddress } from "./views.ts";

// The app's page, on the server's archive, or in the life archive's demo over
// its backend (../demo/main.tsx, which says so first: demoMode.ts).

// The map views (each at its path, see views.ts): the bare address, /, is rewritten to the one the page opens on.
const { pathname, search, hash } = window.location;
const home = homeAddress({ pathname: appPath(pathname), search, hash });
if (home) window.history.replaceState(null, "", address(home));
provideArchive(httpArchive);
provideApp(httpApp);
// What the first screen draws is asked for at once, alongside the backend's handshake, which decides only whether it
// is drawn (a backend that refuses it, or is down, is told so without it), but what the map is drawn from, asked the
// moment the handshake answers:
//   - the page's shell (Demos.tsx, and everything it holds but the views), drawn only once it is here: never behind a
//     placeholder, which React holds up for a moment even when what it waits for has come, and then for 300 ms;
//   - the code of the view the address names (demos/catalog.ts), as if the backend offered every view: the view drawn
//     is the one it names among those the backend offers, which differs only where the backend lacks what that view
//     reads, and whose code is then fetched once the handshake has said so; one whose fetch had already failed by then
//     is fetched again once, and the view drawn says so with Retry if that fails too, or if it fails while drawn
//     (demos/ViewFailed.tsx);
//   - what the map is drawn from (demos/mapReads.ts: the map, the settings and the tags): the map and the tags, which
//     the view, the Query bar and a person's panel then share (useArchive.ts's keptForVersion: one download each,
//     however many ask; a failure is not kept, so the view asks again and says why), and the settings, which the
//     opening view takes (appHttp.ts), every later one downloading them afresh. Asked only once the handshake has
//     answered, so they are of the archive as its `since` says or later: the change stream, opened later from that
//     `since` (archiveHttp.ts's follow), tells of whatever landed after it, and a page load downloads the map once.
//     Asked alongside it, the map could be built before the handshake was answered (the server builds it in one go,
//     answering nothing else meanwhile), and a change between the two would never be heard. Not waited for here, so
//     the page's header is drawn however long the map takes.
// The shell is held in an object, not a capitalized name of its own, which React Refresh would take for a component:
// that would make this entry take hot updates itself, running createRoot again on every edit beneath it, not reloading
// the page.
const path = appPath(window.location.pathname);
const shell = import("./demos/Demos.tsx");
const opening = demoAt(path, demoMode).load();
// Waited for only when there is a backend to draw.
for (const asked of [shell, opening]) asked.catch(() => {});

// The backend's handshake, before anything is drawn or counted: what it serves, its time zone (src/contract/) and
// where its change stream starts.
const shaken = await shakeHands(archiveApi);
if (shaken === null) openingReads().catch(() => {});
// The old Demo switch's choice (demo mode kept per browser) is gone.
forgetOldDemoMode();
// The Spider web's settings are kept on the server; a demo keeps its visitor's in the browser (savedStore.ts), and asks
// the server for none.
if (!demoMode) startSaving();
const page = shaken === null ? (await Promise.all([shell, demoAt(path, demoMode).load().catch(() => undefined)]))[0] : null;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {shaken !== null ? (
      "refused" in shaken ? <BackendRefused why={shaken.refused} /> : <NoBackend why={shaken.down} />
    ) : (
      <ReadOnly.Provider value={!takesEdits()}>
        {page && <page.Demos />}
      </ReadOnly.Provider>
    )}
  </StrictMode>,
);
