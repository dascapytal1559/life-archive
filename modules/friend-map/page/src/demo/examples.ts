// The Query bar's examples in a demo (demoMode.ts; QueryBar's `examples`): what you might say, and the query it
// becomes, since there is no model behind a demo to write one. They are said of the demo's made-up crowd (the testing
// data's, ../../../fixtures/crowd.ts, which `npm run testing-data -- --crowd` writes), whose words are its dozen group
// chats' titles, one tag of its own (work), its platforms (messenger, phone), its counts and dates: it has no location
// and nobody to reach out to. Each names only what that crowd has and shows someone in it: examples.test.ts holds them
// to it, over the crowd as the demo's build makes it, asked as the demo's page asks (archiveHttp.ts, which runs a
// query in the page for a backend that does not).

import type { TranscriptExample } from "../demos/queryBar.ts";

export const EXAMPLES: readonly TranscriptExample[] = [
  { transcript: "everyone I climb with", query: "group:climbing" },
  { transcript: "everyone from work, tagged or in its chat", query: "work OR group:work" },
  { transcript: "the book club, and anyone in the footy chat", query: "group:book-club OR group:footy" },
  { transcript: "friends I call on the phone too", query: "platform:phone" },
  { transcript: "housemates and the dinner crew, since 2025", query: "(group:housemates OR group:dinner-crew) AND last-spoke>=2025" },
  { transcript: "over 500 messages together, but not family", query: "messages>500 AND NOT group:family" },
  { transcript: "neighbours I haven't tagged yet", query: "group:neighbours AND untagged" },
];
