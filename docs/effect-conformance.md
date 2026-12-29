# Every file against the Effect rule

The check of 10 November 2026: every source file of `server/` and `modules/` against docs/effect.md's rule ("Which side of the rule"), the day the captain made that rule permanent ("ok if C is systematic we'll go C").
It is a record of that check, not a list that grants anything: a file fits because the rule says it does, and a file added later is held to the rule, not to this table.

## What was checked

The files are every source file git tracks under `server/` and `modules/`, tests, fixtures and testing helpers aside: the 621 of the scout's inventory of 9 November 2026, less the ten of the Shopping module removed since, and with the two pages' files added since (`modules/friend-map/viewer/hide.ts`, `modules/journal/viewer/links.ts`), less the module manager's deleted files: **599 files**.

Each is on one side, by what it is responsible for (docs/effect.md):

- **Effect, 118 files, and both, 4 files** (plain logic beside an Effect program's steps): the server's Layer and edges, the sync runner, the live connectors, Codex, the NAS backup, the services, the routes, the editors and the MCP tools, the modules' work and jobs. Every file whose only Effect is `Effect.gen`, `fn`, `sync`, `succeed`, `try` or `fail` (twenty) was read, to find plain logic in Effect's clothing: each is a route or part of one, a `TableEditor`, an MCP tool, a module's `work`, a step of one program (grok-calls' `renderCall`, rituals' `validated`), or a Schema default (`server/settings.ts`). None is.
- **Plain, 270 files:** pure logic, node:sqlite rules and stores, native helpers, a command's main, types and constants. None keeps a timer (the server's one `setTimeout` is the SQL reader's kill at its limit, `modules/friend-map/server/sqlQuery.ts`, a deadline on one child within one call), retries, runs in the background, or holds a resource past the call that opened it: everything a file opens (a temporary folder, a database, a file handle, a zip, a child process) is let go in a `finally` of that call, closed by the caller that holds its handle, or handed on by an opener (`openArchive`, `openCore`). A child process a plain file starts is waited for in that call; an `AbortSignal` is one request's own deadline.
  The 27 that own something across awaits (the scout's list for the move it called A: the importers, the SQL reader, the iPhone backup's copy, the PDF reader, the backups, the migration, the media store, the zip reader, the durable writes, the commands) were each read for that, and for tests that run them through success and a failure.
- **Outside the rule, 207 files:** the pages, the demo and the wire types (204), and shell and Swift (3).
- **The edges:** every call outside `server/effectRuntime.ts` that runs an Effect program (`Effect.runPromise*`, `runSync`, `runFork`) is one docs/effect.md names: a request with its services (`server/jsonApi.ts`, `server/mcp/http.ts`), a connector's process (`server/connectors/runtime.ts`), a command reading its program's `Exit` (grok-calls' `command.ts`, rituals' `src/cli.ts`), a synchronous read (`readRitualsNow`).

## What it found

- **Two misfits, both fixed with a test and no change to what runs.** Two plain files had no test of their contract, which the rule asks of plain code that holds something: your photo's files (`modules/friend-map/server/page/mePhoto.ts`, a native helper: one photo kept, a HEIC conversion's working files gone when it fails), now `mePhoto.test.ts`; and the old paths' hand-on, a command's main (the same arguments and exit code, SIGTERM passed on), with `server/handOn.test.ts`, which went with the old paths on 26 November 2026.
- **Where the rule's words were wrong, docs/effect.md says it now,** so the rule has no unnamed exception:
  - "pure logic" is a function that cannot fail but by a bug and does not wait; a check that can fail, used only by one Effect program, is that program's step and may be an Effect (`renderCall`, `validated`, `readMemoIndex`, `loadPolicies`, `readPlayback`).
  - a native helper's "complete, tested" contract is spelled out (released in a `finally`, a handle closed by its caller, an opener handing on; a deadline on its one call; tests through success and a failure).
  - a command's main may be plain when what it holds ends with it (its handles closed in a `finally`, or its signals passed on to the one process it hands on to); one that must let something go on a signal uses `runMain`.
  - plain code runs Effect at the edges `effectRuntime.ts` gives and at four other named ones, not "only through `effectRuntime.ts`", which was never true of `serve`.
  - in a route, a plain rule's thrown route errors are lifted by `answering`, not each wrapped in `Effect.try`.
  - a backoff that is only a lookup of stored failures (the history import's `backoffDelay`) is plain.
  - why `Route` and `TableEditor` are Effect contracts.
- **Follow-ups, not changed here:** `server/main.ts`'s header still describes the retired friend-map frontend's server; `cursor` in `server/viewer/content.ts` is unused (gone with that file on 18 November 2026, when its route went to the AI usage module, `modules/ai-usage/server/http.ts`).

Outside the scout's inventory, the rule covers `src/` (pure helpers and the contract: plain), `sdk/` (the module SDK: `sdk/server.ts` hands modules the Effect contracts and services, the rest types and plain helpers), `tools/` (the demo's build and recording are Effect edges with `runMain`; the rest plain one-shot commands) and `viewer/` (outside: the page). They were scanned the same way, with no misfit, and are not listed below.

## The files

Side is the side of the rule a file is on; a reason is given where the side is not plain from the file's place (a route, a service, a rule), and for every file read by hand.

The AI usage module's files were the core's at the check (`server/llm/`, the agents' two connectors and their shared pass, the event index, its content path and calendar rows, the transcripts, the core's nightly work, the LLM table and the warehouse's, and the session's route); since the module was made, on 18 November 2026, they are listed under it at their new paths on the side the check gave them, with the module's new files and the warehouse's files made after the check (its causes, T3's usage and limits, the Usage tab's answer) judged by the same rule, and the core's three new files (`archive/commandOptions.ts`, `connectors/eventOrder.ts`, `connectors/settled.ts`, the last two taken out of the files that moved) under `server`.

### modules/ai-usage

