# Inspirations

The things the owner keeps for the ideas in them (a post, a video, a page, a photo), each with their caption and tags, and the map of them: [README.md](README.md) says what it holds, how it is set up and how each part works.

These are the orders for whoever changes this module. They hold wherever its folder is: a repository held on its own, or `modules/inspirations/` in a checkout of the life archive, whose own `AGENTS.md` then holds too.

## What it is

- A module of the life archive (the core). It runs inside a life archive's server, never on its own, and is checked joined to a checkout of one.
- Its id is `inspirations`, from its `package.json`'s name (`life-archive-inspirations`), whatever its folder is called.

## Checking it

In this folder:

- **The first join**, where the folder is beside a checkout of the core: `node <the core>/tools/module/cli.ts link` (`--offline` keeps npm to its cache). It installs this module's own packages here, by its own `package-lock.json` and with every install script off, makes links in this folder's `node_modules` to that checkout (the life archive, each package the core provides, `tsc`, `vitest` and `life-archive-module`) and writes nothing outside this folder. Run it again after a plain `npm install` here, which takes the links away. Inside a checkout's own `modules/` there is no join: the core is found in the folders above, and `npm run install-packages` at the checkout's root installs this workspace's packages.
- `npx life-archive-module check`: whether it would run on that life archive, then the rules every module keeps (its files' size, its style tokens, the seam, its rewards, and what it carries).
- `npx life-archive-module test`: its tests (`npx vitest run` does the same; `npx tsc --noEmit` checks its types).
- `npx life-archive-module demo --open inspirations`: its own demo, the base and Inspirations on made-up data. It needs `LIFE_ARCHIVE_DATA` to name a folder that is no real archive (an empty one, or a testing folder).

Keep `check` and `test` passing, and add or update tests with behaviour changes.

## Rules

- **The core through the SDK alone, by name**: `life-archive/sdk/server.ts`, `life-archive/sdk/viewer.ts` and the rest of `life-archive/sdk/`. Never a file of the core by its path, and never another module's files.
- **No file by where it sits.** Its own files are found from its own folder (a relative import, `import.meta.dirname`), never from a checkout's root or by `modules/inspirations/`: the folder may be anywhere, under any name.
- **Made-up data only.** Tests and fixtures use only made-up people, links, captions and pictures (`fixtures/`, `testing/`), and never the real archive's folder: a test opens the module on a temporary folder (`testing/open.ts`).
- **What it carries is its own**: `LICENSE`, `.node-version` (the Node of the life archive it runs in), `tsconfig.json`, `vitest.config.ts`, `.gitignore` and `package-lock.json`. `check` holds the first four; when the life archive's Node pin moves, this folder's follows.
- **Its packages are its own** (`package.json`'s `dependencies`): each one only it uses, never one the core provides. A change to them is a change to `package-lock.json` too.
- **Its lists are its own**: `token-bypasses.json` (the ceiling on stylesheet values written outright, which comes down and never up) and `not-names.json` (the words in its tests and fixtures that look like a person's name and are none).
- Every code file, tests too, is at most 1,000 lines.

## Inspirations' own

- **The tests run with the embeddings off**: `testing-data/env.json` sets `LIFE_ARCHIVE_EMBEDDINGS=off`, and the test settings give that to every run that loads this module. With them on, every server a test starts would load the embeddings model (about 300 MB of files, downloaded once, and well over a gigabyte in memory). Never switch them on in a test, and never take that line out. A test of the map gives a made-up embedder (`testing/embedder.ts`) or a stand-in for the model's process (`testing/fakeEmbedProcess.ts`) instead.
- **A test reaches no network, no real visits' host, no real ffmpeg and no model**: it uses the stand-ins in `testing/` (made-up hosts, a stand-in ffmpeg, a made-up embedder) and the made-up data in `fixtures/`.
- **The owner's words and the AI's are kept apart**: their caption and tags are theirs, and the AI's tags are kept in their own place.
- Its routes keep the address they had as a part of the core (`/life-archive/api/inspirations`, where the phone's share sheet posts): do not move it.
- It is unfinished (its `package.json`'s `lifeArchive.mark`), so off in a new archive.
