// The sleep module's lines of the privacy policy (sdk/server.ts's ModulePrivacy; the core's policy is
// server/privacy/policy.ts, and docs/privacy.md is them all): all of it open. The nights are a tracker's measurements,
// neither his own writing nor a medical record or result, so nothing holds them back (the policy of 1 December 2026),
// and which exports were imported and when is open too.

import type { ModulePrivacy } from "life-archive/sdk/server.ts";

export const SLEEP_PRIVACY: ModulePrivacy = {
  guards: [
    "the `eight-sleep` connector (`modules/sleep/connectors/eight-sleep/`) reads his nights from Eight Sleep's own connector in ChatGPT, through the Codex CLI signed in with his account: it sends the dates it asks for and nothing else, asks no model, and can call only the connector's two sleep reads, never the tools that change his bed; the nights pass through OpenAI on the way, by his choice",
    "the Eight Sleep routine (`jobs/eight-sleep/`) asks his mail service (mail-axi), with a key of its own that only reads, for the headers of messages from Eight Sleep with an attachment, and saves only the export; that service's log keeps each search and read; the routine's log, its state and its notes to firstmate name the message's number and time, the folder and the import's counts",
    "the Sleep page's answer, which for a flagged night holds when he sent a message, typed a prompt or worked out in it, times alone: its route refuses another site's page and any write, and the door's Host guard and the tailnet's ACL decide who may ask; an import of nights says what it counted, never a night's figures",
  ],
  open: [
    "the nights in bed (the sleep module): Eight Sleep's data export as it came (`platform-exports/eight-sleep/`), and each night read from it or from Eight Sleep's connector (`modules/sleep/sleep.sqlite`'s `sleep_night`: when he went to bed, fell asleep, woke and got up, his time in each stage, his heart rate, HRV, breathing, the room's and bed's temperature, snoring, and every signal the tracker measured), which the Sleep page's answer (`/life-archive/api/m/sleep`) and the agents' `sleep_nights` read",
    "which exports of nights were imported, when, and what each brought (`modules/sleep/sleep.sqlite`'s `source`)",
    "the Eight Sleep routine's state (`modules/sleep/eight-sleep-routine/state.json`: the step it stopped at, since when a search or the connector has failed, and each export it filed or is filing: the message's number, when it came and its folder) and its log (`~/Library/Logs/LifeArchive/eight-sleep.log`, the same facts a line at a time)",
  ],
};
