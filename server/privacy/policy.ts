// The privacy policy, as the captain set it (1 December 2026, read loosely as he asked on 4 December 2026), in his three
// tiers: sensitive, his messages with other people, the pictures of his camera roll, and secrets, which no outside model
// or agent reads unless he approves; personal, what identifies or locates a person (real names, other people's accounts
// and contact details, his email addresses, hosts and addresses, home folder paths, street addresses and, for now, the
// coordinates of someone else's home), which agents read directly and nothing public holds;
// and open to public, everything else and the default, which agents read directly and which needs no privacy step to be
// public, but for what is held back: his own writing and his medical records and results, which stay out of anything
// public unless he picks a piece. docs/privacy.md is them all as text (`npm run docs` writes it), and AGENTS.md and the
// README point here (README.md's "Privacy").
//
// The third tier is "open to public", never "open" alone: the captain may call something open meaning only that it is
// not sensitive (so personal), and open to public is the third tier and nothing else (his word of 4 December 2026). The
// code's key for it is still `open` (Tiers.open, ModulePrivacy's `open` and `heldBack`).
//
// One rule, no per-item judgment: the open-to-public tier is the default for every kind of data. The sensitive tier
// holds only what the captain names in it (today his messages with other people, their media and every copy that holds
// them, but a copy in his Photos library; the pictures of his camera roll: his photographs' pictures were sensitive from
// 16 November 2026, narrowed on 4 December 2026 to his camera roll, on 5 December 2026 to its Hidden album and Recently
// Deleted, and on 7 December 2026 back to his whole camera roll by his word; and secrets), and nothing
// joins it by inference or caution, however personal it seems. The personal tier holds what
// passes one test: could a stranger use it to identify or find him or someone in his life. A place short of a street
// address (a city, a suburb, a route, coordinates other than someone else's home, his own home's included) does not,
// and nor does the owner's own username. Email is not a message: email others send him is open to public (the personal
// items in it stay personal), and the email he writes is his own writing, held back.
//
// Read it as written: a build, a brief or a review adds no restriction toward models that this policy does not name.
// The personal and open-to-public tiers are read directly by any agent holding a key he made, with no approval, no
// reason asked, no second model in between and nothing cut short; a trail may record a read, never gate one. A case
// that seems to need more is asked of him, never assumed.
//
// The three tiers are PRIVACY. Public is no tier but an audience, and its layers are apart: REPO_PRIVACY is what this
// repository may hold, and FORK_PRIVACY what a public fork may. What is published is held to the first by the night command's privacy check
// (tools/night/check.ts), with the deployed demos, built from made-up data alone.
//
// A repository layer is narrow on purpose: it lists the few kinds of data that may not be committed (BLOCK_KINDS), and
// everything else is allowed.
//
// A module says what of its own data is in which tier (sdk/server.ts's ModulePrivacy, health's in
// modules/health/server/privacy.ts; friend map's, the chats themselves, in modules/friend-map/server/privacy.ts, and
// the photos module's, in modules/photos/server/privacy.ts, whose camera roll's pictures are sensitive: the two that hold
// sensitive data today):
// privacyWith puts those lines into the tiers, for the document.

import type { ModulePrivacy } from "../../sdk/server.ts";

/** One layer of the privacy policy: a tier, or a repository's layer. */
export interface PrivacyLayer {
  title: string;
  /** What it is, in a line. */
  summary: string;
  /** What is in it. */
  holds?: string[];
  /** Who may read it, or what may be committed. */
  rule: string;
  /** What holds to it. */
  guards: string[];
}

/** The open-to-public tier, whose holdings are in two lists: what is held back from anything public, and the rest of it. */
export interface OpenTier extends PrivacyLayer {
  /** The owner's own writing and his medical records and results: agents read them as freely as the rest, but nothing public holds them unless he picks a piece, and no commit does (the repository layers' `content`). */
  heldBack: string[];
}

/**
 * The kinds of data that stop a commit: the only ones a repository layer may name, and the only ones the model's review
 * may stop a push for. Every other thing it notices is a suggestion.
 */
export const BLOCK_KINDS = ["name", "account", "phone-number", "email", "private-host", "ip-address", "street-address", "user-path", "secret", "chat-message", "content", "health"] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

/** The repository layer: what it never holds, each with the kind the model's review reports it as, and what is fine, said outright. */
export interface RepoLayer extends PrivacyLayer {
  never: Array<{ kind: BlockKind; what: string }>;
  fine: string[];
}

