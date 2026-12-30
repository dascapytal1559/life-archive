// The plans module's server half (sdk/server.ts's defineModule): the events on his Google calendars, read-only, each
// kept as a plan, never as a thing that happened (the captain, 4 December 2026: "just because something's on the
// calendar, it doesn't mean I actually go"). Its database (server/db.ts); its google-calendar connector
// (connectors/google-calendar/), which the core's host runs, live and by hand, its events (events.ts) applied to the
// database (server/apply.ts); each plan on the calendar as a plan (server/plans.ts, calendarKind.ts) and in the Plans
// table (server/table.ts); its tools at the agents' door (server/agents.ts): each plan checked against his location
// history and his photographs (server/corroborate.ts, through the services it asks for, services.ts), and the places
// taught by name that a plan's words are found by (server/places.ts), and his word on a plan (server/words.ts), which he gives in its drawer too (server/http.ts, server/went.ts), and events
// added to his calendars through the same sign-ins, inviting no one (server/adding.ts); a plan's
// venue looked up by its words on a map near where he was (server/spots.ts, server/venues.ts, server/lookup.ts:
// OpenStreetMap's Nominatim unless settings.ts says another or none, the made-up map over a testing folder); its
// service for the other modules (server/dayPlans.ts: the plans checked, and his word on them kept, which the day
// reconcile reads and writes, his journal's word on his plans among it); its made-up plans for the testing data
// (fixtures/plans.ts); and its lines of the privacy policy. Each plan's row says where it stands (server/standing.ts):
// confirmed by two sources, unproven from the day settings.ts names on, missed, or only planned, as is an unbacked event
// of a calendar it names as shown only once backed; its rows are made again as the server starts when a row's shape or
// those settings changed (server/rows.ts, its `work`). Its own command, for
// the sign-ins, is cli.ts (`npm run module -- plans`); README.md says what the module is.

import { fileURLToPath } from "node:url";
import { defineModule, Effect, type ModuleConnectors } from "life-archive/sdk/server.ts";
import { PLANS_KIND } from "./calendarKind.ts";
import { manifest as googleCalendar } from "./connectors/google-calendar/manifest.ts";
import { keychainSignIns } from "./connectors/google-calendar/signIns.ts";
import { PLANS_KINDS, type PlansEvent } from "./events.ts";
import { madeUpMapIn } from "./fixtures/madeUpMap.ts";
import { writeMadeUpPlans, writeMadeUpSharedCalendar } from "./fixtures/plans.ts";
import { liveAdding } from "./server/adding.ts";
import { plansAgents } from "./server/agents.ts";
import { applyPlans, BROUGHT_NOUNS, broughtPlans } from "./server/apply.ts";
import { PLANS_DATABASE } from "./server/db.ts";
import { recheckWhenPhotos } from "./server/checks.ts";
import { dayPlansLayer } from "./server/dayPlans.ts";
import { plansRoute } from "./server/http.ts";
import { keptSearches, nominatim } from "./server/lookup.ts";
import { plansEvents } from "./server/plans.ts";
import { keepRowsCurrent, rowsByTheClock } from "./server/rows.ts";
import { PLANS_PRIVACY } from "./server/privacy.ts";
import { PLANS_TAB } from "./server/table.ts";
import { placeLookupOf, planRowsOf } from "./settings.ts";
import { PLANS } from "./wire.ts";

const connectors: ModuleConnectors<PlansEvent> = {
  connectors: [{ manifest: googleCalendar, main: fileURLToPath(new URL("./connectors/google-calendar/main.ts", import.meta.url)) }],
  kinds: PLANS_KINDS,
  apply: applyPlans,
  brought: broughtPlans,
  broughtNouns: BROUGHT_NOUNS,
};

export default defineModule({
  id: PLANS,
  database: PLANS_DATABASE,
  connectors,
  events: ({ db }) => plansEvents(planRowsOf(db)),
  tabs: [PLANS_TAB],
  calendar: [PLANS_KIND],
  routes: ({ db, calendar }) => plansRoute(planRowsOf(db), calendar),
  agents: ({ db, calendar, host }) => plansAgents(planRowsOf(db), calendar, liveAdding(host, keychainSignIns())),
  // The plans checked and his word on them, and the plans to place by their words near where he was, for the other
  // modules (the day reconcile): looked up on the made-up map over a testing folder, else on settings.json's Nominatim.
  services: ({ folder, db, calendar }) => {
    const address = placeLookupOf();
    const map = madeUpMapIn(folder) ?? (address === null ? null : nominatim(address));
    return dayPlansLayer(planRowsOf(db), calendar, map === null ? null : keptSearches(db, map));
  },
  // Its rows made again as the server starts when what they are made with has changed (server/rows.ts); then the plans
  // marked to be checked again, checked with the other modules' services once his photographs have come, waited for at
  // most the SDK's PHOTOS_WAIT_MS (server/checks.ts's recheckWhenPhotos); and, while the server runs, the row of each
  // event shown dotted only until it ends (server/rows.ts's rowsByTheClock).
  work: ({ db, calendar }) =>
    Effect.gen(function* () {
      const rows = planRowsOf(db);
      const log = (line: string) => console.error(`[${PLANS}] ${line}`);
      if (keepRowsCurrent(rows, calendar, Date.now())) log("its rows on the calendar made again: a row's shape, or settings.json's plans.unprovenFrom or plans.backedOnly, changed");
      yield* Effect.all([
        recheckWhenPhotos(rows, calendar, log).pipe(
          Effect.map((rechecked) => {
            if (rechecked !== null && rechecked > 0) log(`${rechecked} plan${rechecked === 1 ? "" : "s"} checked again: their checks rested on a place since forgotten, or on a rule since changed`);
          }),
        ),
        rowsByTheClock(rows, calendar, log),
      ], { concurrency: "unbounded", discard: true });
    }),
  outside: [{ kind: "by-hand", what: "the Google Calendar sign-ins (npm run module -- plans disconnect <address> forgets each; service life-archive-plans in the login Keychain, or in a locked volume's sign-ins file), and the app's access in each Google account (myaccount.google.com, Security, third-party connections); the events agents added, on his Google calendars" }],
  fixtures: {
    what: "a made-up account's plans over the location history's made-up days, the places they are taught by, and a made-up calendar shared with someone, shown only once backed",
    write: async (dataDir, { db }) => {
      writeMadeUpPlans(db, dataDir);
      writeMadeUpSharedCalendar(db, dataDir);
    },
  },
  privacy: PLANS_PRIVACY,
});
