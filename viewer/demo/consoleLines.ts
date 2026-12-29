// What the demo's backend (sdk/demo.ts) says in the page's console, each followed by the question (`GET <path and
// query>`): of a question the demo has no answer for (`NO_ANSWER`, said as info), and of one whose live answer threw
// what no route error is (`LIVE_FAILED`, said as an error, then `: ` and why). A page shows the second as it shows any
// failed fetch (its own "The archive is unavailable: …"), which says nothing of where it came from; this line does, for
// a person and for the walk of a built demo (tools/demo/walk.ts), which finds both. The core's, not the SDK's: no
// module writes or reads them.

export const NO_ANSWER = "The demo has no answer for";
export const LIVE_FAILED = "The demo's live answer failed for";