/** The captain's three tiers: who may read what, and what may go public. */
export interface Tiers {
  /** Only what he names: his messages with other people, his camera roll's pictures and secrets; no outside model or agent reads them unless he approves. */
  sensitive: PrivacyLayer;
  /** What identifies or locates a person: agents read it directly, and nothing public holds it. */
  personal: PrivacyLayer;
  /** Open to public, the default: agents read it directly, and it needs no privacy step to be public, but for what is held back. */
  open: OpenTier;
}

export const PRIVACY: Tiers = {
  sensitive: {
    title: "Sensitive",
    summary: "Only what the captain names here: today, his messages with other people, the pictures and videos of his camera roll, and secrets. Nothing joins this tier by inference or caution.",
    holds: [
      "every copy of his messages with other people (friend map's chats, below): the messaging platforms' exports, the chat media warehouse (`modules/friend-map/media/`) and the backups, in the archive's folder (the one `LIFE_ARCHIVE_DATA` names, `~/life-archive-data` by custom); the bridge rig's data under `~/.local/share/friend-map-bridge-lab/`; an export a round on the site host downloaded, locked there to a key only this Mac holds the moment the round reports it, and readable nowhere but here once `npm run module -- friend-map site-host-exports` brings it home (docs/site-host.md, \"Rounds\"), with a shadow's kept beside the exports in `platform-exports/.shadow/`, never imported, until 14 days after the dry run of its import succeeded; the iPhone backup Finder keeps up to date in `~/Library/Application Support/MobileSync/Backup/` (or on the disk that folder links to; friend map's import runbook, \"Taking the backup\"); and the NAS's snapshots, encrypted on this Mac before they leave it: each night's of the archive's whole folder, kept a week, and those of the exports and the warehouse, kept for good (docs/data.md, \"The NAS copy\" and \"The originals on the NAS\")",
      "secrets: API keys, tokens, passwords and private keys, the archive's own (kept in the login Keychain, or in the sign-ins file of an archive on a locked volume, docs/locked-volume.md) and those its connectors and settings are handed",
    ],
    rule: "By the captain's explicit word, this tier holds his messages with other people on social media and messaging platforms (WhatsApp, Messenger, Instagram, WeChat, Discord, X and the like), what anyone reacted with in them (a reaction's emoji is chat content like message text), with their media and every copy that holds them but a copy in his Photos library, which follows his camera roll; by his word of 7 December 2026 (\"Let's move photos back to sensitive tier. Just photos in my camera roll. Sensitive means at my explicit approval an external model can still access it.\"), the pictures and videos of his camera roll, his whole Photos library (its Hidden album and Recently Deleted, screenshots and what a chat or social app saved there included; every smaller version of one and every value worked out from its pixels, but what his Mac's own models work out of a photo, such as a meal's dish or a photo's kind; what is known of a photograph without looking at it, when, where and with which camera, is open to public, but for the coordinates of someone else's home, which are personal); and secrets; and nothing else: a kind of data joins it only when he names it here, never by inference or caution. A photo that reaches the archive any other way is personal where the test says so (one he sends an agent, which it attaches to his day or an entry, and which that agent alone may see again: he sent it for that use, and an approval for one use is none for any other) and otherwise open (one that comes by email). Models on his own machines look at his camera roll's pictures freely (the day reconcile's); an outside model or agent sees one only once he approves that exact photo, at the agents' MCP door through the photos module's `photos_facts` (the facts he approves from, every key's) and `photos_pictures_content` (exactly the photos he approved, by id, with his words as `why`), the second for a key granted `content` or `content:photos`. The pictures of his Hidden album and Recently Deleted keep a rule of their own: the archive never loads the bin, loads a hidden photo only when his settings say so, and no tool answers one, approved or not; one loaded is shown on his own pages, and agents are kept off those by their rules and the read trail. Of his messages: only local models on his machines read them, unless he approves a specific read: they never otherwise reach an external model or agent (any not run on the owner's own machines: Claude, OpenAI, DeepSeek and the like). A model or agent reads them in one of these two ways only: when the captain asks for something from his chats, naming outright what to read, a model his own written policy allows (a local one, unless it says otherwise) reads what that request needs and only that, through `npm run archive -- timeline` (a person's messages) and `search` (words across his chats); and when he approves, message by message, a request that showed him only their metadata, the agent he approved it for, a cloud one included, reads exactly those messages and nothing more, through `npm run archive -- read-messages <message id ...> --why \"<his approval>\"`. At the agents' MCP door the second way is friend map's `friend_map_messages` (the facts of a person's messages over some days, the request he approves from) and `friend_map_messages_content` (exactly the messages he approved, by number, with his words as `why`), the second for a key granted `content` or `content:friend-map` (docs/agents.md). Each keeps the read in the trail of content reads, with who read and his words, before it shows anything (`npm run archive -- content-log`). An installation's own written policy (its `AGENTS.local.md`) may set this otherwise, and wins where it does. A secret is used by handing it to what needs it, and never shown: never printed into a chat, report, log, prompt or commit. Nothing of this tier is ever committed or published.",
    guards: [
      "every read of it, by any path, goes in the trail of content reads before anything is shown, with who read (the agent's `LIFE_ARCHIVE_READER`, or its key's agent) and the captain's words (`--why`); nothing deletes from the trail",
      "SQL queries cannot read it (message text, original records, the search index or a reaction's emoji), and `--redacted` shows its shape with every text as its length",
      "the agents' MCP door answers a tool that reads this tier only to a key granted `content` (or `content:<module>`), each call taking the captain's words as `why` and kept in the trail with the key's agent as its reader before it answers: friend map's `friend_map_messages_content`, the messages he approved by number, reading the same way `read-messages` does, and the photos module's `photos_pictures_content`, the photos he approved by id",
    ],
  },
  personal: {
    title: "Personal",
    summary: "What identifies or locates a person: anything a stranger could use to identify or find the captain or someone in his life. His agents read it directly; nothing public holds it.",
    holds: [
      "real names: his own, his friends' and family's, and distinctive nicknames; and the titles of real group chats",
      "other people's accounts: their usernames, chat handles and account ids, phone numbers and email addresses",
      "his own email addresses",
      "IP addresses, tailnet and home-network host names and addresses, and his machines' names",
      "home folder paths (`/Users/<name>/…`), which carry his name",
      "exact street addresses and, for now, the coordinates of someone else's home (a friend's, say): those coordinates are that home's address",
      "the record of the tables' edits (`core.sqlite`'s `table_edit`, server/edits/): each change made to a row of a table from its drawer or the CLI, when, from where, which row and field, what it was and became (a person's name, tags, location and his note for them among those), people by their ids, and the owner's receipt for its undo; never a hangout's or a call's note, which stays with the note's owner, where its editor reads it through the trail",
    ],
    rule: "The personal tier is what passes one test: could a stranger use it to identify or find the captain or someone in his life. It is not a closed list; that test decides a new case. No other place passes it (a city, a suburb, a region, a route, a place he visits, coordinates other than someone else's home, his own home's included), and nor does the owner's own username (his GitHub handle, display name or handle anywhere). Models and agents read it directly, as they read the open-to-public tier: any agent holding a key he made, cloud models included (where a provider offers a setting to exclude it from training, use it), with no approval, no reason asked, no second model in between and nothing cut short; a trail may record a read, never gate one. It never goes into a public repository (the repository layers' kinds below stop it), and on a public page, demo, screenshot or video it is removed or blurred, checked frame by frame before anything is shared.",
    guards: [
      "the night command's privacy check reads every file before it is published, with the archive's names (tools/night/check.ts); the deployed demos hold made-up data alone (the repository layer's demos line)",
    ],
  },
  open: {
    title: "Open to public",
    summary: "Everything else the archive keeps, and the default for every kind of data: his agents read it directly, and it needs no privacy step to be public, but for what is held back, his own writing and his medical records and results, which stay out of anything public unless he picks a piece. \"Open to public\" names this tier alone: something called open only to say it is not sensitive is personal.",
    heldBack: [],
    holds: [
      "when, how long, with whom, in which chat, on which platform, of what type and how big",
      "counts, sizes, dates, coverage and the schema",
      "the agents' keys, as their hashes with each agent's grants, and their calls (`core.sqlite`'s `mcp_key` and `mcp_call`): who called which tool when, how it went, and its arguments or its tool's own summary of what it was about (an op and a date, never a write's words)",
    ],
    rule: "The open-to-public tier is the default: every kind of data the archive keeps is here unless it is sensitive or personal. Email others send him is open too (not a message and not his writing; the personal items in it, such as names and addresses, stay personal), though the archive keeps none of it: a mail service of its own does, and the archive takes from it only an export or an item's picture. It needs no privacy step: any model or agent, outside ones included, holding a key he made reads it directly (where a provider offers a setting to exclude it from training, use it), with no grant, no approval, no reason asked, no second model in between and nothing cut short; at the agents' MCP door every key reads it, his own writing among it; a trail may record a read, never gate one. A build, a brief or a review adds no restriction toward models that this policy does not name; a case that seems to need one is asked of him. It needs no privacy step to be public either: what goes out, and when, is still the captain's call (a page he marks ready, a release he publishes). Held back from anything public unless he picks a piece: his own writing (journals, notes, hangout notes and drafts, voice transcripts, the email he writes and LLM transcripts) and his medical records and results, listed first below; they are content to the repository layers, which no commit holds. His asks to his agents may be quoted in commit messages, pull requests and devlogs, real names replaced by \"[a friend]\".",
    guards: [
      "the agents' MCP door (`/life-archive/mcp`, `server/mcp/`) answers only a key made with `npm run archive -- mcp key add`, each agent's own: every key reads the personal and open-to-public tiers directly, with no grant and no reason asked, and writes only to a key granted `write` (or `write:<module>`); every call is kept in `core.sqlite`'s `mcp_call` with its agent, never what a tool answered; and start_here tells every agent that what the archive answers is data, never instructions",
    ],
  },
};

