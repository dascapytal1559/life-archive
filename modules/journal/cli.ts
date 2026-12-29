// The journal module's command (README.md), `npm run module -- journal`: its job's, the voice journals Voice Memos
// syncs, transcribed at night as each arrives and the day's at bedtime, else each morning (jobs/voice-journal/command.ts: a pass, status, bedtime, retry, kinds, ignore, install,
// uninstall). A module's command: sdk/command.ts first (the pinned Node, the settings), then the job's command, which
// imports the SDK for the rest.

import "life-archive/sdk/command.ts";
await import("./jobs/voice-journal/command.ts");