| File | Side | Fits | Why |
| --- | --- | --- | --- |
| `cli.ts` | Effect | fits |  |
| `connectors/grok-bot/entries.ts` | plain | fits |  |
| `connectors/grok-bot/main.ts` | plain | fits |  |
| `connectors/grok-bot/manifest.ts` | plain | fits |  |
| `connectors/grok-bot/read.ts` | plain | fits |  |
| `connectors/llm-sessions/entries.ts` | plain | fits |  |
| `connectors/llm-sessions/main.ts` | plain | fits |  |
| `connectors/llm-sessions/manifest.ts` | plain | fits |  |
| `connectors/llm-sessions/read.ts` | plain | fits |  |
| `demo.ts` | outside | fits | page, demo or wire code |
| `module.ts` | plain | fits |  |
| `server/calendar.ts` | plain | fits |  |
| `server/commands.ts` | plain | fits |  |
| `server/content.ts` | plain | fits |  |
| `server/conversations.ts` | Effect | fits |  |
| `server/db.ts` | plain | fits |  |
| `server/demoRecord.ts` | outside | fits | page, demo or wire code |
| `server/events.ts` | plain | fits |  |
| `server/folders.ts` | plain | fits |  |
| `server/http.ts` | Effect | fits | request composition (a route or part of one); its plain rules are lifted once |
| `server/nightly.ts` | Effect | fits |  |
| `server/privacy.ts` | plain | fits |  |
| `server/sessionCopies.ts` | Effect | fits |  |
| `server/tabs/llmTab.ts` | plain | fits |  |
| `server/tabs/tabs.ts` | plain | fits |  |
| `server/tabs/warehouseTabs.ts` | plain | fits |  |
| `server/transcripts.ts` | Effect | fits |  |
| `server/usage.ts` | plain | fits |  |
| `server/warehouse/attribution.ts` | plain | fits |  |
| `server/warehouse/causes.ts` | plain | fits |  |
| `server/warehouse/claude.ts` | plain | fits |  |
| `server/warehouse/codex.ts` | plain | fits |  |
| `server/warehouse/context.ts` | plain | fits |  |
| `server/warehouse/firstmate.ts` | plain | fits |  |
| `server/warehouse/grok.ts` | plain | fits |  |
| `server/warehouse/markers.ts` | plain | fits |  |
| `server/warehouse/pass.ts` | Effect | fits |  |
| `server/warehouse/pi.ts` | plain | fits |  |
| `server/warehouse/provenance.ts` | plain | fits |  |
| `server/warehouse/rules.ts` | plain | fits |  |
| `server/warehouse/sources.ts` | plain | fits |  |
| `server/warehouse/t3Limits.ts` | plain | fits |  |
| `server/warehouse/t3Pass.ts` | Effect | fits |  |
| `server/warehouse/t3Usage.ts` | Effect | fits |  |
| `server/warehouse/tags.ts` | plain | fits |  |
| `server/warehouse/types.ts` | plain | fits |  |
| `server/warehouse/views.ts` | plain | fits |  |
| `server/warehouse/warehouse.ts` | Effect | fits |  |
| `server/write.ts` | plain | fits |  |

### modules/exercise