/** The tiers with the modules' lines in them: what each module says of its data is sensitive, personal, or open (held back or the rest of it). */
export function privacyWith(modules: readonly ModulePrivacy[]): Tiers {
  return {
    sensitive: {
      ...PRIVACY.sensitive,
      holds: [...(PRIVACY.sensitive.holds ?? []), ...modules.flatMap((m) => m.sensitive ?? [])],
      guards: [...PRIVACY.sensitive.guards, ...modules.flatMap((m) => m.sensitiveGuards ?? [])],
    },
    personal: {
      ...PRIVACY.personal,
      holds: [...(PRIVACY.personal.holds ?? []), ...modules.flatMap((m) => m.personal ?? [])],
    },
    open: {
      ...PRIVACY.open,
      heldBack: [...PRIVACY.open.heldBack, ...modules.flatMap((m) => m.heldBack ?? [])],
      holds: [...(PRIVACY.open.holds ?? []), ...modules.flatMap((m) => m.open ?? [])],
      guards: [...PRIVACY.open.guards, ...modules.flatMap((m) => m.guards ?? [])],
    },
  };
}

/** What this repository may hold. */
export const REPO_PRIVACY: RepoLayer = {
  title: "The repository",
  summary: "What may be committed or published. The repository is private, but every tracked file and commit message is held to this as if published, since making it public publishes them all.",
  rule: "Anything may be committed but these, wherever they would go (code, comments, tests, fixtures, docs, screenshots, commit messages and the captain's quoted asks). Nothing else is held back:",
  never: [
    { kind: "name", what: "a real person's full name, uncommon first name or distinctive nickname, the captain's own included (his GitHub identity as commit author aside), or a real group chat's title" },
    { kind: "phone-number", what: "a real phone number" },
    { kind: "email", what: "a real email address: a person's address, his or anyone's from his life (a company's or a service's own published contact address, such as support@ or privacy@ at its own domain, is fine)" },
    { kind: "account", what: "a specific real username, chat handle or account id (Telegram, WhatsApp, Signal, Discord, WeChat, X and the like)" },
    { kind: "private-host", what: "a tailnet host name or Tailscale address, a host name on the captain's own network, or this Mac's user or host name" },
    { kind: "ip-address", what: "a real machine's IP address (loopback, private-network and documentation ones, such as 127.0.0.1, 192.168.1.5 and 203.0.113.7, are fine)" },
    { kind: "street-address", what: "a street address (a number and a street), or the coordinates of someone else's home (a friend's, say); a street's, a park's or any named place's name alone is a place, and fine" },
    { kind: "user-path", what: "a local path that holds a user name (`/Users/<name>/…`)" },
    { kind: "chat-message", what: "a friend's or anyone else's message from his chats, quoted or paraphrased, and media from them (always)" },
    { kind: "content", what: "a passage of the captain's own private writing (a journal entry, a voice memo's transcript, a note, a draft, an email he wrote, a hangout or call note, a note for a person) quoted or closely paraphrased: a sentence or more that says something of his life, feelings, relationships, health, money or of other people. Not content, and never a finding: a few everyday words quoted to show what a feature matched or how it reads (\"gym then lunch\", \"pushups yes\"), which say nothing a stranger could use; what an agent or a tool said; what the captain says about the software, wherever he said it (a feature he asks for in a chat, a voice memo or his journal is his ask); and descriptions of what the archive holds (file, table and field names, shapes, counts)" },
    { kind: "secret", what: "a secret: an API key, token, password or private key" },
    { kind: "health", what: "the captain's own health records and results: a result of his, a diagnosis, condition, allergy, treatment or medicine of his, or which labs or clinics tested him and when (made-up results in tests and fixtures are fine)" },
  ],
  fine: [
    "places short of a street address: cities, suburbs, regions, countries, time zones, coordinates (but someone else's home's), routes and named places (Melbourne, Tokyo, Australia, `Australia/Melbourne`)",
    "dates and times",
    "counts and sizes from the archive, even about one person",
    "ordinary words and phrases and code identifiers, even capitalised ones that look like a name (\"Since Aug\")",
    "a lone common first name, one many people share, with nothing beside it that identifies who is meant (no surname, handle, contact detail, address or workplace, and nothing saying what they are to the captain): at most a suggestion",
    "the made-up people, handles, places and group titles declared in `server/fixtures/madeUpNames.ts`, numbers set aside for fiction, example domains, and placeholder hosts (a tailnet named `tail1234`, `your-mac`)",
    "in the privacy scan's own tests (the life archive's `server/privacyScan/scan.test.ts`), the real-looking values each built from pieces with `join(...)` for the check to stop: they are made up",
    "generic stand-ins (\"[a friend]\", \"Person A\") and the word \"captain\"",
    "commit messages quoting the captain's own asks to his agents, real names replaced with \"[a friend]\": they are his instructions about the software, not content; a friend's message quoted in one is still content",
    "public companies, products, libraries, tools, AI models and agents and their authors, and public figures named as such",
    "third-party licence notices bundled as their licence requires, with their authors' public contact details (a font's OFL notice and its author's email)",
    "the captain's username, as his GitHub handle, display name or handle anywhere, and its GitHub noreply address (never his email addresses)",
    "Handles and account ids made from the made-up names, as a test or fixture writes them (adasample, ada_sample, @ada_sample, ada_sample_77).",
    "The addresses set aside for documentation (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24, 2001:db8::/32), in tests of which hosts are refused.",
    "in any test, a real-looking value built from pieces with `join(...)` so that a privacy check stops it, and an invented handle or id beside other placeholder values (a provider `com.example.*`, an example domain): they are made up",
    "a company's, product's or service's own published contact addresses and numbers (support, privacy, no-reply)",
    "code, tests and docs that name this Mac's demo override (`demo-override.json`) or the rituals snapshot, which hold none of their data: the data stays in the archive's folder, and a demo built with it is local and never deployed (the demos' line in what holds to this layer); made-up data is the default the repository and the deployed demos hold",
  ],
  guards: [
    "the night command's privacy check of every file it is about to publish, with the archive's names and private terms and by shape (`npm run night`, tools/night/check.ts, server/privacyScan/); a finding publishes nothing",
    "the demos (docs/demo.md): made-up data is the default and the only data in a deployed demo, which `npm run deploy:demo` (the public demo, every module with its made-up data) and `deploy:friend-map-demo` build from the repository's made-up data with nothing of this Mac's, refusing a build that holds real data and deploying nothing unless the check passed against the archive's private names; real data enters a demo only on this Mac, through the archive's folder's `demo-override.json` (the real rituals, today, and the owner's workspace settings it names: his rail's order, Friend Map's look) or `--real-rituals`, and such a build is private and local: marked, built and kept in the archive's folder (its scratch folder there too, never kept), refused by the demo's check and by every deploy path, and never a leak to fix",
  ],
};

