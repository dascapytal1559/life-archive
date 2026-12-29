# Inventory

The things the owner owns, wants or once had, how the things they own work together (their setups), and their taste, in their own words, filed and read back by their agents, but for where a thing stands on its setup's desk, which they also set by hand on the Inventory page: [README.md](README.md) says what it keeps and how.

These are the orders for whoever changes this module. They hold wherever its folder is: a repository held on its own, or `modules/inventory/` in a checkout of the life archive, whose own `AGENTS.md` then holds too.

## What it is

- A module of the life archive (the core). It runs inside a life archive's server, never on its own, and is checked joined to a checkout of one.
- Its id is `inventory`, from its `package.json`'s name (`life-archive-inventory`), whatever its folder is called. It was called Gear (`gear`) until 30 November 2026: nothing answers to that name now, and `server/gearMove.ts` moves an archive's old database once (SUNSET(sunset-la-inventory-page): it goes once the data has moved).

## Checking it

In this folder:

- **The first join**, where the folder is beside a checkout of the core: `node <the core>/tools/module/cli.ts link` (`--offline` keeps npm to its cache). It makes links in this folder's `node_modules` to that checkout (the life archive, each package the core provides, `tsc`, `vitest` and `life-archive-module`) and writes nothing outside this folder. Run it again after a plain `npm install` here, which takes the links away. Inside a checkout's own `modules/` there is no join: the core is found in the folders above.
- `npx life-archive-module check`: whether it would run on that life archive, then the rules every module keeps (its files' size, its style tokens, the seam, its rewards, and what it carries).
- `npx life-archive-module test`: its tests (`npx vitest run` does the same; `npx tsc --noEmit` checks its types).
- `npx life-archive-module demo`: its own demo, the base and the Inventory on made-up data. It needs `LIFE_ARCHIVE_DATA` to name a folder that is no real archive (an empty one, or a testing folder).

Keep `check` and `test` passing, and add or update tests with behaviour changes.

## Rules

- **The core through the SDK alone, by name**: `life-archive/sdk/server.ts` and the rest of `life-archive/sdk/`. Never a file of the core by its path, and never another module's files.
- **No file by where it sits.** Its own files are found from its own folder (a relative import, `import.meta.dirname`), never from a checkout's root or by `modules/inventory/`: the folder may be anywhere, under any name.
- **Made-up data only.** Tests and fixtures use only made-up people, things and words, and never the real archive's folder: a test opens a life archive of its own on a temporary folder (`life-archive/sdk/testing.ts`'s `testingLifeArchive`).
- **What it carries is its own**: `LICENSE`, `.node-version` (the Node of the life archive it runs in), `tsconfig.json`, `vitest.config.ts` and `.gitignore`. `check` holds them; when the life archive's Node pin moves, this folder's follows.
- **Its own packages**: none now. One it comes to need goes in its own `package.json` and lockfile (the root's `npm run install-packages` installs a workspace's; `npm install --legacy-peer-deps --ignore-scripts` alone in a folder of its own). Never one the core provides.
- **Another module only through a service** it asks for optionally (`services.ts`: the attached photos module's `AttachedPhotoFiles`), so it lives without that module.
- Every code file, tests too, is at most 1,000 lines.

## The inventory's own

- What the owner said of a thing is kept verbatim, with when they told it, and is never rewritten: more words later are another saying beside the earlier ones.
- Nothing here recommends or looks anything up: the inventory is only what they told. An agent files and reads it through the life archive's MCP door, with a key granted `write:inventory`. The Inventory page writes one thing alone, a thing's places on its setup's desk (Arrange), from the page itself (`server/http.ts`'s PUT, kept as a correction by `inventory-page`); everything else it only shows. A new write from the page needs the owner's word.
- A thing's picture is given at the door (`inventory_picture`), downloaded once, or read from their email or a photo they sent the agent, and kept in the archive with where it came from, never hot-linked: the page asks only the archive. Its bytes are kept as they came, so its colours are never changed; it is checked by its own bytes, never by a name or a server's word. None but the made-up ones (`fixtures/pictures/`, this module's own) is ever committed or put in a demo.
- The tiles' grounds are the skin's tokens (`viewer/inventory.tokens.css`); a picture's own colours are its data.
- It is unfinished (its `package.json`'s `lifeArchive.mark`), so off in a new archive.