| File | Side | Fits | Why |
| --- | --- | --- | --- |
| `cli.ts` | Effect | fits |  |
| `connectors/polar-export/main.ts` | plain | fits |  |
| `connectors/polar-export/manifest.ts` | plain | fits |  |
| `connectors/polar-export/read.ts` | plain | fits |  |
| `connectors/polar-export/session.ts` | plain | fits |  |
| `connectors/polar/api.ts` | Effect | fits |  |
| `connectors/polar/exercise.ts` | plain | fits |  |
| `connectors/polar/login.ts` | Effect | fits |  |
| `connectors/polar/loginCommand.ts` | Effect | fits |  |
| `connectors/polar/main.ts` | plain | fits |  |
| `connectors/polar/manifest.ts` | plain | fits |  |
| `connectors/polar/read.ts` | Effect | fits |  |
| `connectors/polar/secrets.ts` | Effect | fits |  |
| `connectors/polar/settings.ts` | plain | fits |  |
| `demo.ts` | outside | fits | page, demo or wire code |
| `module.ts` | plain | fits |  |
| `server/activities.ts` | plain | fits |  |
| `server/agents.ts` | Effect | fits |  |
| `server/apply.ts` | plain | fits |  |
| `server/calendar.ts` | plain | fits |  |
| `server/cesium.ts` | Effect | fits | request composition (a route or part of one); its plain rules are lifted once |
| `server/corrections.ts` | plain | fits |  |
| `server/db.ts` | plain | fits |  |
| `server/delete.ts` | Effect | fits |  |
| `server/deletedWorkouts.ts` | plain | fits |  |
| `server/demoRecord.ts` | outside | fits | page, demo or wire code |
| `server/http.ts` | Effect | fits |  |
| `server/maps/download.ts` | Effect | fits |  |
| `server/maps/extract.ts` | plain | fits |  |
| `server/maps/http.ts` | Effect | fits | request composition (a route or part of one); its plain rules are lifted once |
| `server/maps/regions.ts` | plain | fits |  |
| `server/maps/tiles.ts` | both | fits | the `Maps` service tag over a plain file store |
| `server/playback.ts` | Effect | fits | a step of one Effect program, used only by it (exercise's route); its projection is plain |
| `server/privacy.ts` | plain | fits |  |
| `server/rituals.ts` | plain | fits |  |
| `server/service.ts` | Effect | fits |  |
| `server/settings.ts` | plain | fits |  |
| `server/track.ts` | plain | fits |  |
| `server/workoutEdits.ts` | Effect | fits | a `TableEditor`; one `Effect.sync` around the plain node:sqlite write path |
| `server/workoutIndex.ts` | plain | fits |  |
| `server/workouts.ts` | plain | fits |  |
| `server/workoutsTab.ts` | plain | fits |  |
| `server/zones.ts` | plain | fits |  |
| `services.ts` | Effect | fits | the services it gives other modules, the core's `modules/services.ts` at the check |
| `viewer.tsx` | outside | fits | page, demo or wire code |
| `viewer/DeleteActivity.tsx` | outside | fits | page, demo or wire code |
| `viewer/Drawings.tsx` | outside | fits | page, demo or wire code |
| `viewer/ExerciseSection.tsx` | outside | fits | page, demo or wire code |
| `viewer/Gym.tsx` | outside | fits | page, demo or wire code |
| `viewer/Pillars.tsx` | outside | fits | page, demo or wire code |
| `viewer/RouteMap.tsx` | outside | fits | page, demo or wire code |
| `viewer/WeekChart.tsx` | outside | fits | page, demo or wire code |
| `viewer/Zone2.tsx` | outside | fits | page, demo or wire code |
| `viewer/format.ts` | outside | fits | page, demo or wire code |
| `viewer/mapStyle.ts` | outside | fits | page, demo or wire code |
| `viewer/maplibre.ts` | outside | fits | page, demo or wire code |
| `viewer/pillars.ts` | outside | fits | page, demo or wire code |
| `viewer/place.ts` | outside | fits | page, demo or wire code |
| `viewer/playback/Playback.tsx` | outside | fits | page, demo or wire code |
| `viewer/playback/camera.ts` | outside | fits | page, demo or wire code |
| `viewer/playback/localScene.ts` | outside | fits | page, demo or wire code |
| `viewer/playback/photorealScene.ts` | outside | fits | page, demo or wire code |
| `viewer/playback/scene.ts` | outside | fits | page, demo or wire code |
| `viewer/playback/terrainSampler.ts` | outside | fits | page, demo or wire code |
| `viewer/playback/timeline.ts` | outside | fits | page, demo or wire code |
| `wire.ts` | outside | fits | page, demo or wire code |

### modules/folder-history

| File | Side | Fits | Why |
| --- | --- | --- | --- |
| `module.ts` | plain | fits |  |
| `server/commands.ts` | plain | fits |  |
| `server/folderHistory.ts` | Effect | fits |  |

### modules/friend-map

| File | Side | Fits | Why |
| --- | --- | --- | --- |
| `connectors/addressBook.ts` | plain | fits | native helper; let go in `finally`, tested |
| `connectors/appDb.ts` | plain | fits |  |
| `connectors/call-history/main.ts` | plain | fits |  |
| `connectors/call-history/manifest.ts` | plain | fits |  |
| `connectors/call-history/read.ts` | plain | fits | native helper; let go in `finally`, tested; run in the host's child process |
| `connectors/connectors.ts` | plain | fits |  |
| `connectors/discord-package/main.ts` | plain | fits |  |
| `connectors/discord-package/manifest.ts` | plain | fits |  |
| `connectors/discord-package/read.ts` | plain | fits | native helper; let go in `finally`, tested; run in the host's child process |
| `connectors/facebook-dyi/main.ts` | plain | fits |  |
| `connectors/facebook-dyi/manifest.ts` | plain | fits |  |
| `connectors/facebook-dyi/read.ts` | plain | fits |  |
| `connectors/imessage-db/main.ts` | plain | fits |  |
| `connectors/imessage-db/manifest.ts` | plain | fits |  |
| `connectors/imessage-db/read.ts` | plain | fits | native helper; let go in `finally`, tested; run in the host's child process |
| `connectors/imessage-db/typedstream.ts` | plain | fits |  |
| `connectors/instagram-dyi/main.ts` | plain | fits |  |
| `connectors/instagram-dyi/manifest.ts` | plain | fits |  |
| `connectors/instagram-dyi/read.ts` | plain | fits |  |
| `connectors/iphoneBackup.ts` | plain | fits | native helper; let go in `finally`, tested; a handle its caller closes |
| `connectors/matrix-bridge/bridgeDb.ts` | plain | fits |  |
| `connectors/matrix-bridge/client.ts` | plain | fits | native helper; let go in `finally`, tested; a deadline per request, its caller's signal |
| `connectors/matrix-bridge/main.ts` | plain | fits |  |
| `connectors/matrix-bridge/manifest.ts` | plain | fits |  |
| `connectors/matrix-bridge/map.ts` | plain | fits |  |
| `connectors/matrix-bridge/read.ts` | Effect | fits |  |
| `connectors/matrix-bridge/rig.ts` | plain | fits |  |
| `connectors/matrix-whatsapp/main.ts` | plain | fits |  |
| `connectors/matrix-whatsapp/manifest.ts` | plain | fits |  |
| `connectors/messenger-export/main.ts` | plain | fits |  |
| `connectors/messenger-export/manifest.ts` | plain | fits |  |
| `connectors/messenger-export/read.ts` | plain | fits | native helper; let go in `finally`, tested; run in the host's child process |
| `connectors/metaDyi.ts` | plain | fits | native helper; let go in `finally`, tested |
| `connectors/metaDyiParts.ts` | plain | fits |  |
| `connectors/protobuf.ts` | plain | fits |  |
| `connectors/signal-export/main.ts` | plain | fits |  |
| `connectors/signal-export/manifest.ts` | plain | fits |  |
| `connectors/signal-export/read.ts` | plain | fits |  |
| `connectors/wechat-ios/extract.ts` | plain | fits | native helper; let go in `finally`, tested |
| `connectors/wechat-ios/main.ts` | plain | fits |  |
| `connectors/wechat-ios/manifest.ts` | plain | fits |  |
| `connectors/wechat-ios/read.ts` | plain | fits | native helper; let go in `finally`, tested; run in the host's child process |
| `connectors/wechat-ios/records.ts` | plain | fits |  |
| `connectors/whatsapp-db/macCalls.ts` | Effect | fits |  |
| `connectors/whatsapp-db/macCallsJob.ts` | plain | fits |  |
| `connectors/whatsapp-db/main.ts` | plain | fits |  |
| `connectors/whatsapp-db/manifest.ts` | plain | fits |  |
| `connectors/whatsapp-db/read.ts` | plain | fits | native helper; let go in `finally`, tested; run in the host's child process |
| `connectors/x-archive/main.ts` | plain | fits |  |
| `connectors/x-archive/manifest.ts` | plain | fits |  |
| `connectors/x-archive/read.ts` | plain | fits | native helper; let go in `finally`, tested; run in the host's child process |
| `demo.ts` | outside | fits | page, demo or wire code |
| `jobs/cua-exports.ts` | Effect | fits |  |
| `jobs/cuaExports/agent/event.sh` | outside | fits | shell or Swift |
| `jobs/cuaExports/bridge.ts` | Effect | fits |  |
| `jobs/cuaExports/live.ts` | Effect | fits |  |
| `jobs/cuaExports/plan.ts` | plain | fits |  |
| `jobs/cuaExports/round.ts` | Effect | fits |  |
| `jobs/mac-imports.ts` | Effect | fits |  |
| `jobs/macImports/copy.ts` | Effect | fits | the copies' coordination; `newestRow` a step of the round |
| `jobs/macImports/live.ts` | plain | fits |  |
| `jobs/macImports/round.ts` | Effect | fits |  |
| `jobs/sources.ts` | plain | fits |  |
| `module.ts` | plain | fits |  |
| `page/demo/main.tsx` | outside | fits | page, demo or wire code |
| `page/src/ActivityChart.tsx` | outside | fits | page, demo or wire code |
| `page/src/BackendRefused.tsx` | outside | fits | page, demo or wire code |
| `page/src/CatchUps.tsx` | outside | fits | page, demo or wire code |
| `page/src/DemoMode.tsx` | outside | fits | page, demo or wire code |
| `page/src/DraftBox.tsx` | outside | fits | page, demo or wire code |
| `page/src/GroupChat.tsx` | outside | fits | page, demo or wire code |
| `page/src/IconPicker.tsx` | outside | fits | page, demo or wire code |
| `page/src/Identicon.tsx` | outside | fits | page, demo or wire code |
| `page/src/NameChips.tsx` | outside | fits | page, demo or wire code |
| `page/src/NamesMenu.tsx` | outside | fits | page, demo or wire code |
| `page/src/NoBackend.tsx` | outside | fits | page, demo or wire code |
| `page/src/PeoplePanel.tsx` | outside | fits | page, demo or wire code |
| `page/src/PersonFields.tsx` | outside | fits | page, demo or wire code |
| `page/src/PersonGroups.tsx` | outside | fits | page, demo or wire code |
| `page/src/PersonParts.tsx` | outside | fits | page, demo or wire code |
| `page/src/Timeline.tsx` | outside | fits | page, demo or wire code |
| `page/src/ViewSettings.tsx` | outside | fits | page, demo or wire code |
| `page/src/ViewSwitcher.tsx` | outside | fits | page, demo or wire code |
| `page/src/activity.ts` | outside | fits | page, demo or wire code |
| `page/src/appApi.ts` | outside | fits | page, demo or wire code |
| `page/src/appHttp.ts` | outside | fits | page, demo or wire code |
| `page/src/archive.ts` | outside | fits | page, demo or wire code |
| `page/src/archiveApi.ts` | outside | fits | page, demo or wire code |
| `page/src/archiveHttp.ts` | outside | fits | page, demo or wire code |
| `page/src/aspiring.ts` | outside | fits | page, demo or wire code |
| `page/src/callRecords.ts` | outside | fits | page, demo or wire code |
| `page/src/calls.ts` | outside | fits | page, demo or wire code |
| `page/src/catchUps.ts` | outside | fits | page, demo or wire code |
| `page/src/changeChip.ts` | outside | fits | page, demo or wire code |
| `page/src/chatDays.ts` | outside | fits | page, demo or wire code |
| `page/src/contract/handshake.ts` | outside | fits | page, demo or wire code |
| `page/src/contract/schema.ts` | outside | fits | page, demo or wire code |
| `page/src/contract/shape.ts` | outside | fits | page, demo or wire code |
| `page/src/demo/defaults.ts` | outside | fits | page, demo or wire code |
| `page/src/demo/examples.ts` | outside | fits | page, demo or wire code |
| `page/src/demo/query.ts` | outside | fits | page, demo or wire code |
| `page/src/demoMode.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/AddAspiring.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/ChangesPanel.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/City.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/Compass.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/Curve.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/Demos.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/FindBox.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/HidePanel.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/Methodology.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/Orbits.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/Orbits3D.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/QueryBar.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/Reciprocity.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/River.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/SunPhoto.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/TimeRiver.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/WebLayer.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/addressChoice.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/changesList.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/cityCamera.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/cityGl.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/cityLayout.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/cityScene.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/closeness.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/decisions.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/find.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/friendCircles.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/hiddenMarks.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/hideChoices.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/mapSize.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/model.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/nameFade.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/namePadding.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/nameRoom.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/orbits3dGl.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/orbits3dNames.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/orbits3dScene.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/orbits3dTour.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/orbitsLayout.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/orbitsSky.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/orbitsTheme.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/orbitsZoom.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/page.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/palette.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/panelGlow.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/personAddress.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/queryBar.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/reachGlow.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/ringColours.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/riverLayout.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/themeColour.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/timeRiver.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/topNames.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/trend.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/view.tsx` | outside | fits | page, demo or wire code |
| `page/src/demos/webChoreography.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/webColour.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/webDraw.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/webEyes.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/webGeometry.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/webHold.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/webLook.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/webRig.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/webShadow.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/webSpider.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/webStrength.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/webStyle.ts` | outside | fits | page, demo or wire code |
| `page/src/demos/webTheme.ts` | outside | fits | page, demo or wire code |
| `page/src/drafts.ts` | outside | fits | page, demo or wire code |
| `page/src/errors.ts` | outside | fits | page, demo or wire code |
| `page/src/eventWords.ts` | outside | fits | page, demo or wire code |
| `page/src/groupName.ts` | outside | fits | page, demo or wire code |
| `page/src/iconDraft.ts` | outside | fits | page, demo or wire code |
| `page/src/identicon.ts` | outside | fits | page, demo or wire code |
| `page/src/invalidInput.ts` | outside | fits | page, demo or wire code |
| `page/src/keptSetting.ts` | outside | fits | page, demo or wire code |
| `page/src/locations.ts` | outside | fits | page, demo or wire code |
| `page/src/main.tsx` | outside | fits | page, demo or wire code |
| `page/src/mount.ts` | outside | fits | page, demo or wire code |
| `page/src/nameChips.ts` | outside | fits | page, demo or wire code |
| `page/src/names.ts` | outside | fits | page, demo or wire code |
| `page/src/pageQuery.ts` | outside | fits | page, demo or wire code |
| `page/src/personHistory.ts` | outside | fits | page, demo or wire code |
| `page/src/platformNames.ts` | outside | fits | page, demo or wire code |
| `page/src/readOnly.ts` | outside | fits | page, demo or wire code |
| `page/src/savedSettings.ts` | outside | fits | page, demo or wire code |
| `page/src/savedStore.ts` | outside | fits | page, demo or wire code |
| `page/src/settings.ts` | outside | fits | page, demo or wire code |
| `page/src/showGroups.ts` | outside | fits | page, demo or wire code |
| `page/src/shownNames.ts` | outside | fits | page, demo or wire code |
| `page/src/time.ts` | outside | fits | page, demo or wire code |
| `page/src/untouched.ts` | outside | fits | page, demo or wire code |
| `page/src/usage.ts` | outside | fits | page, demo or wire code |
| `page/src/useArchive.ts` | outside | fits | page, demo or wire code |
| `page/src/viewSettings.ts` | outside | fits | page, demo or wire code |
| `page/src/views.ts` | outside | fits | page, demo or wire code |
| `server/addressBookNotes.ts` | plain | fits | native helper; let go in `finally`, tested |
| `server/archiving.ts` | plain | fits |  |
| `server/beforeImport.ts` | plain | fits |  |
| `server/brought.ts` | plain | fits |  |
| `server/calendarPush.ts` | plain | fits |  |
| `server/calendarRows.ts` | plain | fits |  |
| `server/calendarView.ts` | plain | fits |  |
| `server/calls.ts` | plain | fits |  |
| `server/catchUps.ts` | plain | fits |  |
| `server/changeLog.ts` | plain | fits |  |
| `server/chat.ts` | Effect | fits | request composition (a route or part of one); its plain rules are lifted once |
| `server/checkData.ts` | plain | fits |  |
| `server/cli/calls.ts` | plain | fits |  |
| `server/cli/chats.ts` | plain | fits | node:sqlite rules; one `fetch` with its own deadline |
| `server/cli/context.ts` | plain | fits |  |
| `server/cli/people.ts` | plain | fits |  |
| `server/commands.ts` | plain | fits |  |
| `server/content.ts` | plain | fits |  |
| `server/contentReads.ts` | plain | fits |  |
| `server/dayChats.ts` | plain | fits |  |
| `server/db.ts` | plain | fits |  |
| `server/demoRecord.ts` | outside | fits | page, demo or wire code |
| `server/drafts.ts` | plain | fits |  |
| `server/dryRun.ts` | plain | fits |  |
| `server/edits.ts` | plain | fits |  |
| `server/firstContact.ts` | plain | fits |  |
| `server/friendMap.ts` | Effect | fits |  |
| `server/http.ts` | Effect | fits | request composition (a route or part of one); its plain rules are lifted once; the change stream and the query writer's retry |
| `server/importStatus.ts` | plain | fits |  |
| `server/locations.ts` | plain | fits |  |
| `server/manualCalls.ts` | plain | fits |  |
| `server/mapFacts.ts` | plain | fits |  |
| `server/messengerPhoneChats.ts` | plain | fits |  |
| `server/migrated.ts` | plain | fits |  |
| `server/names.ts` | plain | fits | the core's `archive/names.ts` at the check, friend map's since |
| `server/page/mePhoto.ts` | plain | fits | native helper; let go in `finally`, tested (fixed: `mePhoto.test.ts` added) |
| `server/page/pageApi.ts` | Effect | fits | request composition (a route or part of one); its plain rules are lifted once |
| `server/page/savedSettingsPlugin.ts` | plain | fits |  |
| `server/page/scoring.ts` | Effect | fits | request composition (a route or part of one); its plain rules are lifted once; scoring itself is plain |
| `server/page/settings.ts` | plain | fits |  |
| `server/page/usage.ts` | plain | fits |  |
| `server/page/viewSettings.ts` | plain | fits |  |
| `server/people.ts` | plain | fits |  |
| `server/peopleEdits.ts` | Effect | fits | a `TableEditor`; one `Effect.sync` around the plain node:sqlite write path |
| `server/personFields.ts` | plain | fits |  |
| `server/personName.ts` | plain | fits |  |
| `server/personRecordMigration.ts` | plain | fits |  |
| `server/platformExports.ts` | plain | fits | native helper; let go in `finally`, tested |
| `server/platformsDoc.ts` | plain | fits |  |
| `server/privacy.ts` | plain | fits |  |
| `server/query.ts` | plain | fits |  |
| `server/queryWriter.ts` | Effect | fits |  |
| `server/redact.ts` | plain | fits |  |
| `server/routes.ts` | Effect | fits |  |
| `server/schema.ts` | plain | fits |  |
| `server/send.ts` | plain | fits |  |
| `server/sqlQuery.ts` | plain | fits | native helper; let go in `finally`, tested; the kill at its limit is one child's deadline |
| `server/sqlRead.ts` | plain | fits |  |
| `server/stats.ts` | plain | fits |  |
| `server/storage.ts` | plain | fits |  |
| `server/structure.ts` | plain | fits |  |
| `server/tableEdits.ts` | Effect | fits | a `TableEditor`; one `Effect.sync` around the plain node:sqlite write path |
| `server/tabs/callsTab.ts` | plain | fits |  |
| `server/tabs/closeness.ts` | plain | fits |  |
| `server/tabs/hangoutsTab.ts` | plain | fits |  |
| `server/tabs/messagesTab.ts` | plain | fits |  |
| `server/tabs/peopleTab.ts` | plain | fits |  |
| `server/tabs/reads.ts` | plain | fits |  |
| `server/tabs/tagsTab.ts` | plain | fits |  |
| `server/tags.ts` | plain | fits |  |
| `server/write.ts` | plain | fits |  |
| `viewer.tsx` | outside | fits | page, demo or wire code |
| `viewer/FriendMapView.tsx` | outside | fits | page, demo or wire code |
| `viewer/frame.ts` | outside | fits | page, demo or wire code |
| `viewer/hide.ts` (new since the scout) | outside | fits | page, demo or wire code |

### modules/health

| File | Side | Fits | Why |
| --- | --- | --- | --- |
| `cli.ts` | plain | fits |  |
| `module.ts` | Effect | fits |  |
| `server/catalogue.ts` | plain | fits |  |
| `server/everlab.ts` | plain | fits |  |
| `server/http.ts` | Effect | fits |  |
| `server/immunisations.ts` | plain | fits |  |
| `server/import.ts` | plain | fits |  |
| `server/judge.ts` | plain | fits |  |
| `server/labIntervals.ts` | plain | fits |  |
| `server/pdf.ts` | plain | fits | native helper; let go in `finally`, tested |
| `server/pdfLines.swift` | outside | fits | shell or Swift |
| `server/privacy.ts` | plain | fits |  |
| `server/qml.ts` | plain | fits |  |
| `server/rangeAccounts.ts` | plain | fits |  |
| `server/ranges.ts` | plain | fits |  |
| `server/store.ts` | Effect | fits |  |
| `services.ts` | Effect | fits | the services it gives other modules, the core's `modules/services.ts` at the check |
| `viewer.tsx` | outside | fits | page, demo or wire code |
| `viewer/Charts.tsx` | outside | fits | page, demo or wire code |
| `viewer/HealthSection.tsx` | outside | fits | page, demo or wire code |
| `viewer/HealthView.tsx` | outside | fits | page, demo or wire code |
| `viewer/Protection.tsx` | outside | fits | page, demo or wire code |
| `viewer/RangeInfo.tsx` | outside | fits | page, demo or wire code |
| `viewer/Records.tsx` | outside | fits | page, demo or wire code |
| `viewer/dots.ts` | outside | fits | page, demo or wire code |
| `viewer/format.ts` | outside | fits | page, demo or wire code |
| `viewer/freshness.ts` | outside | fits | page, demo or wire code |
| `viewer/grouping.ts` | outside | fits | page, demo or wire code |
| `viewer/tabs.ts` | outside | fits | page, demo or wire code |
| `wire.ts` | outside | fits | page, demo or wire code |

### modules/inspirations

| File | Side | Fits | Why |
| --- | --- | --- | --- |
| `demo.ts` | outside | fits | page, demo or wire code |
| `module.ts` | Effect | fits |  |
| `server/aiTags.ts` | Effect | fits |  |
| `server/changeLog.ts` | plain | fits |  |
| `server/cli.ts` | Effect | fits |  |
| `server/db.ts` | plain | fits |  |
| `server/files.ts` | plain | fits |  |
| `server/http.ts` | Effect | fits | request composition (a route or part of one); its plain rules are lifted once |
| `server/instagram.ts` | Effect | fits |  |
| `server/links.ts` | plain | fits |  |
| `server/part.ts` | plain | fits |  |
| `server/previews.ts` | Effect | fits |  |
| `server/store.ts` | plain | fits |  |
| `server/worker.ts` | Effect | fits |  |
| `viewer.tsx` | outside | fits | page, demo or wire code |
| `viewer/InspirationsPlatforms.tsx` | outside | fits | page, demo or wire code |
| `viewer/InspirationsSection.tsx` | outside | fits | page, demo or wire code |
| `viewer/InspirationsView.tsx` | outside | fits | page, demo or wire code |
| `viewer/api.ts` | outside | fits | page, demo or wire code |
| `viewer/format.ts` | outside | fits | page, demo or wire code |
| `viewer/tabs.ts` | outside | fits | page, demo or wire code |
| `wire.ts` | outside | fits | page, demo or wire code |

### modules/journal

| File | Side | Fits | Why |
| --- | --- | --- | --- |
| `cli.ts` | plain | fits |  |
| `jobs/grok-calls/cache.ts` | Effect | fits | a step of one Effect program, used only by it (grok-calls' round) |
| `jobs/grok-calls/command.ts` | Effect | fits | a command reading its program's `Exit` |
| `jobs/grok-calls/format.ts` | both | fits | pure formatting plain; `renderCall` a step of grok-calls' round |
| `jobs/grok-calls/live.ts` | plain | fits |  |
| `jobs/grok-calls/round.ts` | Effect | fits |  |
| `jobs/voice-journal/command.ts` | Effect | fits |  |
| `jobs/voice-journal/ignore.ts` | plain | fits |  |
| `jobs/voice-journal/ledger.ts` | plain | fits |  |
| `jobs/voice-journal/live.ts` | plain | fits |  |
| `jobs/voice-journal/recordings.ts` | both | fits | pure rules plain; `listRecordings`, `readMemoIndex` steps of the round |
| `jobs/voice-journal/round.ts` | Effect | fits |  |
| `module.ts` | plain | fits |  |
| `server/http.ts` | Effect | fits | request composition (a route or part of one); its plain rules are lifted once |
| `server/journals.ts` | plain | fits |  |
| `server/privacy.ts` | plain | fits |  |
| `src/day.ts` | plain | fits |  |
| `viewer.tsx` | outside | fits | page, demo or wire code |
| `viewer/JournalSection.tsx` | outside | fits | page, demo or wire code |
| `viewer/Markdown.tsx` | outside | fits | page, demo or wire code |
| `viewer/SidePane.tsx` | outside | fits | page, demo or wire code |
| `viewer/links.ts` (new since the scout) | outside | fits | page, demo or wire code |
| `viewer/markdown.ts` | outside | fits | page, demo or wire code |
| `viewer/player.ts` | outside | fits | page, demo or wire code |
| `wire.ts` | outside | fits | page, demo or wire code |

### modules/rituals

| File | Side | Fits | Why |
| --- | --- | --- | --- |
| `bin/node.sh` | outside | fits | shell or Swift |
| `cli.ts` | Effect | fits |  |
| `demo.ts` | outside | fits | page, demo or wire code |
| `module.ts` | plain | fits |  |
| `server/agents.ts` | Effect | fits |  |
| `server/calendar.ts` | plain | fits |  |
| `server/dashboard.ts` | Effect | fits |  |
| `server/daysTab.ts` | plain | fits |  |
| `server/edits.ts` | Effect | fits |  |
| `server/habitsTab.ts` | plain | fits |  |
| `server/http.ts` | Effect | fits |  |
| `server/privacy.ts` | plain | fits |  |
| `server/service.ts` | Effect | fits |  |
| `server/view.ts` | both | fits | `readRitualsNow`, a synchronous edge (`Effect.runSync`) |
| `server/watch.ts` | Effect | fits |  |
| `server/workouts.ts` | plain | fits |  |
| `services.ts` | Effect | fits | the services it gives other modules, the core's `modules/services.ts` at the check |
| `src/agentWork.ts` | Effect | fits |  |
| `src/applicability.ts` | plain | fits |  |
| `src/attachments.ts` | plain | fits |  |
| `src/bin/ritual-agent.ts` | Effect | fits |  |
| `src/bin/ritual-dashboard.ts` | Effect | fits |  |
| `src/bin/ritual-view.ts` | plain | fits |  |
| `src/bin/ritualctl.ts` | Effect | fits |  |
| `src/cli.ts` | Effect | fits | rituals' commands, reading their program's `Exit` |
| `src/dashboard.ts` | Effect | fits |  |
| `src/dashboardTheme.ts` | plain | fits |  |
| `src/dashboardWeb.ts` | Effect | fits |  |
| `src/deadlines.ts` | plain | fits |  |
| `src/encoding.ts` | plain | fits |  |
| `src/errors.ts` | plain | fits |  |
| `src/files.ts` | Effect | fits |  |
| `src/habitEvents.ts` | plain | fits |  |
| `src/help.ts` | plain | fits |  |
| `src/instants.ts` | Effect | fits |  |
| `src/localClient.ts` | Effect | fits |  |
| `src/locks.ts` | Effect | fits |  |
| `src/migrations.ts` | Effect | fits |  |
| `src/root.ts` | plain | fits |  |
| `src/store.ts` | Effect | fits | rituals' SQL service and its transactions; `instant`, `validated` its steps |
| `src/view.ts` | Effect | fits |  |
| `src/weeklyTargets.ts` | Effect | fits |  |
| `src/workouts.ts` | plain | fits |  |
| `viewer.tsx` | outside | fits | page, demo or wire code |
| `viewer/DotRows.tsx` | outside | fits | page, demo or wire code |
| `viewer/HabitViews.tsx` | outside | fits | page, demo or wire code |
| `viewer/RunRows.tsx` | outside | fits | page, demo or wire code |
| `viewer/dots.ts` | outside | fits | page, demo or wire code |
| `viewer/pointing.tsx` | outside | fits | page, demo or wire code |
| `viewer/run.ts` | outside | fits | page, demo or wire code |
| `wire.ts` | outside | fits | page, demo or wire code |

### server

| File | Side | Fits | Why |
| --- | --- | --- | --- |
| `ai.ts` | Effect | fits |  |
| `alive.ts` | plain | fits |  |
| `allowedHosts.ts` | plain | fits |  |
| `archive/backups.ts` | plain | fits | native helper; let go in `finally`, tested |
| `archive/changeTables.ts` | plain | fits |  |
| `archive/changes.ts` | plain | fits |  |
| `archive/changesCli.ts` | plain | fits |  |
| `archive/cli.ts` | plain | fits | a command's entry: what loads first, then command.ts |
| `archive/command.ts` | plain | fits | a command's main; closes in `finally` |
| `archive/commandOptions.ts` | plain | fits |  |
| `archive/contentLog.ts` | plain | fits |  |
| `archive/coreDb.ts` | plain | fits |  |
| `archive/db.ts` | plain | fits |  |
| `archive/dryRun.ts` | plain | fits | native helper; let go in `finally`, tested |
| `archive/importRotation.ts` | Effect | fits | the prune's check on the NAS, with its time limit; run once at the plain prune's edge |
| `archive/index.ts` | Effect | fits |  |
| `archive/mediaPaths.ts` | plain | fits |  |
| `archive/nasBackup.ts` | Effect | fits |  |
| `archive/nasKept.ts` | plain | fits | what each module keeps, worked out for the backup, which lifts it at its own boundary |
| `archive/nasMirror.ts` | plain | fits |  |
| `archive/nasNight.ts` | Effect | fits |  |
| `archive/redact.ts` | plain | fits |  |
| `archive/server.ts` | plain | fits |  |
| `archive/textFields.ts` | plain | fits |  |
| `byteRanges.ts` | plain | fits |  |
| `calendar/db.ts` | plain | fits |  |
| `calendar/owners.ts` | plain | fits |  |
| `calendar/push.ts` | plain | fits |  |
| `calendar/rows.ts` | plain | fits |  |
| `calendar/sink.ts` | plain | fits |  |
| `check-data.ts` | plain | fits | a command's main; closes in `finally` |
| `childProcess.ts` | Effect | fits |  |
| `codex.ts` | Effect | fits |  |
| `connectors/contract.ts` | Effect | fits |  |
| `connectors/counts.ts` | plain | fits |  |
| `connectors/eventOrder.ts` | plain | fits |  |
| `connectors/host.ts` | Effect | fits |  |
| `connectors/lines.ts` | plain | fits |  |
| `connectors/liveLock.ts` | Effect | fits |  |
| `connectors/media.ts` | plain | fits | native helper; let go in `finally`, tested |
| `connectors/runtime.ts` | Effect | fits | a connector's process |
| `connectors/settled.ts` | Effect | fits |  |
| `connectors/sync.ts` | Effect | fits |  |
| `connectors/whatsapp-db/macCalls.ts` | plain | fits |  |
| `connectors/zip.ts` | plain | fits | native helper; let go in `finally`, tested; a handle its caller closes |
| `cua-exports.ts` | plain | fits |  |
| `dataHome.ts` | plain | fits | one synchronous `git` call; settings |
| `edits/cli.ts` | plain | fits |  |
| `edits/editor.ts` | Effect | fits | the `TableEditor` contract (see docs/effect.md) |
| `edits/edits.ts` | Effect | fits |  |
| `edits/http.ts` | Effect | fits |  |
| `edits/log.ts` | plain | fits |  |
| `edits/values.ts` | plain | fits |  |
| `effectRuntime.ts` | Effect | fits | plain code's way in |
| `errors.ts` | plain | fits | tagged errors, a utility |
| `files.ts` | plain | fits | native helper; let go in `finally`, tested |
| `guard/cli.ts` | Effect | fits |  |
| `guard/commits.ts` | Effect | fits |  |
| `guard/judgements.ts` | plain | fits |  |
| `guard/policies/lifeArchive.ts` | plain | fits |  |
| `guard/policies/publicFork.ts` | plain | fits |  |
| `guard/policy.ts` | plain | fits |  |
| `guard/privatePolicies.ts` | Effect | fits | a step of one Effect program, used only by it (the guard's command) |
| `guard/records.ts` | plain | fits |  |
| `guard/review.ts` | Effect | fits |  |
| `html.ts` | plain | fits |  |
| `jobs.ts` | Effect | fits |  |
| `jsonApi.ts` | Effect | fits | `serve`, a route's request, with its services |
| `mac-imports.ts` | plain | fits |  |
| `main.ts` | Effect | fits | the server's runtime |
| `manager/archiveFiles.ts` | plain | fits | the manager's lock, a file made so a second maker fails, released in a `finally` |
| `manager/check.ts` | plain | fits |  |
| `manager/cli.ts` | plain | fits | a command's main: `npm run modules` |
| `manager/coreOnly.ts` | plain | fits | the marker for a start without modules: one small file, written and removed under the manager's lock |
| `manager/git.ts` | plain | fits | a native helper: git, by one runner with a deadline; it imports nothing but Node's own, so a checkout with no packages installed runs it |
| `manager/list.ts` | plain | fits |  |
| `manager/new.ts` | plain | fits | `modules new`: the template copied under a new id, written whole or not at all |
| `manager/packagesOf.ts` | plain | fits | a native helper: one run of npm and one of the packages check, each with a deadline |
| `manager/switch.ts` | plain | fits |  |
| `manager/typecheck.ts` | plain | fits | a native helper: one run of TypeScript, its temporary folder removed in a `finally` |
| `manager/verbs.ts` | plain | fits | the manager's verbs, a list with nothing imported |
| `mcp/calendarDay.ts` | Effect | fits |  |
| `mcp/cli.ts` | plain | fits |  |
| `mcp/door.ts` | Effect | fits | the MCP door's tools and their context |
| `mcp/guide.ts` | plain | fits |  |
| `mcp/http.ts` | Effect | fits | the MCP door's requests, with their services |
| `mcp/keys.ts` | plain | fits |  |
| `mcp/tool.ts` | Effect | fits | an MCP tool's contract; its `run` is an Effect |
| `moduleCommand.ts` | plain | fits |  |
| `modulePages.ts` | plain | fits |  |
| `modules/claims.ts` | plain | fits | who holds each claim: pure, judged before anything is registered |
| `modules/compose.ts` | plain | fits | calls each module's hooks once and judges what they answer; it tells a Layer and an Effect by their marks and makes a route's handler, and runs neither |
| `modules/installed.ts` | plain | fits | one synchronous `git` call |
| `modules/joined.ts` | plain | fits | where a module's folder is joined to: synchronous reads of its links |
| `modules/listAnswer.ts` | plain | fits | what the Modules page reads: a pure join of the record of the start and what is on disk now |
| `modules/loader.ts` | plain | fits | imports each module and reads what it declares; the services and the work it once merged and forked are `running.ts`'s |
| `modules/record.ts` | plain | fits | the record of the start: a list in memory the server alone writes |
| `modules/running.ts` | Effect | fits | each module's services built in a scope of its own, and its work a watched fiber of the server's scope |
| `modules/words.ts` | plain | fits | the plain sentences for each step a module can stop at |
| `modules/store.ts` | plain | fits |  |
| `nas-backup.ts` | Effect | fits |  |
| `nodeVersion.ts` | plain | fits |  |
| `notifier/notifier.ts` | Effect | fits |  |
| `onDataArgument.ts` | plain | fits |  |
| `onDataFlag.ts` | plain | fits |  |
| `onPinnedNode.ts` | plain | fits |  |
| `onSettings.ts` | plain | fits |  |
| `privacyScan/dictionary.ts` | plain | fits |  |
| `privacyScan/scan.ts` | plain | fits |  |
| `pagesUpgrade.ts` | plain | fits |  |
| `privacy/policy.ts` | plain | fits |  |
| `schedules.ts` | Effect | fits |  |
| `serverLayer.ts` | Effect | fits |  |
| `settings.ts` | Effect | fits |  |
| `sources/http.ts` | Effect | fits |  |
| `sources/sources.ts` | plain | fits |  |
| `viewer/buckets.ts` | plain | fits |  |
| `viewer/calendarDays.ts` | plain | fits |  |
| `viewer/connection.ts` | Effect | fits |  |
| `viewer/http.ts` | Effect | fits |  |
| `viewer/memo.ts` | plain | fits |  |
| `viewer/pageSettings.ts` | Effect | fits | request composition (a route or part of one); its plain rules are lifted once |
| `viewer/sourceTab.ts` | plain | fits |  |
| `viewer/tab.ts` | plain | fits |  |
| `viewer/tabs.ts` | plain | fits |  |
| `vite.ts` | plain | fits | starts the one Vite, or says why it could not; the server's Layer owns it and closes it (`serverLayer.ts`) |
| `voiceTools.ts` | Effect | fits |  |