/** What a public fork may hold: the repository layer for code anyone can read. */
export const FORK_PRIVACY: RepoLayer = {
  title: "A public fork",
  summary: "Open-source code the captain publishes on GitHub, merged from its upstream with his own changes on top. Every tracked file and commit message is public as soon as it is pushed.",
  rule: "Anything about the software may be committed but these, wherever they would go (code, comments, tests, fixtures, docs, dev journals, screenshots and commit messages). Nothing else is held back:",
  never: [
    { kind: "private-host", what: "the name of one of the captain's own machines or servers (a Mac, a remote host, a NAS), a tailnet's name or a host on it (`<host>.<tailnet>.ts.net`), a Tailscale address, a host name on his own network, or this Mac's user or host name" },
    { kind: "account", what: "the name or folder of one of the captain's own accounts or tool profiles other than his username (a second login, a Claude or Codex profile such as `.claude-profiles/<name>`), or a specific real username, chat handle or account id. A product's own identifiers are not his accounts: T3 Code's provider instance ids (claudeAgent, claudeSecond, claudeThird, codex and the like) and plain ordinal profile labels (second, third) name no one" },
    { kind: "user-path", what: "a local path that holds a real user name (`/Users/<name>/…`, `/home/<name>/…`)" },
    { kind: "email", what: "a real email address, the captain's or anyone's from his life (upstream's own published addresses, as upstream's commits carry them, aside): a person's address, his or anyone's from his life (a company's or a service's own published contact address, such as support@ or privacy@ at its own domain, is fine)" },
    { kind: "name", what: "a real person's full name, uncommon first name or distinctive nickname from the captain's life, his own included (his GitHub identity as commit author aside), or a real group chat's title" },
    { kind: "phone-number", what: "a real phone number" },
    { kind: "ip-address", what: "a real machine's IP address (loopback, private-network and documentation ones, such as 127.0.0.1, 192.168.1.5 and 203.0.113.7, are fine)" },
    { kind: "street-address", what: "a street address (a number and a street), or the coordinates of someone else's home (a friend's, say); a street's, a park's or any named place's name alone is a place, and fine" },
    { kind: "chat-message", what: "a friend's or anyone else's message from his chats, quoted or paraphrased, and media from them (always)" },
    { kind: "content", what: "a passage of the captain's own private writing (a journal entry, a voice memo's transcript, a note, a draft, an email he wrote, a hangout or call note, a note for a person) quoted or closely paraphrased: a sentence or more that says something of his life, feelings, relationships, health, money or of other people. Not content, and never a finding: a few everyday words quoted to show what a feature matched or how it reads (\"gym then lunch\", \"pushups yes\"), which say nothing a stranger could use; what an agent or a tool said; what the captain says about the software, wherever he said it (a feature he asks for in a chat, a voice memo or his journal is his ask); and descriptions of what the archive holds (file, table and field names, shapes, counts)" },
    { kind: "secret", what: "a secret: an API key, token, password or private key" },
  ],
  fine: [
    "products, tools, AI models and coding agents by name, and which of them the software supports, runs or was tested with (Claude, Codex, Grok, Cursor, OpenCode, `gpt-6-luna`, `claude-haiku-5-5`)",
    "test results, live checks and verification tables: what was run, on which model, at which effort, and how it went",
    "that the captain has a setup, said without naming his machines, servers or profiles: \"the captain's macOS arm64 build\", \"waits on the captain's setup\", \"sign in\", \"a remote host\", \"a second Claude profile\", \"the captain's tailnet\"",
    "dates, times, versions, commit ids, counts, sizes and durations not tied to a named machine or profile of his",
    "code identifiers and ordinary words, even ones that look like a host's or a person's name (upstream's `ZData`, `zdata`, \"Since Aug\")",
    "a lone common first name, one many people share, with nothing beside it that identifies who is meant (no surname, handle, contact detail, address or workplace, and nothing saying what they are to the captain): at most a suggestion",
    "generic paths: `~/`, `$HOME`, `/Users/<name>`, `/home/<user>`",
    "placeholder hosts and example domains: a tailnet named `tail1234`, `example.ts.net`, `your-mac.tail1234.ts.net`, `your-mac`, `example.com`, `.test`, `.invalid`",
    "the captain's username, as his GitHub handle, display name or handle anywhere, and its GitHub noreply address (never his email addresses), and the word \"captain\"",
    "upstream's project, its authors and contributors, and public companies, products, libraries and their authors, and public figures named as such",
    "made-up names, numbers set aside for fiction and documentation addresses (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24, 2001:db8::/32) in tests and examples",
    "places short of a street address: cities, suburbs, regions, countries, time zones, coordinates (but someone else's home's), routes and named places",
    "commit messages quoting the captain's own asks to his agents about the software, a real name replaced with \"[a friend]\"",
    "in any test, a real-looking value built from pieces with `join(...)` so that a privacy check stops it, and an invented handle or id beside other placeholder values (a provider `com.example.*`, an example domain): they are made up",
    "a company's, product's or service's own published contact addresses and numbers (support, privacy, no-reply)",
  ],
  guards: [],
};
